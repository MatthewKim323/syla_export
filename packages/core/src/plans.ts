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
  free: {
    activeCourses: 1,
    minSyncIntervalMinutes: 720, // twice a day
    maxArtifactsPerCourse: 60,
    maxFileMb: 20,
    llmIntegrations: 1,
    crossCourseIntelligence: false,
    learningMemory: false,
    changeHistoryDays: 14,
    contextualRetrieval: false,
    notesPerMonth: 4,
    noteHistory: 3,
    fusedNotes: false,
    monthlySpendCapUsd: 1.00,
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
    monthlySpendCapUsd: 8.00,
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
