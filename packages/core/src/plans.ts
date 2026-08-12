/**
 * Plan limits.
 *
 * Deliberately in code rather than the database: these get tuned constantly
 * during pricing discovery, and a migration per experiment is friction we do
 * not need. `users.tier` in Postgres is the entitlement source of truth; this
 * file only says what a tier means.
 *
 * Every limit here should be enforceable at a single, obvious choke point.
 * A limit nobody enforces is a lie in the pricing page.
 */

export type Tier = "free" | "pro" | "plus";

/**
 * What a student actually costs, measured rather than guessed.
 *
 * Taken from the live corpus on 12 August 2026: three real courses, 4,713
 * chunks, 310 stored files, and every inference call the service had ever made.
 * Recorded here because every number below was chosen from these, and the next
 * person to tune a limit should argue with the measurement rather than with a
 * previous guess.
 *
 *   per chunk        20.6 KB   (1.8 heap + 9.0 vector + 9.7 HNSW index)
 *   embedding        $0.048 per 1,000 chunks
 *
 *   heaviest course  3,214 chunks   66 MB db   106 MB files   $0.155 to ingest
 *   typical course     750 chunks   16 MB db    10 MB files   $0.036
 *
 *   file sizes       median 0.25 MB   p99 2.28 MB   max 7.3 MB
 *                    files above 10 MB: none, out of 310
 *
 * The conclusion that shaped the free tier, and it is counterintuitive:
 * **storage is not the expensive part.** At roughly $0.125/GB a whole student
 * semester costs about 2.5 cents a month to hold, so restricting how much
 * material a free student may index saves almost nothing and costs the only
 * thing free tier exists for, which is a student seeing the product work.
 *
 * What actually costs money is inference, and that is bounded directly by
 * `monthlySpendCapUsd` rather than indirectly by starving the index.
 */
export const MEASURED = {
  /** Total database bytes per chunk, including its share of the HNSW index. */
  bytesPerChunk: 20_600,
  /** USD to embed a thousand chunks with text-embedding-3-large at 1536 dims. */
  embedUsdPerThousandChunks: 0.048,
  /** Chunks produced by a file-heavy course. The tail worth planning for. */
  chunksHeaviestCourse: 3_214,
  /** Chunks produced by an ordinary course. */
  chunksTypicalCourse: 750,
  /** 99th percentile stored file, in bytes. Nothing observed exceeded 7.3 MB. */
  p99FileBytes: 2_390_000,
  measuredOn: "2026-08-12",
} as const;


export interface PlanLimits {
  /** Courses that sync. Extra courses stay visible but paused, never deleted. */
  activeCourses: number;
  /** Floor on background re-sync frequency. */
  minSyncIntervalMinutes: number;
  /** Files indexed per course. Beyond this, ingestion stops and the UI says so. */
  maxArtifactsPerCourse: number;
  /** Per-file ceiling. Big textbooks are the expensive tail. */
  maxFileMb: number;
  /** How many assistants (Claude, ChatGPT, ...) can hold a live connection. */
  llmIntegrations: number;
  /** Cross-course term questions. The clearest free/paid line. */
  crossCourseIntelligence: boolean;
  /** Persistent learning memory across conversations and models. */
  learningMemory: boolean;
  /** Days of change history retained for "what changed" answers. */
  changeHistoryDays: number;
  /**
   * Model-written context per chunk before embedding.
   *
   * The clearest free/paid line in the product, and the one the unit economics
   * actually require. Ingest costs about $0.34 per two-course corpus, paid the
   * moment someone signs up, and at a 2% conversion rate that is more than the
   * revenue those hundred signups produce. Free tier gets good retrieval; Pro
   * gets state of the art.
   */
  contextualRetrieval: boolean;
  /**
   * Lecture notes generated per month.
   *
   * A spend ceiling, not the product lever. Generation is the one path in the
   * product where a single click spends real inference money, so every tier
   * needs a bound, including paid ones. The free tier's actual limit is
   * `noteHistory` below.
   */
  notesPerMonth: number;
  /**
   * Notes a student can still open, newest first.
   *
   * This is the free tier's real wall, and it is deliberately a cap on history
   * rather than on generation. Metering generation makes the product feel
   * broken every time it refuses; capping history lets a free student feel it
   * work every single week and only lose the archive. Infinity on paid tiers.
   */
  noteHistory: number;
  /** Fusing a lecture recording's transcript with the slides. */
  fusedNotes: boolean;
  /**
   * The most this account may spend on inference in a calendar month, in USD.
   *
   * Not a product limit and never shown on the pricing page. Every other number
   * in this file describes what a student is buying; this one is the point past
   * which their usage has stopped being usage. It exists because `usage_costs`
   * recorded every paid call from the beginning and nothing ever read it to
   * refuse one, so the honest description of the spend controls was that they
   * were measurement wearing a control's clothes.
   *
   * Set to the revenue the tier produces, so the worst an account can do is
   * cost what it paid. A student who somehow burns through this was not doing
   * coursework, and the free tier's figure is simply what we are willing to
   * lose on someone who never pays.
   *
   * Realistic usage is nowhere near it. A measured two-course corpus costs
   * about $0.34 to ingest, once, and roughly $0.0002 a question after that.
   */
  monthlySpendCapUsd: number;
}

