import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNextPath } from "@/lib/safe-next";
import {
  attributeAccount,
  claimVisitor,
  currentAttribution,
  currentVisitorId,
  recordStep,
} from "@/lib/funnel";

/**
 * Magic-link landing. @supabase/ssr uses PKCE, so the emailed link carries a
 * `code` that we exchange for a session here.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next")) ?? "/home";

  // No code means this arrived on the implicit flow, where the tokens are in
  // the URL fragment and therefore never reach the server. Fragments survive
  // redirects, so hand off to a client page that can actually read them.
  if (!code) {
    const complete = new URL("/auth/complete", origin);
    if (next !== "/") complete.searchParams.set("next", next);
    return NextResponse.redirect(complete);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(error.message)}`
    );
  }

  /*
   * The seam where an anonymous visitor becomes a person.
   *
   * This is the only moment both identities exist at once, and it is what makes
   * "which creator produced this subscriber" answerable in three months. Miss
   * it and the landing view belongs to a cookie, the subscription belongs to an
   * account, and nothing joins them.
   *
   * Three things, in order, and the order matters: claim the visitor's earlier
   * events onto the account, pin first-touch attribution to the account so it
   * outlives the cookie, then record the milestone.
   *
   * Awaited rather than fired and forgotten, unlike every other call site. A
   * redirect follows immediately and the function may be frozen the moment it
   * is returned, so a floating promise here is the one that actually gets lost.
   */
  const [visitorId, attribution] = await Promise.all([currentVisitorId(), currentAttribution()]);
  const { data: account } = await supabase.auth.getUser();
  const authUserId = account.user?.id;

  if (authUserId) {
    const admin = createAdminClient();
    const { data: row } = await admin
      .from("users")
      .select("id")
      .eq("auth_user_id", authUserId)
      .maybeSingle();
    const userId = row?.id as string | undefined;

    if (userId) {
      if (visitorId) await claimVisitor(visitorId, userId);
      await attributeAccount(userId, attribution);
      await recordStep("signup_completed", { visitorId, userId, attribution });
    }
  }

  return NextResponse.redirect(`${origin}${next}`);
}
