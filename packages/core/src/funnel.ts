/**
 * The steps between a video and a subscriber.
 *
 * Written down once, in core, because the same names have to be emitted by the
 * web app, read by the operations page, and quoted in a conversation about
 * whether to pay a creator again. Three spellings of "connected" is three
 * different numbers and no way to tell which is right.
 *
 * **Milestones, not behaviour.** Every step below is a thing that either
 * happened or did not, once, per person. Nothing here records what anyone
 * asked, what any document contains, or where they moved a cursor. That is a
 * deliberate ceiling on what this system is allowed to become: the moment it
 * starts logging questions it becomes a thing the privacy policy has to
 * apologise for.
 */

export const FUNNEL_STEPS = [
  /** Landed on the marketing site. The denominator for everything below. */
  "landing_view",
  /** Reached the sign-in screen: intent, rather than curiosity. */
  "signup_started",
  /** There is now an account. */
  "signup_completed",
  /** Told us which school they attend, which is the first thing they have to do. */
  "school_confirmed",
  /** The extension is installed and paired with the account. */
  "extension_paired",
  /** At least one course's material has landed. */
  "course_synced",
  /** An assistant holds a live grant: ChatGPT can reach their coursework. */
  "assistant_connected",
  /**
   * The one that matters.
   *
   * A student asked their assistant something that required their real course
   * data, Syla found it, and it went back. Not an account, not an install, not
   * a connection: the first moment the product did the thing it promises.
   *
   * Everything above this is setup a person tolerates. The gap between
   * `assistant_connected` and this is the most expensive number in the
   * business, because it is where somebody who did all the work still never
   * saw it work.
   */
  "activated",
  /** They came back and did it again. One is a demo; two is a habit. */
  "activated_again",
  /** Saw what it costs. */
  "pricing_viewed",
  /** Went to Stripe. */
  "checkout_started",
  /** Paid. */
  "subscription_created",
] as const;

export type FunnelStep = (typeof FUNNEL_STEPS)[number];

/** Where somebody came from, captured once and never overwritten. */
export interface Attribution {
  /** The creator code from `?ref=`. The unit a spending decision is made about. */
  ref?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  /** Which page they landed on, so a hook can be told from a campaign. */
  landingPath?: string;
}

/**
 * A creator code that is safe to put in a URL, a database, and a log line.
 *
 * Lowercased so `Berkeley_Jasmine` and `berkeley_jasmine` are one creator
 * rather than two half-sized cohorts. Bounded and restricted to an obvious
 * alphabet, because this arrives from a query string a stranger controls and
 * ends up in a `group by`.
 *
 * Returns undefined rather than a sanitised approximation: a code that does not
 * match is not a creator, and silently attributing them to a mangled string
 * would put revenue against a campaign that does not exist.
 */
export function cleanRef(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim().toLowerCase();
  if (!value || value.length > 64) return undefined;
  return /^[a-z0-9][a-z0-9_-]*$/.test(value) ? value : undefined;
}

/** Same rules for UTM fields, which arrive from the same untrusted place. */
export function cleanUtm(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim().toLowerCase();
  if (!value || value.length > 64) return undefined;
  return /^[a-z0-9][a-z0-9_.\- ]*$/.test(value) ? value : undefined;
}

/** Read attribution off a URL's query string. Everything is optional. */
export function attributionFrom(params: URLSearchParams, landingPath?: string): Attribution | null {
  const attribution: Attribution = {
    ref: cleanRef(params.get("ref")),
    utmSource: cleanUtm(params.get("utm_source")),
    utmMedium: cleanUtm(params.get("utm_medium")),
    utmCampaign: cleanUtm(params.get("utm_campaign")),
  };
  if (landingPath) attribution.landingPath = landingPath.slice(0, 200);

  // A landing path alone is not attribution. Without at least one real source
  // this is an ordinary direct visit, and recording it as attributed would put
  // every organic arrival into whichever campaign was checked first.
  const attributed =
    attribution.ref || attribution.utmSource || attribution.utmMedium || attribution.utmCampaign;
  return attributed ? attribution : null;
}

/**
 * The conversion rates worth looking at, given a funnel's counts.
 *
 * Named because the interesting ratio is not signup-to-paid. It is
 * `connected -> activated`: the people who did every piece of setup and still
 * never saw the product work. If that number is bad, no amount of traffic
 * fixes it, and buying more traffic makes it more expensive to discover.
 */
export interface FunnelCounts {
  visitors: number;
  signups: number;
  synced: number;
  connected: number;
  activated: number;
  subscribed: number;
}

export interface FunnelRates {
  visitorToSignup: number;
  signupToSynced: number;
  syncedToConnected: number;
  /** The one to watch. */
  connectedToActivated: number;
  activatedToPaid: number;
  visitorToPaid: number;
}

const ratio = (numerator: number, denominator: number) =>
  denominator > 0 ? numerator / denominator : 0;

export function funnelRates(counts: FunnelCounts): FunnelRates {
  return {
    visitorToSignup: ratio(counts.signups, counts.visitors),
    signupToSynced: ratio(counts.synced, counts.signups),
    syncedToConnected: ratio(counts.connected, counts.synced),
    connectedToActivated: ratio(counts.activated, counts.connected),
    activatedToPaid: ratio(counts.subscribed, counts.activated),
    visitorToPaid: ratio(counts.subscribed, counts.visitors),
  };
}

/**
 * What one visitor is worth, and what a creator may therefore be paid.
 *
 * Deliberately returns null rather than zero when nobody has subscribed yet.
 * Zero reads as "this creator failed"; null reads as "not enough has happened
 * to say", and at the volumes a first cohort produces those are very different
 * conclusions to draw about somebody's contract.
 */
export function revenuePerVisitor(
  counts: Pick<FunnelCounts, "visitors" | "subscribed">,
  monthlyPriceCents: number
): number | null {
  if (!counts.visitors) return null;
  if (!counts.subscribed) return null;
  return (counts.subscribed * monthlyPriceCents) / counts.visitors / 100;
}
