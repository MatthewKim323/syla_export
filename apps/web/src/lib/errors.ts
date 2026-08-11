import "server-only";
import { NextResponse } from "next/server";
import { report, newRequestId, type Severity } from "@/lib/observe";

/**
 * What a failing route says, and what it keeps to itself.
 *
 * Routes were returning `detail: error.message` straight from whatever threw.
 * That is raw Postgres text naming columns and constraints, OpenAI response
 * bodies, and Supabase internals, handed to a caller who has no use for any of
 * it. None of it is a credential, which is why it survived review, and all of
 * it is a free description of the schema to anyone curious enough to send a
 * malformed request.
 *
 * The instinct that put it there was right, though, and worth keeping: whoever
 * wrote it wanted a failure to be diagnosable rather than a shrug. Removing the
 * detail without replacing it would trade a small leak for a support burden,
 * because "ingest_failed" with nothing else is a ticket that cannot be answered.
 *
 * So the detail does not disappear, it changes address. It goes to the log with
 * an id, and the id goes to the client. A student pastes eight characters into
 * an email and the exact request is one search away, which is strictly better
 * than the old behaviour for us and strictly worse for anyone mapping the
 * schema.
 *
 *   return fail("ingest_failed", 500, e, { headers: DEVICE_CORS });
 *
 *   -> 500 { "error": "ingest_failed", "requestId": "9f2c41aa" }
 *   -> log { "level":"error", "code":"ingest_failed", "requestId":"9f2c41aa", ... }
 *
 * Outside production the detail is echoed back as well, because a developer
 * reading their own terminal is not the threat and making them go and find the
 * log line is friction with nothing bought for it.
 */

export interface FailOptions {
  /** CORS or cache headers the route would have set anyway. */
  headers?: Record<string, string>;
  /** The user this failed for, when known. Never their email. */
  userId?: string;
  /** Cheap, non-identifying context: status codes, counts, which stage. */
  extra?: Record<string, unknown>;
  /** Defaults to "error"; use "warning" for expected-but-notable failures. */
  severity?: Severity;
  /**
   * Extra fields to include in the response body.
   *
   * For facts the client acts on rather than reports: a limit it should respect,
   * a retry delay it should honour. Never anything derived from an exception.
   */
  publicFields?: Record<string, unknown>;
}

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * Log the cause, tell the client a code and an id.
 *
 * `code` is the contract. It is a stable machine-readable string that clients
 * and tests may switch on, and it is also the Sentry fingerprint, so it must
 * describe the *kind* of failure and never include an id or a message.
 */
export function fail(
  code: string,
  status: number,
  cause?: unknown,
  options: FailOptions = {}
): NextResponse {
  const requestId = newRequestId();

  // Only report when something actually went wrong on our side. A 400 for a
  // malformed body is the API working, and paging on those trains people to
  // ignore the channel that matters.
  if (cause !== undefined && status >= 500) {
    report(cause, { code, userId: options.userId, extra: options.extra }, options.severity, requestId);
  } else if (cause !== undefined) {
    report(cause, { code, userId: options.userId, extra: options.extra }, "warning", requestId);
  }

  return NextResponse.json(
    {
      error: code,
      requestId,
      ...(options.publicFields ?? {}),
      // Development only, and gated on the environment rather than on a flag
      // somebody could set in production by accident.
      ...(!isProduction() && cause !== undefined
        ? { detail: cause instanceof Error ? cause.message : String(cause) }
        : {}),
    },
    { status, headers: options.headers }
  );
}

/**
 * A refusal that is not a failure.
 *
 * Rate limits, plan ceilings, unauthenticated requests: the API behaving
 * exactly as designed. These carry no request id because there is nothing to
 * correlate, and they are never reported, because a channel that fires on
 * correct behaviour is a channel nobody reads.
 */
export function refuse(
  code: string,
  status: number,
  options: Pick<FailOptions, "headers" | "publicFields"> = {}
): NextResponse {
  return NextResponse.json(
    { error: code, ...(options.publicFields ?? {}) },
    { status, headers: options.headers }
  );
}