export const PLANS: Record<Tier, PlanLimits> = {
  /*
   * Free exists to get somebody to the moment the product works, on one class,
   * and then to run out of classes rather than out of quality.
   *
   * The wall is deliberately `activeCourses: 1`. Everything else is set so that
   * the one class a free student connects behaves like the real product: an
   * answer that is missing four fifths of the course is not a smaller version
   * of Syla, it is evidence that Syla does not work, and that is the impression
   * a student forms before they ever see a price.
   */
  free: {
    activeCourses: 1,
    minSyncIntervalMinutes: 720, // twice a day
    /*
     * 150, up from 60.
     *
     * The heaviest measured course holds 309 artifacts; a typical one holds
     * under 50. At 60 a student in a file-heavy class indexed a fifth of their
     * material and got visibly worse answers than the product is capable of,
     * which saved roughly twelve cents and cost the conversion. 150 covers
     * every ordinary course completely and clips only the extreme tail, whose
     * marginal cost is about a penny a month to hold.
     */
    maxArtifactsPerCourse: 150,
    /*
     * 10 MB, down from 20.
     *
     * Chosen from the distribution rather than from intuition: p99 of real
     * course material is 2.28 MB and the largest file ever ingested is 7.3 MB,
     * so this never fires on genuine coursework. What it does is halve the
     * ceiling on deliberate abuse, which is the only thing a per-file limit can
     * really do once datasets are excluded from extraction anyway.
     */
    maxFileMb: 10,
    llmIntegrations: 1,
    crossCourseIntelligence: false,
    learningMemory: false,
    changeHistoryDays: 14,
    contextualRetrieval: false,
    notesPerMonth: 4,
    noteHistory: 3,
    fusedNotes: false,
    /*
     * $0.50, down from $1.00.
     *
     * This is the number that actually protects the business, which is why it
     * tightened while the material limits loosened. The heaviest possible free
     * account costs $0.155 to index, so this still covers a full worst-case
     * ingest plus roughly seven hundred questions, and every month after the
     * first is nearly pure querying because unchanged files are never
     * re-embedded.
     *
     * Free produces no revenue, so this figure is simply what one non-paying
     * student is allowed to cost. At a thousand of them all somehow reaching
     * the ceiling it is $500, which the $50 global daily cap bounds anyway.
     */
    monthlySpendCapUsd: 0.50,
  },
  pro: {
    activeCourses: 12, // a real ceiling, not Infinity: unbounded is unpriceable
    minSyncIntervalMinutes: 60,
    maxArtifactsPerCourse: 600,
    maxFileMb: 200,
    llmIntegrations: 5,
    crossCourseIntelligence: true,
    learningMemory: true,
    changeHistoryDays: 365,
    contextualRetrieval: true,
    notesPerMonth: 120,
    noteHistory: Infinity,
    fusedNotes: false,
    /*
     * $7.00, down from $8.00.
     *
     * The old figure was set to match the $7.99 price on the reasoning that the
     * worst an account can do is cost what it paid. That reasoning forgot
     * holding: a Pro student at their ceiling also carries about 1.5 GB of
     * index, and $8.00 of inference plus $0.18 of storage is $8.18 against
     * $7.99 of revenue. The plan lost money on precisely the students who used
     * everything they bought.
     *
     * Found by making the cost model executable and asserting the margin,
     * rather than by an invoice. $7.00 leaves real margin at the ceiling and is
     * still around thirty times what a heavy Pro student actually spends.
     */
    monthlySpendCapUsd: 7.00,
  },
  plus: {
    activeCourses: 12,
    minSyncIntervalMinutes: 30,
    maxArtifactsPerCourse: 600,
    maxFileMb: 200,
    llmIntegrations: 5,
    crossCourseIntelligence: true,
    learningMemory: true,
    changeHistoryDays: 365,
    contextualRetrieval: true,
    notesPerMonth: 200,
    noteHistory: Infinity,
    fusedNotes: true,
    monthlySpendCapUsd: 15.00,
  },
};

