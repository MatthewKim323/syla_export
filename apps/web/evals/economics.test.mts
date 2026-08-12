/**
 * Whether the plans make money.
 *
 * `plans.ts` says a limit nobody enforces is a lie in the pricing page. This is
 * the other half: a limit nobody costed is a guess about the bank balance.
 *
 * The invariants below are business rules, not arithmetic. The one that caught a
 * live bug is the first: Pro's spend ceiling had been set equal to the price on
 * the reasoning that the worst an account can do is cost what it paid, which
 * quietly ignored the cost of holding 1.5 GB of index. Worst-case Pro margin was
 * **negative**, and the accounts it lost money on were the ones using everything
 * they bought. No invoice would have shown that for months.
 *
 * Every figure comes from `MEASURED`, taken off the live corpus. When those
 * change, re-measure and let these fail rather than adjusting them to agree.
 */
import {
  MAX_INDEXABLE_PAGES,
  MEASURED,
  PLANS,
  SUBSCRIPTION_PLANS,
  breakEvenConversionRate,
  isTooLongToIndex,
  lifetimeMarginUsd,
  proMarginUsd,
  realisticCost,
  tierCost,
  maxFileBytes,
} from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nUnit economics");

// --- the invariant that was broken, twice ---------------------------------
{
  /*
   * The first version of this cap was $8.00 against a $7.99 price and lost
   * money at the ceiling. The second was $7.00, which was positive and still
   * only a 12% gross margin, because one monthly number was doing two jobs:
   * it had to be large enough to index a whole term, so it also permitted that
   * much querying every month forever.
   *
   * Splitting indexing from querying is what fixed it. These assertions are
   * about the recurring number, because that is the one that compounds.
   */
  const price = SUBSCRIPTION_PLANS.monthly.priceCents / 100;
  const atCeiling = proMarginUsd("pro", true);

  check("Pro makes money on a student who maxes every limit", atCeiling > 0, `$${atCeiling.toFixed(2)}`);
  check(
    "and the recurring margin is a business, not a rounding error",
    atCeiling / price >= 0.5,
    `${((atCeiling / price) * 100).toFixed(0)}% at the ceiling`
  );

  // Over a whole subscription, which is the unit that actually matters: month
  // one carries the indexing and every month after is nearly free.
  for (const months of [1, 3, 4]) {
    const margin = lifetimeMarginUsd("pro", months, true);
    check(
      `Pro is profitable at the ceiling over ${months} month${months > 1 ? "s" : ""}`,
      margin > 0,
      `$${margin.toFixed(2)}`
    );
  }

  check(
    "the query ceiling is a fraction of the price, not equal to it",
    PLANS.pro.monthlyQueryCapUsd <= price * 0.25,
    `cap $${PLANS.pro.monthlyQueryCapUsd} vs $${price}`
  );

  // Indexing is bounded separately, so it can be generous without the monthly
  // ceiling inheriting that generosity forever.
  check(
    "indexing has its own budget rather than borrowing the monthly one",
    PLANS.pro.indexingCapUsdPerCourse > 0 && PLANS.pro.indexingCapUsdPerCourse !== PLANS.pro.monthlyQueryCapUsd
  );
}

// --- books are not teaching material --------------------------------------
{
  check("a lecture deck is always indexable", !isTooLongToIndex(63));
  check("and a textbook never is", isTooLongToIndex(284) && isTooLongToIndex(370));
  /*
   * The threshold has to sit in the gap the corpus actually shows, not near
   * either edge. The largest real lecture was 63 pages and the smallest
   * textbook 284; a cut at 70 would start refusing genuine decks and one at 250
   * would keep admitting books.
   */
  check(
    "the threshold sits in the empty space between them",
    MAX_INDEXABLE_PAGES > 63 * 1.5 && MAX_INDEXABLE_PAGES < 284 * 0.9,
    `${MAX_INDEXABLE_PAGES} pages`
  );
  check("an unknown page count is indexed rather than silently dropped", !isTooLongToIndex(null) && !isTooLongToIndex(undefined));
  // Not a plan lever: selling somebody a worse index for more money would be
  // an odd thing to do.
  check(
    "and it applies to every tier equally",
    !("maxPagesPerArtifact" in PLANS.free) && !("maxPagesPerArtifact" in PLANS.pro)
  );
}

