import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canonicalOrigin } from "@/lib/origin";
import { report } from "@/lib/observe";

/**
 * Making it stop.
 *
 * Deliberately the least demanding route in the product. No session, no
 * JavaScript, no images, no account lookup by the reader: a student who wants
 * these emails to end is entitled to end them from whatever client they are
 * reading in, including one that renders nothing and runs nothing.
 *
 * Two callers, one URL:
 *
 *   POST  Gmail and Apple Mail, honouring `List-Unsubscribe-Post`. No redirect,
 *         because nobody is watching; a 200 is the whole contract.
 *   GET   a person clicking the link in the body. Same effect, then sent
 *         somewhere that says what happened and offers to undo it.
 *
 * The token is unguessable, per-user and stable. Stable matters: rotating it on
 * use would break the unsubscribe link in every message already sitting in that
 * student's archive, which is precisely the set of messages they are most
 * likely to act on.
 */

export const dynamic = "force-dynamic";

type Outcome = "off" | "invalid" | "error";

/** Flip the preference. Never reveals whether a token was real. */
async function turnOff(token: string | null): Promise<Outcome> {
  if (!token) return "invalid";

  try {
    const admin = createAdminClient();
    /*
     * Scoped by the token inside the update itself. Selecting first and then
     * updating by id would be the same number of round trips and one more place
     * for the two to disagree.
     */
    const { data, error } = await admin
      .from("users")
      .update({ alerts_enabled: false })
      .eq("unsubscribe_token", token)
      .select("id");

    if (error) {
      report(new Error(error.message), { code: "unsubscribe_failed" });
      return "error";
    }
    return data?.length ? "off" : "invalid";
  } catch (cause) {
    report(cause, { code: "unsubscribe_failed" });
    return "error";
  }
}

export async function POST(request: NextRequest) {
  const outcome = await turnOff(request.nextUrl.searchParams.get("token"));
  /*
   * 200 even for a token we do not recognise. The one-click sender is a mail
   * provider, not a person: it cannot act on the difference, and a 404 here is
   * read by some providers as a broken unsubscribe, which is worse for everyone
   * than silently accepting a stale token.
   */
  return NextResponse.json({ ok: outcome !== "error" }, { status: outcome === "error" ? 500 : 200 });
}

/**
 * Undo, for somebody who clicked by accident.
 *
 * Same token, opposite direction. Worth having as a route rather than sending
 * them to settings: the person most likely to want this is the one who has just
 * unsubscribed from a device where they are not signed in, and a fix that
 * requires signing in is one most people will not bother with.
 */
export async function PUT(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token) return NextResponse.json({ ok: false }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("users")
    .update({ alerts_enabled: true })
    .eq("unsubscribe_token", token)
    .select("id");

  if (error) {
    report(new Error(error.message), { code: "resubscribe_failed" });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: Boolean(data?.length) }, { status: data?.length ? 200 : 404 });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  const outcome = await turnOff(token);

  const url = new URL("/unsubscribe", canonicalOrigin(request));
  url.searchParams.set("state", outcome);
  // Carried through so the confirmation page can offer to turn them back on
  // without asking somebody who just unsubscribed to go and sign in.
  if (outcome === "off" && token) url.searchParams.set("token", token);

  return NextResponse.redirect(url, { status: 303 });
}
