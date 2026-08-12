import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_INDEXABLE_PAGES } from "@syla/core";
import { entitlesPro, planForPriceId, stripe, toStatus, billingConfigured } from "@/lib/stripe";
import { report } from "@/lib/observe";

/**
 * The work nothing else does.
 *
 * Every other write in Syla happens because somebody asked for it. These three
 * jobs exist because the absence of a request is exactly the problem: a webhook
 * that never arrived leaves no trace, and an expired row is not going to delete
 * itself.
 *
 * They live here rather than inside the route so they can be run against a real
 * database by an eval. A maintenance job that only exists as an HTTP handler is
 * a maintenance job nobody tests, and all three of these delete things.
 */

/** Bounded so one run cannot become an unbounded scan as the corpus grows. */
const RECONCILE_LIMIT = 500;
const ORPHAN_USERS_PER_RUN = 50;

export interface JobResult {
  ok: boolean;
  [key: string]: unknown;
}

/**
 * Make Syla's idea of who is paying agree with Stripe's.
 *
 * Entitlement only ever moved when a webhook arrived and succeeded. Stripe
 * retries for a while and then gives up, and at that point the account is on
 * the wrong tier permanently with nothing anywhere to say so: a student who
 * cancelled keeps Pro, or worse, a student who paid does not get it.
 *
 * Stripe is the authority here and Syla is a cache, so this reads the
 * subscription and re-applies it. Every correction is reported, because a
 * correction is not a success story: it means a webhook was lost, and a pattern
 * of them means something is wrong with delivery rather than with one event.
 */
export async function reconcileBilling(): Promise<JobResult> {
  if (!billingConfigured()) return { ok: true, skipped: "billing not configured" };

  const admin = createAdminClient();
  const { data: accounts, error } = await admin
    .from("users")
    .select("id, tier, subscription_status, billing_subscription_id")
    .not("billing_subscription_id", "is", null)
    .limit(RECONCILE_LIMIT);

  if (error) {
    report(error, { code: "reconcile_read_failed" });
    return { ok: false, error: "could not read accounts" };
  }

  let checked = 0;
  let corrected = 0;
  const failures: string[] = [];

  for (const account of accounts ?? []) {
    checked++;
    try {
      const subscription = await stripe().subscriptions.retrieve(
        account.billing_subscription_id as string
      );
      const item = subscription.items.data[0];
      if (!item || subscription.items.data.length !== 1) continue;

      const plan = planForPriceId(item.price.id);
      if (!plan) continue;

      const status = toStatus(subscription.status);
      const tier = entitlesPro(status) ? "pro" : "free";

      // Only write when something actually disagrees. An unconditional update
      // would touch every row every day and make `tier_updated_at` meaningless.
      if (account.tier === tier && account.subscription_status === status) continue;

      const { error: writeError } = await admin
        .from("users")
        .update({
          tier,
          subscription_status: status,
          tier_updated_at: new Date().toISOString(),
          subscription_cancel_at_period_end: subscription.cancel_at_period_end,
          current_period_end: item.current_period_end
            ? new Date(item.current_period_end * 1000).toISOString()
            : null,
        })
        .eq("id", account.id);
      if (writeError) throw writeError;

      corrected++;
      // Warning, not error: the repair worked. What deserves attention is that
      // it was needed at all.
      report(
        new Error(
          `entitlement drifted: ${account.tier}/${account.subscription_status} -> ${tier}/${status}`
        ),
        { code: "billing_drift_corrected", userId: account.id as string },
        "warning"
      );
    } catch (e) {
      failures.push(String(account.id));
      report(e, { code: "reconcile_account_failed", userId: account.id as string }, "warning");
    }
  }

  // Said out loud rather than inferred from a count, because a bound that
  // silently truncates reads as "everything is reconciled" when it is not.
  const truncated = (accounts?.length ?? 0) >= RECONCILE_LIMIT;

  return { ok: failures.length === 0, checked, corrected, failed: failures.length, truncated };
}

/**
 * Delete what has expired.
 *
 * Authorization codes live five minutes, access tokens an hour, pairing codes
 * ten. All of them were checked for expiry at read time and then kept forever,
 * so the tables grew monotonically and every expired row was a hash of a
 * credential retained past any use for it.
 *
 * Refresh tokens get a grace period rather than going at expiry. Reuse
 * detection is what turns a stolen refresh token into a revoked chain, and it
 * only works while the row is still there to be recognised: deleting on the
 * minute would turn theft into an ordinary "unknown token" and lose the signal.
 */