export type BillingPlan = "monthly" | "three_month" | "four_month";

export interface SubscriptionPlan {
  id: BillingPlan;
  label: string;
  intervalMonths: 1 | 3 | 4;
  priceCents: number;
}

/**
 * Exact Stripe catalog prices. Product copy must read these rather than round.
 *
 * `label` is display only. Stripe is keyed by `id` server-side, so renaming a
 * label changes what a student reads and nothing else. They are named for the
 * unit a student actually plans in: nobody buys "4 months", they buy the rest
 * of the semester.
 */
export const SUBSCRIPTION_PLANS: Record<BillingPlan, SubscriptionPlan> = {
  monthly: { id: "monthly", label: "Monthly", intervalMonths: 1, priceCents: 799 },
  three_month: {
    id: "three_month",
    label: "Quarter",
    intervalMonths: 3,
    priceCents: 1999,
  },
  four_month: {
    id: "four_month",
    label: "Semester",
    intervalMonths: 4,
    priceCents: 2499,
  },
};

export const PRO_PRICE_CENTS = SUBSCRIPTION_PLANS.monthly.priceCents;

/**
 * What a plan works out to per month.
 *
 * A student comparing $7.99, $19.99 and $24.99 is comparing three numbers that
 * are not in the same unit, and the longest plan looks like the most expensive
 * one. Stated per month the ladder is legible in one glance, which is the only
 * reason anyone would pick the longer commitment.
 *
 * Rounded up, so the figure shown is never less than what is charged.
 */
export function monthlyEquivalentCents(plan: SubscriptionPlan): number {
  return Math.ceil(plan.priceCents / plan.intervalMonths);
}

/**
 * How much less per month than paying monthly, as a whole percent.
 *
 * Zero for the monthly plan itself, and floored rather than rounded so the
 * claim is always one a receipt can back up.
 */
export function savingVsMonthlyPercent(plan: SubscriptionPlan): number {
  const monthly = SUBSCRIPTION_PLANS.monthly.priceCents;
  const saving = (monthly - monthlyEquivalentCents(plan)) / monthly;
  return Math.max(0, Math.floor(saving * 100));
}

export function subscriptionPlan(id: BillingPlan): SubscriptionPlan {
  return SUBSCRIPTION_PLANS[id];
}

export function subscriptionPlanForInterval(months: number | null): SubscriptionPlan | null {
  return Object.values(SUBSCRIPTION_PLANS).find((plan) => plan.intervalMonths === months) ?? null;
}

/**
 * Plus, in US cents per month. Not yet set.
 *
 * Placeholder at $15 so nothing reads `undefined`, but this is an open pricing
 * decision, not a measured one. Fused notes add a transcript to every
 * generation and an ASR bill wherever a school has captions turned off, and
 * neither has been measured on real usage yet.
 */
export const PLUS_PRICE_CENTS = 1500;

