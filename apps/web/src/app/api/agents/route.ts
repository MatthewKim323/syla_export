import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { SCOPES, type Scope, type Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAgentToken, listAgentTokens, revokeAgentToken } from "@/lib/agent-tokens";
import { refuse } from "@/lib/errors";

/**
 * Agent tokens, from the dashboard.
 *
 * Session-authenticated, because minting a long-lived credential should require
 * the thing hardest to steal remotely: a live browser session belonging to the
 * student. Deliberately not reachable with an agent token, so a leaked token
 * cannot mint itself a replacement or quietly widen its own scopes.
 */

const CreateInput = z.object({
  name: z.string().trim().min(1).max(60),
  scopes: z.array(z.enum(SCOPES)).min(1),
  expiryDays: z.number().int().min(1).max(365).optional(),
});

/** The account behind the session, and what it is entitled to. */
async function account(): Promise<{ id: string; tier: Tier } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await createAdminClient()
    .from("users")
    .select("id, tier, access_status")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (!data || data.access_status !== "approved") return null;
  return { id: data.id as string, tier: (data.tier ?? "free") as Tier };
}

export async function GET() {
  const me = await account();
  if (!me) return refuse("not_authenticated", 401);

  // Never the token itself. There is no code path anywhere that can return a
  // value after creation, because only its hash was ever stored.
  return NextResponse.json({ tokens: await listAgentTokens(me.id) });
}

export async function POST(request: NextRequest) {
  const me = await account();
  if (!me) return refuse("not_authenticated", 401);

  const parsed = CreateInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return refuse("invalid_token_request", 400, {
      publicFields: { issues: parsed.error.issues.slice(0, 3) },
    });
  }

  const result = await createAgentToken({
    userId: me.id,
    tier: me.tier,
    name: parsed.data.name,
    scopes: parsed.data.scopes as Scope[],
    expiryDays: parsed.data.expiryDays,
  });

  if (!result.ok) {
    const status = result.reason === "requires_pro" ? 402 : result.reason === "too_many" ? 409 : 400;
    return refuse(result.reason, status);
  }

  return NextResponse.json(
    {
      // Shown once, and the UI has to say so. There is no recovery path and
      // pretending otherwise would be the cruellest possible surprise.
      token: result.token,
      ...result.row,
    },
    // A credential in a response body must not sit in any cache, anywhere.
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function DELETE(request: NextRequest) {
  const me = await account();
  if (!me) return refuse("not_authenticated", 401);

  const id = request.nextUrl.searchParams.get("id");
  if (!id) return refuse("missing_id", 400);

  // Scoped by user inside the update itself, which is what stops a guessed uuid
  // revoking somebody else's agent.
  const revoked = await revokeAgentToken(me.id, id);
  if (!revoked) return refuse("token_not_found", 404);

  return NextResponse.json({ revoked: true });
}
