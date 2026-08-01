import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/**
 * Public waitlist signup.
 *
 * Intentionally requires no account. Asking someone to authenticate before
 * they can express interest inverts the funnel, and we do not want a Supabase
 * auth row for every curious visitor.
 *
 * Writes through the service role because the table grants nothing to anon:
 * the public should be able to add themselves and never read who else signed up.
 */
export async function POST(request: NextRequest) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "unknown";
  const gate = rateLimit(`waitlist:${ip}`, LIMITS.waitlist.limit, LIMITS.waitlist.windowMs);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  let body: { email?: string; school?: string; referral?: string; note?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from("waitlist").upsert(
    {
      email,
      school: body.school?.slice(0, 120) ?? null,
      referral: body.referral?.slice(0, 120) ?? null,
      note: body.note?.slice(0, 1000) ?? null,
    },
    { onConflict: "email" }
  );

  if (error) {
    return NextResponse.json({ error: "could_not_join" }, { status: 500 });
  }

  // Deliberately identical whether the email was new or already present.
  // A different response would turn this into an endpoint for checking whether
  // a given person has signed up.
  return NextResponse.json({ joined: true });
}
