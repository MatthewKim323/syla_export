/**
 * What every state in the system is called, and what it means.
 *
 * Written down once because it was previously written down per screen. The
 * semester page held a private STATUS_STYLES map, the course page invented its
 * own words for the same rows, and a student reading "Needs sources" in one
 * place and "attention" in another concludes the product is confused. They are
 * right: two names for one state is two states as far as anybody reading is
 * concerned.
 *
 * Three rules hold this together.
 *
 * **Tone is a name, not a colour.** Core has no idea what a token is and must
 * not: the palette belongs to the app, and the extension renders the same
 * states against ChatGPT's palette instead of ours. Consumers map tone to
 * whatever their surface uses.
 *
 * **A bad state carries its own explanation.** `detail` is required by
 * convention wherever the state is something other than fine, because a status
 * chip that says "Failed" and nothing else is a support ticket with extra
 * steps. The student needs the reason and the next action in the same breath.
 *
 * **Unknown states degrade rather than throw.** These strings come out of
 * Postgres enums that a migration can extend, and a UI that crashes on a value
 * it has not been taught is worse than one that shows the raw value.
 */

/**
 * How a state should feel, independent of how it looks.
 *
 * `working` is deliberately separate from `info`: something in progress wants
 * motion and something merely notable does not, and that distinction is lost
 * the moment they share a name.
 */
export type Tone = "neutral" | "info" | "good" | "working" | "warn" | "bad";

export interface StatusMeaning {
  /** What the student reads. Sentence case, no terminal punctuation. */
  label: string;
  tone: Tone;
  /** Why this happened and what to do. Present whenever the state is not fine. */
  detail?: string;
}

/** A Classroom Brain, as a whole. */
export const BRAIN_STATUS: Record<string, StatusMeaning> = {
  empty: {
    label: "No sources",
    tone: "neutral",
    detail: "Nothing has been synced for this class yet, so an assistant has nothing to read.",
  },
  syncing: { label: "Syncing", tone: "working" },
  ready: { label: "Ready", tone: "good" },
  attention: {
    label: "Needs sources",
    tone: "warn",
    detail:
      "Syla has this class but almost no material for it. Check that the extension could reach the Files or Modules tab.",
  },
  error: {
    label: "Sync failed",
    tone: "bad",
    detail: "The last sync did not finish. Health has the reason and a way to run it again.",
  },
};

/** One file, on its way into the Brain. */
export const PARSE_STATUS: Record<string, StatusMeaning> = {
  pending: {
    label: "Waiting",
    tone: "neutral",
    detail: "Downloaded and queued. It becomes searchable once it has been read and indexed.",
  },
  parsing: { label: "Reading", tone: "working" },
  parsed: { label: "Indexed", tone: "good" },
  skipped: {
    label: "Skipped",
    tone: "neutral",
    // The most misread state in the product. A skipped dataset is a decision,
    // not a failure, and saying so is what stops it looking like a bug.
    detail:
      "Deliberately not indexed. Datasets, archives, and media teach a Brain nothing, and the meaning lives in the lecture that discusses them.",
  },
  failed: {
    label: "Could not read",
    tone: "bad",
    detail: "The file was reached but could not be extracted. Health can retry it.",
  },
};

/** One run of the collector. */
export const SYNC_STATUS: Record<string, StatusMeaning> = {
  running: { label: "Running", tone: "working" },
  success: { label: "Complete", tone: "good" },
  partial: {
    label: "Partly complete",
    tone: "warn",
    // Partial now means data was lost. It used to mean any warning at all,
    // which made every sync yellow and trained students to ignore the colour.
    detail: "Some material could not be collected. What was collected is indexed and usable.",
  },
  failed: {
    label: "Failed",
    tone: "bad",
    detail: "Nothing was collected. Usually the Canvas session had expired.",
  },
};

/** One generated lecture note. */
export const NOTE_STATUS: Record<string, StatusMeaning> = {
  queued: { label: "Queued", tone: "neutral" },
  writing: { label: "Writing", tone: "working" },
  ready: { label: "Ready", tone: "good" },
  degraded: {
    label: "Partly cited",
    tone: "warn",
    detail:
      "Some slide references did not match the deck and were removed. Everything else is unchanged.",
  },
  failed: {
    label: "Failed",
    tone: "bad",
    detail: "The note could not be written from this deck. Nothing was charged against your limit.",
  },
};

/** Whether an account may use the product at all. Separate from being signed in. */
export const ACCESS_STATUS: Record<string, StatusMeaning> = {
  pending: {
    label: "Waiting for access",
    tone: "info",
    detail: "Your account exists and is not approved yet. Assistants cannot reach it until it is.",
  },
  approved: { label: "Approved", tone: "good" },
  denied: {
    label: "Access closed",
    tone: "bad",
    detail: "This account cannot be used. Connected assistants are refused immediately.",
  },
};

/**
 * Stripe's subscription state, as a student should hear it.
 *
 * `past_due` deliberately reads as a payment problem rather than a lost plan,
 * because it still entitles Pro: a card that failed on Tuesday is usually a
 * card that expired, and Stripe is still retrying. Access ends at `unpaid`.
 */
export const SUBSCRIPTION_STATUS: Record<string, StatusMeaning> = {
  none: { label: "No subscription", tone: "neutral" },
  active: { label: "Active", tone: "good" },
  trialing: { label: "Trial", tone: "good" },
  past_due: {
    label: "Payment failed",
    tone: "warn",
    detail: "Your plan is still active. Update your card before the retries run out.",
  },
  unpaid: {
    label: "Unpaid",
    tone: "bad",
    detail: "Stripe stopped retrying, so the account is back on Free.",
  },
  canceled: { label: "Canceled", tone: "neutral" },
  incomplete: {
    label: "Not finished",
    tone: "warn",
    detail: "Checkout was started but never completed.",
  },
};

export const TIER_LABEL: Record<string, StatusMeaning> = {
  free: { label: "Free", tone: "neutral" },
  pro: { label: "Pro", tone: "info" },
  plus: { label: "Plus", tone: "info" },
};

/**
 * Read a state, tolerating one nobody has taught this file about.
 *
 * The fallback shows the raw value rather than "Unknown", because a developer
 * seeing `incomplete_expired` on screen can act on it and a student seeing
 * "Unknown" cannot tell us anything useful.
 */
export function meaning(
  table: Record<string, StatusMeaning>,
  key: string | null | undefined
): StatusMeaning {
  if (!key) return { label: "Unknown", tone: "neutral" };
  return table[key] ?? { label: key.replace(/_/g, " "), tone: "neutral" };
}
