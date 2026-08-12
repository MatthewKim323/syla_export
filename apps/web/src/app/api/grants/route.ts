import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { limitsFor, type Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { canonicalOrigin } from "@/lib/origin";
import { recordStep } from "@/lib/funnel";

/**
 * Mint or revoke an assistant connection.
 *
 * The returned URL is shown exactly once. Only its hash is stored, so a
 * database dump does not hand out live connections to student coursework.
 */

async function account(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("users")
    .select("id, tier, access_status")
    .eq("auth_user_id", user.id)
    .single();

  if (!data || data.access_status !== "approved") return null;
  void request;
  return data;
}

export async function POST(request: NextRequest) {
  const me = await account(request);
  if (!me) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  let body: { platform?: string };
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const platform = body.platform === "chatgpt" ? "chatgpt" : "claude";

  const admin = createAdminClient();
  const limits = limitsFor(me.tier as Tier);

  const { count } = await admin
    .from("mcp_grants")
    .select("id", { count: "exact", head: true })
    .eq("user_id", me.id)
    .is("revoked_at", null);

  if ((count ?? 0) >= limits.llmIntegrations) {
    return NextResponse.json(
      { error: "integration_limit_reached", limit: limits.llmIntegrations },
      { status: 402 }
    );
  }

  // Long enough that the URL itself is the credential and guessing is not a
  // practical attack.
  const token = randomBytes(32).toString("hex");
  const { error } = await admin.from("mcp_grants").insert({
    user_id: me.id,
    platform,
    token_hash: hashToken(token),
  });

  if (error) {
    return NextResponse.json({ error: "could_not_create_grant" }, { status: 500 });
  }

  void recordStep("assistant_connected", { userId: me.id as string, props: { platform } });

  // Canonical, not the host the dashboard happened to be open on. This URL is
  // copied into an assistant and lives there for a term, so handing back a
  // deployment hostname would outlive the deployment and quietly stop working.
  const origin = canonicalOrigin(request);
  return NextResponse.json({
    platform,
    // Shown once. There is no way to recover it later, by design.
    url: `${origin}/api/mcp/${token}`,
  });
}

export async function DELETE(request: NextRequest) {
  const me = await account(request);
  if (!me) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });

  const admin = createAdminClient();
  const { error } = await admin
    .from("mcp_grants")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", me.id);

  if (error) return NextResponse.json({ error: "could_not_revoke" }, { status: 500 });
  return NextResponse.json({ revoked: true });
}
