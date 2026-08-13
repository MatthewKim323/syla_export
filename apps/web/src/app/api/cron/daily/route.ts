import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/errors";
import {
  pruneExpired,
  pruneUnindexable,
  reconcileBilling,
  sweepOrphanedObjects,
} from "@/lib/maintenance";
import { dispatchSyncAlerts } from "@/lib/alerts";

/**
 * Daily maintenance.
 *
 * Auth and dispatch only. The jobs themselves live in `lib/maintenance.ts` so
 * an eval can run them against a real database, because all three delete things
 * and a delete nobody tests is a delete nobody should trust.
 */

export const maxDuration = 300;

/**
 * Vercel signs cron invocations with this. Without it the endpoint is a way for
 * anyone to make us call Stripe several hundred times, which is not a data leak
 * but is very much a bill.
 *
 * Constant-time comparison, because a timing oracle on a shared secret is a
 * real if unglamorous way to lose one. Absent secret means absent endpoint: an
 * unconfigured deployment refuses rather than running maintenance unguarded.
 */
function authorized(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;

  const header = request.headers.get("authorization") ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (presented.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= presented.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/** Vercel cron issues GET. POST is accepted so it can be run by hand. */
async function run(request: NextRequest) {
  if (!authorized(request)) {
    // 404 rather than 401. There is no reason to confirm to an unauthenticated
    // caller that a maintenance endpoint is here at all.
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const startedAt = Date.now();
  try {
    // Sequential on purpose. These share a database connection budget, and a
    // maintenance job that competes with live traffic for it has made things
    // worse rather than better.
    const billing = await reconcileBilling();
    const pruned = await pruneExpired();
    const storage = await sweepOrphanedObjects();
    const unindexable = await pruneUnindexable();

    /*
     * Last, and deliberately so. The jobs above delete things and reconcile
     * money; this one talks to students. Running it after the others means an
     * alert about a course is composed from a database that has already had its
     * expired rows swept, and it means a failure in the noisy new job cannot
     * stop the quiet important ones from finishing.
     */
    const alerts = await dispatchSyncAlerts();

    const body = {
      ok: billing.ok && pruned.ok && storage.ok && unindexable.ok,
      durationMs: Date.now() - startedAt,
      billing,
      pruned,
      storage,
      unindexable,
      alerts,
    };

    // Non-200 when any job failed, so the platform's own cron monitoring shows
    // it rather than requiring somebody to read the body.
    return NextResponse.json(body, { status: body.ok ? 200 : 500 });
  } catch (e) {
    return fail("cron_failed", 500, e);
  }
}

export const GET = run;
export const POST = run;