export async function pruneExpired(): Promise<JobResult> {
  const admin = createAdminClient();
  const now = new Date();
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();

  const jobs: { table: string; column: string; before: string }[] = [
    { table: "oauth_auth_codes", column: "expires_at", before: iso(1) },
    { table: "oauth_tokens", column: "expires_at", before: iso(30) },
    { table: "pairing_codes", column: "expires_at", before: iso(1) },
    // Windows are minutes long; an hour is already far past any live bucket.
    { table: "rate_limits", column: "window_start", before: new Date(now.getTime() - 3_600_000).toISOString() },
  ];

  const deleted: Record<string, number> = {};
  let ok = true;

  for (const job of jobs) {
    // `count` on the delete itself, rather than selecting the rows back. These
    // sweeps can be large and there is no reason to carry every deleted row
    // across the wire to arrive at a number.
    const { count, error } = await admin
      .from(job.table)
      .delete({ count: "exact" })
      .lt(job.column, job.before);

    if (error) {
      ok = false;
      report(error, { code: "prune_failed", extra: { table: job.table } });
      continue;
    }
    deleted[job.table] = count ?? 0;
  }

  return { ok, deleted };
}

/**
 * Un-index anything that should never have been indexed.
 *
 * `MAX_INDEXABLE_PAGES` keeps books out from now on, but it is enforced at
 * parse time and therefore only applies to files arriving after it shipped.
 * Everything already in the index predates it, and in the measured corpus that
 * was 721 chunks from two textbooks: 15.3% of every chunk in the database, and
 * 405 pages of a regression textbook competing with the professor's own slides
 * on every search.
 *
 * Runs on a schedule rather than as a one-off script so that changing the
 * threshold later is a one-line edit rather than a migration plus a backfill.
 * The artifact row survives, exactly as it does at parse time: the student can
 * still be told the textbook exists, and none of it is searchable.
 */
export async function pruneUnindexable(): Promise<JobResult> {
  const admin = createAdminClient();

  const { data: books, error } = await admin
    .from("artifacts")
    .select("id, page_count, title")
    .gt("page_count", MAX_INDEXABLE_PAGES)
    .eq("parse_status", "parsed");

  if (error) {
    report(error, { code: "unindexable_read_failed" });
    return { ok: false, error: "could not read artifacts" };
  }

  let removedChunks = 0;
  const titles: string[] = [];

  for (const book of books ?? []) {
    const { count, error: deleteError } = await admin
      .from("chunks")
      .delete({ count: "exact" })
      .eq("artifact_id", book.id);

    if (deleteError) {
      report(deleteError, { code: "unindexable_prune_failed", extra: { artifactId: book.id } });
      continue;
    }

    await admin
      .from("artifacts")
      .update({
        parse_status: "skipped",
        parse_error: `${book.page_count} pages: kept as a reference, not searchable`,
      })
      .eq("id", book.id);

    removedChunks += count ?? 0;
    titles.push(String(book.title).slice(0, 60));
  }

  return { ok: true, documents: books?.length ?? 0, removedChunks, titles: titles.slice(0, 5) };
}

/**
 * Remove stored files nothing points at.
 *
 * Account deletion and course deletion both remove their objects, and both were
 * verified. This covers the gap between them: an upload that got a signed URL,
 * succeeded, and never reached `/api/artifacts/process`, which leaves bytes in
 * a bucket we pay for with no row referencing them.
 *
 * Bounded per run and stated in the response, because a sweep that silently
 * covers a slice of accounts and reports success is worse than one that admits
 * what it skipped.
 */
export async function sweepOrphanedObjects(): Promise<JobResult> {
  const admin = createAdminClient();

  const { data: users, error } = await admin
    .from("users")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(ORPHAN_USERS_PER_RUN);

  if (error) {
    report(error, { code: "orphan_sweep_read_failed" });
    return { ok: false, error: "could not list accounts" };
  }

  let scanned = 0;
  let removed = 0;

  for (const user of users ?? []) {
    const userId = user.id as string;
    const { data: objects, error: listError } = await admin.storage
      .from("artifacts")
      .list(userId, { limit: 1000 });
    if (listError || !objects?.length) continue;

    scanned += objects.length;

    const { data: rows } = await admin
      .from("artifacts")
      .select("blob_key")
      .eq("user_id", userId)
      .not("blob_key", "is", null);
    const known = new Set((rows ?? []).map((r) => r.blob_key as string));

    // A young object may be an upload still in flight between the signed URL
    // and /process, so anything from the last day is left alone.
    const cutoff = Date.now() - 86_400_000;
    const orphans = objects
      .filter((o) => !known.has(`${userId}/${o.name}`))
      .filter((o) => !o.created_at || new Date(o.created_at).getTime() < cutoff)
      .map((o) => `${userId}/${o.name}`);

    if (!orphans.length) continue;
    const { error: rmError } = await admin.storage.from("artifacts").remove(orphans);
    if (rmError) {
      report(rmError, { code: "orphan_remove_failed", userId });
      continue;
    }
    removed += orphans.length;
  }

  return {
    ok: true,
    accounts: users?.length ?? 0,
    scanned,
    removed,
    truncated: (users?.length ?? 0) >= ORPHAN_USERS_PER_RUN,
  };
}
