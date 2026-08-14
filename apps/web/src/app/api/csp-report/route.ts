import { NextResponse, type NextRequest } from "next/server";
import { consume } from "@/lib/rate-limit";
import { report } from "@/lib/observe";

/**
 * Where Content-Security-Policy violation reports land.
 *
 * The report-only policy in next.config.ts is the one we intend to enforce
 * some day; browsers send what it *would* have blocked here. Without a sink
 * those reports die in devtools consoles on machines we will never see, and
 * the enforcement decision stays a guess forever.
 *
 * Unauthenticated by necessity (the browser sends these, not the app), so it
 * is bounded hard: rate limited per IP, body capped, and nothing echoed back.
 * Reports are attacker-suppliable noise by construction; they inform, they do
 * not alarm.
 */

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const gate = await consume("cspReport", ip);
  if (!gate.allowed) return new NextResponse(null, { status: 429 });

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 });

  try {
    const body = JSON.parse(raw) as Record<string, unknown>;
    // Both wire formats: the legacy {"csp-report": {...}} and the Reporting
    // API's array of {type, body} envelopes.
    const reports = Array.isArray(body)
      ? body.map((entry) => (entry as { body?: unknown }).body ?? entry)
      : [body["csp-report"] ?? body];

    for (const violation of reports.slice(0, 5)) {
      const v = violation as Record<string, unknown>;
      report(
        new Error("csp violation reported"),
        {
          code: "csp_violation",
          extra: {
            directive: v["violated-directive"] ?? v["effectiveDirective"] ?? null,
            blocked: String(v["blocked-uri"] ?? v["blockedURL"] ?? "").slice(0, 200),
            document: String(v["document-uri"] ?? v["documentURL"] ?? "").slice(0, 200),
          },
        },
        "warning"
      );
    }
  } catch {
    // Malformed reports are dropped, not errors: this endpoint must never be
    // a way to generate 500s in the logs.
  }

  return new NextResponse(null, { status: 204 });
}
