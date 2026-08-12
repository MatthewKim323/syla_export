import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateDeviceToken, hashToken, normalizePairingCode } from "@/lib/tokens";
import { consume } from "@/lib/rate-limit";
import { recordStep } from "@/lib/funnel";

/**
 * Trade a pairing code for a device token.
 *
 * Called by the extension, which has no Supabase session, so this route is
 * public and the code itself is the credential. Codes are single-use and expire
 * in ten minutes.
 */

const CORS = {
  // The extension has no stable origin (it is chrome-extension://<id>, and the
  // id changes between unpacked and store builds), so the code is the only
  // thing standing between a caller and a token. That is why it is short-lived
  // and single-use.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const gate = await consume("devicePair", ip);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { ...CORS, "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  let body: { code?: string; label?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: CORS });
  }

  // Two shapes reach this endpoint. A 32-hex state comes from the extension's
  // device-authorization flow and is used verbatim; anything else is a
  // human-typed code from the manual fallback and gets normalized first.
  const raw = (body.code ?? "").trim();
  const code = /^[a-f0-9]{32}$/.test(raw) ? raw : normalizePairingCode(raw);
  if (code.length !== 32 && code.length !== 9) {
    return NextResponse.json({ error: "invalid_code" }, { status: 400, headers: CORS });
  }

  const admin = createAdminClient();
  const { data: pairing } = await admin
    .from("pairing_codes")
    .select("code, user_id, expires_at, consumed_at")
    .eq("code", code)
    .maybeSingle();

  if (!pairing) {
    return NextResponse.json({ error: "invalid_code" }, { status: 404, headers: CORS });
  }
  if (pairing.consumed_at) {
    return NextResponse.json({ error: "code_already_used" }, { status: 409, headers: CORS });
  }
  if (new Date(pairing.expires_at) < new Date()) {
    return NextResponse.json({ error: "code_expired" }, { status: 410, headers: CORS });
  }

  const token = generateDeviceToken();
  const { data: device, error: deviceError } = await admin
    .from("devices")
    .insert({
      user_id: pairing.user_id,
      label: body.label?.slice(0, 120) ?? "Chrome",
      token_hash: hashToken(token),
      user_agent: request.headers.get("user-agent")?.slice(0, 500) ?? null,
      last_seen_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (deviceError || !device) {
    return NextResponse.json({ error: "could_not_create_device" }, { status: 500, headers: CORS });
  }

  // Burn the code only after the device exists, so a failure here leaves the
  // student able to retry rather than stranded with a spent code.
  await admin
    .from("pairing_codes")
    .update({ consumed_at: new Date().toISOString() })
    .eq("code", code);

  // The extension is installed and attached to an account. Recorded against the
  // account rather than a visitor: this request comes from the extension, which
  // holds no cookie and is not a browsing session.
  void recordStep("extension_paired", { userId: pairing.user_id as string });

  return NextResponse.json({ deviceId: device.id, token }, { headers: CORS });
}
