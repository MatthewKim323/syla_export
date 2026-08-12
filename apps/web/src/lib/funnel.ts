import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { Attribution, FunnelStep } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { report } from "@/lib/observe";

/**
 * Recording that somebody got one step further.
 *
 * The hard part of a funnel is not counting, it is identity. A person watches a
 * video, lands anonymously, wanders off, comes back two days later, signs up,
 * installs an extension, and pays a week after that. Every one of those is the
 * same person and none of them share a session. Without something that spans
 * them, the only measurable conversion is signup-to-paid, and the expensive
 * drop-off happens before signup.
 *
 * So there is a visitor cookie, set on first arrival, carried until an account
 * exists, and then stitched to it. `VISITOR_COOKIE` is a random id and nothing
 * else: no fingerprint, no third party, no cross-site anything. It answers one
 * question, which is whether two events are the same person on this site.
 */

export const VISITOR_COOKIE = "syla_v";
export const ATTRIBUTION_COOKIE = "syla_a";

/** Long enough to survive the gap between seeing a video and paying for it. */
const COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

export function newVisitorId(): string {
  return randomBytes(16).toString("base64url");
}

/**
 * Write one milestone.
 *
 * Best-effort, always. This is a business metric, and a funnel insert that can
 * fail a student's sign-in has cost more than every number it will ever
 * produce. Every call site treats it as fire-and-forget for that reason.
 *
 * The unique index on `(visitor_id, event)` does the deduplication, so callers
 * do not have to know whether a step has already been recorded. A dashboard
 * that renders eleven times is one `landing_view`, and a retried request is not
 * progress.
 */
export async function recordStep(
  step: FunnelStep,
  input: {
    visitorId?: string | null;
    userId?: string | null;
    attribution?: Attribution | null;
    props?: Record<string, unknown>;
  }
): Promise<boolean> {
  // No visitor and no account means nothing to attribute this to. Inserting it
  // would add a row that can never join to anything.
  if (!input.visitorId && !input.userId) return false;

  try {
    const admin = createAdminClient();
    const { error } = await admin.from("funnel_events").insert({
      // A visitor id is required by the schema and by the dedup index. An event
      // that only knows the account still needs one, and the account id is a
      // stable identifier for exactly that person.
      visitor_id: input.visitorId ?? `user:${input.userId}`,
      user_id: input.userId ?? null,
      event: step,
      ref: input.attribution?.ref ?? null,
      utm_source: input.attribution?.utmSource ?? null,
      utm_medium: input.attribution?.utmMedium ?? null,
      utm_campaign: input.attribution?.utmCampaign ?? null,
      props: input.props ?? null,
    });

    // 23505 is the dedup index doing its job: this person already reached this
    // step. Expected, and not worth a log line.
    //
    // Returned rather than swallowed, because "was this the first time" is a
    // real question at the call site. Activation needs it: the first successful
    // query is the aha moment and the second is evidence of a habit, and the
    // only thing that distinguishes them is whether this insert was new.
    if (error) {
      if (error.code === "23505") return false;
      throw error;
    }
    return true;
  } catch (e) {
    report(e, { code: "funnel_write_failed", extra: { step } }, "warning");
    return false;
  }
}

/**
 * Stitch a visitor's anonymous history onto the account they just created.
 *
 * Without this the pre-signup half of the funnel is orphaned: the landing view
 * and the sign-in click belong to a cookie, the subscription belongs to a user,
 * and no query joins them. Running it once at signup is what makes
 * "which creator produced this subscriber" answerable months later.
 */
export async function claimVisitor(visitorId: string, userId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin
      .from("funnel_events")
      .update({ user_id: userId })
      .eq("visitor_id", visitorId)
      .is("user_id", null);
  } catch (e) {
    report(e, { code: "funnel_claim_failed", extra: { userId } }, "warning");
  }
}

/**
 * Attach first-touch attribution to an account, once.
 *
 * `is("attribution", null)` is the whole guarantee. First touch means the
 * creator who introduced somebody to Syla keeps the credit, and the retargeting
 * ad they clicked on the way to checkout does not take it. Written as a
 * conditional update rather than a read-then-write so two concurrent requests
 * cannot both decide they are first.
 */
export async function attributeAccount(
  userId: string,
  attribution: Attribution | null
): Promise<void> {
  if (!attribution) return;
  try {
    const admin = createAdminClient();
    await admin
      .from("users")
      .update({ attribution, attributed_at: new Date().toISOString() })
      .eq("id", userId)
      .is("attribution", null);
  } catch (e) {
    report(e, { code: "funnel_attribute_failed", extra: { userId } }, "warning");
  }
}

/** The visitor id on this request, if the proxy has already set one. */
export async function currentVisitorId(): Promise<string | null> {
  try {
    return (await cookies()).get(VISITOR_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/**
 * Attribution rides in the cookie as base64url, not as percent-encoded JSON.
 *
 * The first version wrote `encodeURIComponent(JSON.stringify(...))` and read it
 * back with a single `decodeURIComponent`. That looked symmetrical and was not:
 * `NextResponse.cookies.set` percent-encodes the value itself, so what actually
 * reached the browser was encoded twice, one decode left `%7B%22ref%22...`, and
 * `JSON.parse` threw straight into the catch below.
 *
 * Which meant attribution was captured perfectly, stored perfectly, and
 * discarded on every single read. Nothing errored, the cookie was visibly
 * present, and every visitor in the funnel would have reported as "(direct)"
 * forever: the exact shape of bug this whole system exists to avoid, in the
 * system itself. Caught by looking at a real Set-Cookie header from production
 * rather than by trusting the round trip.
 *
 * base64url removes the ambiguity rather than fixing the arithmetic. Its
 * alphabet is already cookie-safe, so no layer anywhere is tempted to encode
 * it, and a double-encode would be visible as garbage instead of silently
 * costing one decode.
 */
export function encodeAttribution(attribution: Attribution): string {
  return Buffer.from(JSON.stringify(attribution), "utf8").toString("base64url");
}

export function decodeAttribution(raw: string | undefined | null): Attribution | null {
  if (!raw) return null;
  try {
    const json = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    // A cookie is client-controlled. Anything that is not an object is somebody
    // editing it by hand, and it must not reach a `group by`.
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Attribution;
  } catch {
    return null;
  }
}

/** Attribution the proxy stashed on first landing, if any. */
export async function currentAttribution(): Promise<Attribution | null> {
  try {
    return decodeAttribution((await cookies()).get(ATTRIBUTION_COOKIE)?.value);
  } catch {
    return null;
  }
}

export const FUNNEL_COOKIE_OPTIONS = {
  maxAge: COOKIE_MAX_AGE,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};
