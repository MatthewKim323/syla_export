import Link from "next/link";
import { Check } from "lucide-react";
import {
  PLANS,
  SUBSCRIPTION_PLANS,
  formatPrice,
  monthlyEquivalentCents,
  plural,
  savingVsMonthlyPercent,
} from "@syla/core";

/**
 * What it costs.
 *
 * The landing page had no pricing at all, which is the wrong kind of quiet: a
 * student deciding whether to connect their whole semester to something wants
 * to know what happens when the free part ends, and finding out later is how
 * trust gets spent.
 *
 * **Every number here is read from `packages/core/src/plans.ts`.** `BILLING.md`
 * requires it, the checkout session, the upgrade card, and any pricing page
 * all read from the same constants, so the number a student sees and the number
 * Stripe charges cannot drift apart. Typing a price directly into this file
 * would work today and become a lie the first time the catalog moves.
 *
 * ── Two tiers, not four ─────────────────────────────────────────────────────
 *
 * This was Free, Monthly, 3 months and 4 months, four columns across. All three
 * paid columns resolve to the same `PLANS.pro`: the only thing that differs is
 * how often Stripe charges. Presenting them as separate tiers meant writing the
 * same capability three times, and because the same sentence three times reads
 * as padding, each column had been reworded slightly — "contextual retrieval
 * and learning memory", "contextual retrieval, the better index", "cross-course
 * planning and contextual retrieval". Cosmetic wording dressed as a feature
 * ladder, with ragged column heights implying the differences meant something.
 *
 * One Pro column, one feature list, and the cadences as a price row inside it.
 * A student compares what they get once and then picks how often to pay.
 *
 * ── Why the per-month figure is here ────────────────────────────────────────
 *
 * $7.99, $19.99 and $24.99 are three numbers in three different units, and in
 * that order the best-value plan looks like the most expensive one. The
 * per-month equivalent is the only form in which the ladder is readable, and
 * without it the longest plan's saving is invisible.
 *
 * ── No selector ─────────────────────────────────────────────────────────────
 *
 * A cadence toggle would make this a client component. The page is deliberately
 * server-rendered except for `Motion`, and three prices fit on three lines, so
 * there is nothing to toggle: all three are simply shown.
 */

const CADENCES = [
  SUBSCRIPTION_PLANS.monthly,
  SUBSCRIPTION_PLANS.three_month,
  SUBSCRIPTION_PLANS.four_month,
];

/** Stated once, because it is true once. */
const PRO_FEATURES = [
  plural(PLANS.pro.activeCourses, "class", "classes") + ", synced hourly",
  "Automatic context inside ChatGPT",
  "Source-grounded answers with citations",
  "Cross-course planning across your whole term",
  "Contextual retrieval and the better index",
  "A year of changes and learning memory",
];

const FREE_FEATURES = [
  // PLANS.free.activeCourses is 1, and this read "1 classes" until the count
  // and its noun were made to agree.
  plural(PLANS.free.activeCourses, "class", "classes") + ", synced twice a day",
  "Automatic context inside ChatGPT",
  "Source-grounded answers with citations",
  plural(PLANS.free.changeHistoryDays, "day") + " of meaningful course changes",
];

function Features({ items }: { items: string[] }) {
  return (
    <ul className="mt-6 space-y-2.5">
      {items.map((f) => (
        <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed">
          <Check size={13} className="mt-1 shrink-0 text-accent" />
          <span className="text-ink-soft">{f}</span>
        </li>
      ))}
    </ul>
  );
}

export function Pricing() {
  return (
    <div className="figcols grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      {/* Free */}
      <div className="px-0 py-8 md:pr-10">
        <h3 className="text-[15px] font-medium text-ink">Free</h3>

        <div className="mt-4 flex items-baseline gap-2">
          <span className="display text-[40px] leading-none text-ink">$0</span>
          <span className="text-[13px] text-ink-faint">forever</span>
        </div>

        <p className="mt-3 max-w-[30ch] text-[14px] leading-relaxed text-ink-soft">
          Enough to prove it on one real class.
        </p>

        <Features items={FREE_FEATURES} />
      </div>

      {/* Pro */}
      <div className="px-0 py-8 md:pl-10">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-[15px] font-medium text-ink">Pro</h3>
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent-ink">
            Every class you take
          </span>
        </div>

        {/* The three cadences. Same product, three ways to pay for it, with the
            comparable unit spelled out on each so the ladder is readable. */}
        <dl className="mt-4 space-y-3">
          {CADENCES.map((plan) => {
            const perMonth = monthlyEquivalentCents(plan);
            const saving = savingVsMonthlyPercent(plan);
            return (
              <div key={plan.id} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <dt className="sr-only">{plan.label}</dt>
                <dd className="flex flex-wrap items-baseline gap-x-2.5">
                  <span
                    className={
                      plan.id === "monthly"
                        ? "display text-[40px] leading-none text-ink"
                        : "display text-[26px] leading-none text-ink"
                    }
                  >
                    {formatPrice(plan.priceCents)}
                  </span>
                  <span className="text-[13px] text-ink-faint">
                    {plan.id === "monthly" ? "a month" : `every ${plan.label.toLowerCase()}`}
                  </span>
                  {saving > 0 && (
                    <span className="text-[12.5px] text-ink-quiet">
                      {formatPrice(perMonth)} a month · {saving}% less
                    </span>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>

        <p className="mt-4 max-w-[38ch] text-[14px] leading-relaxed text-ink-soft">
          The same Syla either way. The only difference is how often you are charged.
        </p>

        <Features items={PRO_FEATURES} />
      </div>

      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-faint md:col-span-2">
        Paid plans renew automatically at their listed cadence and can be canceled anytime through
        Stripe.{" "}
        <Link href="/waitlist" className="text-accent-ink transition hover:text-accent">
          Request access
        </Link>
        .
      </p>
    </div>
  );
}