export function formatPrice(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

export function limitsFor(tier: Tier): PlanLimits {
  return PLANS[tier] ?? PLANS.free;
}

/**
 * What a tier costs to serve, at its own limits.
 *
 * Executable rather than a spreadsheet, so "is the free tier profitable" is a
 * question with an answer that moves when a limit moves. The eval asserts the
 * relationship that actually matters: a free account must cost less than a
 * paying one earns, by a margin wide enough that the conversion rate does not
 * have to be heroic.
 *
 * Deliberately worst case. Every figure assumes a student fills their plan to
 * the ceiling on the heaviest kind of course, which almost nobody does. If the
 * numbers work here they work in reality.
 */
export interface TierCost {
  /** One-off, at signup: embedding everything they connect. */
  ingestUsd: number;
  /** Database megabytes held, at the plan's ceiling. */
  databaseMb: number;
  /** The most inference they may spend in a month. */
  spendCeilingUsd: number;
  /** Storage plus database, per month, at commodity object-store rates. */
  holdingUsdPerMonth: number;
  /** Everything a month at the ceiling can cost, after the first. */
  worstCaseMonthlyUsd: number;
}

/**
 * Roughly Supabase Pro's overage rate, and low enough not to flatter the model.
 *
 * Storage is an order of magnitude cheaper again, so it is folded in here
 * rather than tracked separately: at these volumes it disappears into the
 * rounding.
 */
const DB_USD_PER_GB_MONTH = 0.125;

export function tierCost(tier: Tier): TierCost {
  const limits = limitsFor(tier);

  // Chunks scale with artifacts, measured at the heaviest observed course:
  // 3,214 chunks from 309 artifacts, about ten chunks per file.
  const chunksPerArtifact = MEASURED.chunksHeaviestCourse / 309;
  const chunks = limits.activeCourses * limits.maxArtifactsPerCourse * chunksPerArtifact;

  const ingestUsd = (chunks / 1000) * MEASURED.embedUsdPerThousandChunks;
  const databaseMb = (chunks * MEASURED.bytesPerChunk) / 1_048_576;
  const holdingUsdPerMonth = (databaseMb / 1024) * DB_USD_PER_GB_MONTH;

  return {
    ingestUsd: round(ingestUsd),
    databaseMb: round(databaseMb, 1),
    spendCeilingUsd: limits.monthlySpendCapUsd,
    holdingUsdPerMonth: round(holdingUsdPerMonth),
    // The first month also pays the ingest; every month after is querying plus
    // holding, and the spend ceiling already bounds the querying.
    worstCaseMonthlyUsd: round(limits.monthlySpendCapUsd + holdingUsdPerMonth),
  };
}

/**
 * What a tier costs when somebody uses it like a student rather than like an
 * adversary.
 *
 * The worst case above is a bound and it is the wrong number to plan with.
 * Every real figure measured on the live corpus is one to two orders of
 * magnitude below it: total inference spent across the entire history of the
 * service, four thousand chunks and nine hundred queries, was 68 cents.
 *
 * Both numbers are kept because they answer different questions. The worst case
 * decides whether a limit is safe. This decides whether the business works.
 */
export function realisticCost(tier: Tier): TierCost {
  const limits = limitsFor(tier);
  // What people actually connect: one class on free, about five on paid, of
  // ordinary rather than file-heavy size.
  const courses = tier === "free" ? 1 : Math.min(5, limits.activeCourses);
  const chunks = courses * MEASURED.chunksTypicalCourse;

  const ingestUsd = (chunks / 1000) * MEASURED.embedUsdPerThousandChunks;
  const databaseMb = (chunks * MEASURED.bytesPerChunk) / 1_048_576;
  const holdingUsdPerMonth = (databaseMb / 1024) * DB_USD_PER_GB_MONTH;

  // Measured: 943 reranked queries cost $0.4518, so roughly $0.0005 each. A
  // hundred questions a month is a heavy student.
  const queryingUsdPerMonth = 100 * 0.00048;

  return {
    ingestUsd: round(ingestUsd),
    databaseMb: round(databaseMb, 1),
    spendCeilingUsd: limits.monthlySpendCapUsd,
    holdingUsdPerMonth: round(holdingUsdPerMonth),
    worstCaseMonthlyUsd: round(holdingUsdPerMonth + queryingUsdPerMonth),
  };
}

/**
 * Gross margin on a paying student.
 *
 * `atCeiling` asks whether the plan survives somebody who uses every last thing
 * they bought. That must be positive: negative means the price is wrong, not
 * that a student was greedy, and it is a bug that only shows up on the accounts
 * you least want to lose money on.
 */
export function proMarginUsd(tier: Tier = "pro", atCeiling = true): number {
  const revenue = SUBSCRIPTION_PLANS.monthly.priceCents / 100;
  const cost = atCeiling ? tierCost(tier) : realisticCost(tier);
  return round(revenue - cost.worstCaseMonthlyUsd);
}

/**
 * The conversion rate the free tier has to beat to pay for itself.
 *
 * Realistic on both sides, because comparing a worst-case free account against
 * a worst-case paying one answers a question nobody is asking: it assumes every
 * free user is an abuser and every paying user is too, simultaneously.
 *
 * Returned as a fraction. 0.005 means one free account in two hundred has to
 * subscribe.
 */
export function breakEvenConversionRate(): number {
  const freeMonthly = realisticCost("free").worstCaseMonthlyUsd;
  const margin = proMarginUsd("pro", false);
  return margin > 0 ? round(freeMonthly / margin, 5) : 1;
}

function round(n: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(n * factor) / factor;
}

/**
 * Free tier pauses courses beyond the limit rather than refusing the sync
 * outright. A student who connects four classes should see all four, with two
 * clearly marked paused and switchable, not an error telling them to pay.
 */
export function courseSyncAllowed(tier: Tier, activeCourseCount: number): boolean {
  return activeCourseCount < limitsFor(tier).activeCourses;
}

/**
 * Mime types whose contents are worth extracting, chunking, and embedding.
 *
 * Measured on a real statistics course: three dataset files accounted for 98% of
 * all bytes and none of the academic content. Embedding a 659MB CSV of survey
 * rows costs real money and teaches a Classroom Brain nothing, because the
 * meaning lives in the lecture that discusses the data, not in the rows.
 */
const INGESTIBLE_MIME_PATTERNS = [
  /^application\/pdf$/,
  /^application\/vnd\.openxmlformats-officedocument\.(presentationml|wordprocessingml)/,
  /^application\/msword$/,
  /^application\/vnd\.ms-powerpoint$/,
  /^text\/(plain|markdown|html)$/,
  /^application\/rtf$/,
];

/**
 * Nothing gets extracted above this, on any plan.
 *
 * A document this large is a scanned textbook or a corrupted export, not a
 * lecture. This is also the live storage bucket's maximum object size, so a
 * client never attempts an upload the bucket will reject before we can inspect
 * it. It is separate from the plan entitlement, which is why Pro's 200MB does
 * not override it.
 */
export const ABSOLUTE_MAX_FILE_BYTES = 50 * 1024 * 1024;

/**
 * The largest file a tier may actually put through the pipeline.
 *
 * The stricter of the plan entitlement and the absolute ceiling. Every place
 * that decides whether to download, store, parse, or embed a file has to agree
 * on one number, or the extension downloads bytes the server then refuses.
 */
export function maxFileBytes(tier: Tier): number {
  return Math.min(limitsFor(tier).maxFileMb * 1024 * 1024, ABSOLUTE_MAX_FILE_BYTES);
}

/**
 * Datasets, archives, and media. We still record that these exist, so an
 * assistant can say "this course ships a dataset called baby_names.csv", but we
 * never download or embed them.
 *
 * `byteSize` is what Canvas reported, and Canvas does not always report it.
 * A null size passes this check, which is correct (refusing every file of
 * unknown size would skip real lectures) but means size cannot be enforced
 * here alone. The upload endpoint measures the bytes it actually received and
 * is the authority.
 */
export function shouldExtractContent(
  mime: string | null,
  byteSize: number | null,
  maxBytes: number = ABSOLUTE_MAX_FILE_BYTES
): boolean {
  if (!mime) return false;
  if (!INGESTIBLE_MIME_PATTERNS.some((p) => p.test(mime))) return false;
  if (byteSize && byteSize > maxBytes) return false;

  return true;
}
