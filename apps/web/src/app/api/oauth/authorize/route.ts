import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_SCOPE, getClient, issueAuthCode, redirectUriAllowed } from "@/lib/oauth";

/**
 * Authorization endpoint.
 *
 * GET validates the request and sends the student to a consent screen. POST is
 * that screen approving, which mints a code and bounces back to the client.
 *
 * The ordering rule that matters: client_id and redirect_uri are validated
 * before anything is ever redirected to redirect_uri. An error rendered on
 * Syla is a dead end; an error redirected to an unvalidated URI is an open
 * redirect, and this endpoint is the classic place to build one by accident.
 */

/** Errors safe to hand back to the client, once the URI is known good. */
function bounce(redirectUri: string, state: string | null, error: string, description: string) {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  url.searchParams.set("error_description", description);
  if (state) url.searchParams.set("state", state);
  return NextResponse.redirect(url);
}

/** Errors that must never leave Syla, because we cannot trust where they'd go. */
function refuse(request: NextRequest, description: string) {
  const url = new URL("/oauth/error", request.url);
  url.searchParams.set("description", description);
  return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
  const p = new URL(request.url).searchParams;

  const clientId = p.get("client_id");
  const redirectUri = p.get("redirect_uri");
  const state = p.get("state");

  if (!clientId || !redirectUri) {
    return refuse(request, "The connecting app left out client_id or redirect_uri.");
  }

  const client = await getClient(clientId);
  if (!client) return refuse(request, "That app is not registered with Syla.");
  if (!redirectUriAllowed(redirectUri, client.redirectUris)) {
    // Never redirect here. The whole point is that we do not trust this URI.
    return refuse(request, "That app asked Syla to send the result somewhere it never registered.");
  }

  // From here the URI is known good, so protocol errors can go back to it.
  if (p.get("response_type") !== "code") {
    return bounce(redirectUri, state, "unsupported_response_type", "only code is supported");
  }
  const challenge = p.get("code_challenge");
  const method = p.get("code_challenge_method") ?? "plain";
  if (!challenge) {
    return bounce(redirectUri, state, "invalid_request", "PKCE code_challenge is required");
  }
  if (method !== "S256") {
    return bounce(redirectUri, state, "invalid_request", "code_challenge_method must be S256");
  }

  // Signed in? The proxy leaves /api alone, so this route asks for itself.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const consent = new URL("/oauth/consent", request.url);
  for (const key of ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "scope"]) {
    const value = p.get(key);
    if (value) consent.searchParams.set(key, value);
  }

  if (!user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${consent.pathname}${consent.search}`);
    return NextResponse.redirect(login);
  }

  return NextResponse.redirect(consent);
}

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const clientId = String(form.get("client_id") ?? "");
  const redirectUri = String(form.get("redirect_uri") ?? "");
  const state = form.get("state") ? String(form.get("state")) : null;
  const challenge = String(form.get("code_challenge") ?? "");
  const method = String(form.get("code_challenge_method") ?? "");
  const approved = form.get("approve") === "yes";

  const client = await getClient(clientId);
  if (!client || !redirectUriAllowed(redirectUri, client.redirectUris)) {
    return refuse(request, "This approval no longer matches a registered app.");
  }
  if (method !== "S256" || !challenge) {
    return bounce(redirectUri, state, "invalid_request", "PKCE is required");
  }

  if (!approved) {
    return bounce(redirectUri, state, "access_denied", "the student declined");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse(request, "Your session expired before you approved. Sign in and retry.");

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("users")
    .select("id, access_status")
    .eq("auth_user_id", user.id)
    .single();
  if (!row) return refuse(request, "Your Syla account is not provisioned yet.");

  // Authentication is not entitlement. An account still on the waitlist must
  // not be able to connect an assistant to a corpus it is not admitted to.
  if (row.access_status !== "approved") {
    return bounce(redirectUri, state, "access_denied", "this Syla account is not yet admitted");
  }

  const code = await issueAuthCode({
    clientId,
    userId: row.id as string,
    redirectUri,
    codeChallenge: challenge,
    codeChallengeMethod: method,
    scope: DEFAULT_SCOPE,
  });

  const back = new URL(redirectUri);
  back.searchParams.set("code", code);
  if (state) back.searchParams.set("state", state);
  return NextResponse.redirect(back, { status: 303 });
}
