import "server-only";
import { randomBytes } from "node:crypto";

/**
 * Where things that went wrong go.
 *
 * The whole observability story was `console.error` into Vercel's log stream
 * plus a fifteen-minute curl from GitHub Actions that emails whoever happens to
 * watch the repository. That is enough to find a problem you already know
 * about, and nothing at all for the one you do not: a student hitting a broken
 * screen at 3am produces no signal anywhere, and the log line describing it is
 * unsearchable prose sitting next to a thousand others.
 *
 * Two changes, and the second is the one that matters.
 *
 * **Structured, so it can be queried.** One JSON object per event with stable
 * keys, rather than a sentence with values interpolated into it. "Show me every
 * `ingest_failed` in the last hour" is a filter on a field or a regular
 * expression over prose, and only one of those is something you will actually
 * do at 3am.
 *
 * **Correlated, so it can be followed.** Every report carries an id that is
 * also handed to the client. A student can paste eight characters into an email
 * and land on the exact request, which turns "Syla broke" into a lookup. That
 * id is the entire reason this file exists rather than a tidier console.error.
 *
 * Sentry is a forwarder here, not the design. If `SENTRY_DSN` is set the same
 * events go there too; if it is not, everything above still works. Wiring an
 * error tracker in as the only path is how a project ends up with no
 * observability at all in the environments where the DSN is missing.
 */

export type Severity = "warning" | "error" | "fatal";

export interface ReportContext {
  /** The stable machine code the client is also given. */
  code: string;
  route?: string;
  userId?: string;
  /** Anything cheap and non-identifying that helps: status codes, counts. */
  extra?: Record<string, unknown>;
}

/**
 * Short, and safe to read aloud.
 *
 * Eight hex characters. Long enough that two requests in the same minute will
 * not collide, short enough that somebody can type it out of an email without
 * making a mistake, which is the only interface this id has.
 */
export function newRequestId(): string {
  return randomBytes(4).toString("hex");
}

/** Never let telemetry break the request it is describing. */
function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // Deliberately silent. A logger that throws turns a handled 500 into an
    // unhandled one, and the second failure buries the first.
  }
}

/**
 * Reduce anything thrown into something loggable.
 *
 * Stacks are kept because they are the point. Messages are truncated because a
 * provider that returns a whole HTML error page should not be able to push
 * every other line out of a log buffer.
 */
function describe(cause: unknown): { message: string; stack?: string; name?: string } {
  if (cause instanceof Error) {
    return {
      name: cause.name,
      message: cause.message.slice(0, 500),
      stack: cause.stack?.split("\n").slice(0, 12).join("\n"),
    };
  }
  if (typeof cause === "string") return { message: cause.slice(0, 500) };
  if (cause == null) return { message: "" };
  try {
    return { message: JSON.stringify(cause).slice(0, 500) };
  } catch {
    return { message: String(cause).slice(0, 500) };
  }
}

/**
 * Report a failure, and return the id the client should be shown.
 *
 * Pass an id in when one already exists for the request, so a single failure
 * does not report under two different ids as it unwinds.
 */
export function report(
  cause: unknown,
  context: ReportContext,
  severity: Severity = "error",
  requestId: string = newRequestId()
): string {
  const detail = describe(cause);

  safe(() => {
    // One line, one object, stable keys. `level` and `code` first because those
    // are what a filter is written against.
    console.error(
      JSON.stringify({
        level: severity,
        code: context.code,
        requestId,
        route: context.route,
        userId: context.userId,
        error: detail.name,
        message: detail.message,
        ...(context.extra ? { extra: context.extra } : {}),
        stack: detail.stack,
        at: new Date().toISOString(),
      })
    );
  });

  safe(() => forwardToSentry(cause, detail, context, severity, requestId));

  return requestId;
}

/**
 * Forward to Sentry, if a DSN is configured.
 *
 * Deliberately the Store endpoint over raw fetch rather than the SDK. The SDK
 * brings instrumentation that patches the runtime, which is a real decision to
 * make about a serverless function on a hot path, and none of it is needed to
 * do the one thing wanted here: put an already-caught error somewhere that
 * alerts. If the tracker ever needs performance tracing or client-side capture,
 * swap this function for the SDK and nothing above it changes.
 *
 * Fire and forget. An error report that delays the error response has made the
 * outage worse.
 */
function forwardToSentry(
  cause: unknown,
  detail: { message: string; stack?: string; name?: string },
  context: ReportContext,
  severity: Severity,
  requestId: string
): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;

  let endpoint: string;
  let key: string;
  try {
    // https://<key>@<host>/<projectId>
    const url = new URL(dsn);
    key = url.username;
    const projectId = url.pathname.replace(/^\//, "");
    if (!key || !projectId) return;
    endpoint = `${url.protocol}//${url.host}/api/${projectId}/store/`;
  } catch {
    return;
  }

  void fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${key}, sentry_client=syla/1`,
    },
    body: JSON.stringify({
      event_id: requestId.padEnd(32, "0"),
      timestamp: new Date().toISOString(),
      platform: "node",
      level: severity,
      environment: process.env.VERCEL_ENV ?? "development",
      release: process.env.VERCEL_GIT_COMMIT_SHA,
      logger: context.route ?? "syla",
      transaction: context.route,
      // The code is the fingerprint. Grouping by message would split one
      // failure into a hundred issues the moment the message contains an id.
      fingerprint: [context.code],
      tags: { code: context.code, requestId },
      // Never the email, never course content. An error tracker is a third
      // party, and the privacy policy does not promise them anything.
      user: context.userId ? { id: context.userId } : undefined,
      extra: context.extra,
      exception: {
        values: [
          {
            type: detail.name ?? context.code,
            value: detail.message,
            stacktrace: detail.stack ? { frames: [{ function: detail.stack }] } : undefined,
          },
        ],
      },
    }),
  }).catch(() => {
    // Swallowed. See above: telemetry must never be able to fail a request.
  });
}