// --- free must be cheap enough to give away -------------------------------
{
  const free = tierCost("free");
  const realistic = realisticCost("free");

  check(
    "a free account cannot cost more than a dollar a month, ever",
    free.worstCaseMonthlyUsd <= 1,
    `$${free.worstCaseMonthlyUsd.toFixed(3)} worst case`
  );
  check(
    "and its one-off indexing is cents, not dollars",
    free.ingestUsd < 0.25,
    `$${free.ingestUsd.toFixed(3)} to index everything free allows`
  );
  check(
    "and a real free student costs cents",
    realistic.worstCaseMonthlyUsd < 0.1,
    `$${realistic.worstCaseMonthlyUsd.toFixed(4)}`
  );

  const rate = breakEvenConversionRate();
  /*
   * The number the whole tier design turns on.
   *
   * If free had to convert at 10% to pay for itself, the tier would be a
   * liability and the right move would be to cripple it. At well under 1% it is
   * cheap enough that the correct optimisation is the opposite one: let a free
   * student index their whole class so the product actually works on it.
   */
  check(
    "free pays for itself at a conversion rate a normal funnel reaches",
    rate < 0.02,
    `${(rate * 100).toFixed(2)}% — 1 in ${Math.round(1 / rate)}`
  );
}

// --- the free tier does not cripple the product ---------------------------
{
  /*
   * Set against the measured corpus rather than against a feeling. The heaviest
   * real course holds 309 artifacts and a typical one under 50, so 150 covers
   * every ordinary class completely and clips only the extreme tail.
   *
   * Below about 100 a free student in a file-heavy class indexes a fraction of
   * their material, gets visibly worse answers than Syla can produce, and
   * concludes the product does not work. That is the most expensive way to save
   * twelve cents available to us.
   */
  check(
    "free indexes a whole ordinary course",
    PLANS.free.maxArtifactsPerCourse >= 100,
    `${PLANS.free.maxArtifactsPerCourse} artifacts`
  );
  check(
    "the wall is how many classes, not how good one class is",
    PLANS.free.activeCourses === 1 && PLANS.free.maxArtifactsPerCourse >= 100
  );
}

// --- file caps sit above real material, below abuse -----------------------
{
  const freeCapBytes = maxFileBytes("free");
  check(
    "the free file cap never fires on real coursework",
    freeCapBytes > MEASURED.p99FileBytes * 2,
    `cap ${(freeCapBytes / 1048576).toFixed(0)} MB vs p99 ${(MEASURED.p99FileBytes / 1048576).toFixed(2)} MB`
  );
  // The largest file ever ingested was 7.3 MB. A cap under that would start
  // refusing genuine scanned decks.
  check("and still admits the largest file ever seen", freeCapBytes > 7.3 * 1048576);
  check("while staying tight enough to bound abuse", freeCapBytes <= 10 * 1048576);
  check("Pro is more generous than free", maxFileBytes("pro") > freeCapBytes);
}

// --- the ladder must be monotonic -----------------------------------------
{
  // A paid tier that is worse than free on any axis is a bug somebody will find
  // on the day they upgrade and immediately ask for a refund.
  const axes: (keyof typeof PLANS.free)[] = [
    "activeCourses",
    "maxArtifactsPerCourse",
    "maxFileMb",
    "llmIntegrations",
    "changeHistoryDays",
    "notesPerMonth",
    "monthlyQueryCapUsd",
    "indexingCapUsdPerCourse",
  ];
  for (const axis of axes) {
    const free = PLANS.free[axis] as number;
    const pro = PLANS.pro[axis] as number;
    check(`Pro is at least as generous as free on ${String(axis)}`, pro >= free, `${free} -> ${pro}`);
  }
  check("and Plus at least matches Pro on classes", PLANS.plus.activeCourses >= PLANS.pro.activeCourses);
  check("and syncs at least as often", PLANS.plus.minSyncIntervalMinutes <= PLANS.pro.minSyncIntervalMinutes);
}

// --- the measurements are still plausible ---------------------------------
{
  // A tripwire, not a test of arithmetic. If somebody edits MEASURED to make a
  // limit look affordable, this is what notices.
  check("per-chunk cost is in the range a 1536-dim vector implies", MEASURED.bytesPerChunk > 10_000 && MEASURED.bytesPerChunk < 40_000);
  check("embedding price is in the right order of magnitude", MEASURED.embedUsdPerThousandChunks > 0.01 && MEASURED.embedUsdPerThousandChunks < 0.5);
  check("and the measurement is dated, so staleness is visible", /^\d{4}-\d{2}-\d{2}$/.test(MEASURED.measuredOn));
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
