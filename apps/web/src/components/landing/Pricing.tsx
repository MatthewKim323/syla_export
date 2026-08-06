import Link from "next/link";
import { Check } from "lucide-react";
import {
  PLANS,
  SUBSCRIPTION_PLANS,
  formatPrice,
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
 */

interface Tier {
  name: string;
  price: string;
  cadence: string;
  pitch: string;
  features: string[];
  emphasis?: boolean;
}

const TIERS: Tier[] = [
  {
    name: "Free",
    price: "$0",
    cadence: "forever",
    pitch: "Enough to prove it on one real class.",
    features: [
      `${PLANS.free.activeCourses} classes, synced twice a day`,
      "Automatic context inside ChatGPT",
      "Source-grounded answers with citations",
      `${PLANS.free.changeHistoryDays} days of meaningful course changes`,
    ],
  },
  {
    name: "Monthly",
    price: formatPrice(SUBSCRIPTION_PLANS.monthly.priceCents),
    cadence: "every month",
    pitch: "Full Syla access with the shortest commitment.",
    features: [
      `${PLANS.pro.activeCourses} classes, synced hourly`,
      "Automatic context inside ChatGPT",
      "Cross-course planning across your whole term",
      "Contextual retrieval and learning memory",
    ],
  },
  {
    name: "3 months",
    price: formatPrice(SUBSCRIPTION_PLANS.three_month.priceCents),
    cadence: "every 3 months",
    pitch: "A full academic quarter at the best balance.",
    emphasis: true,
    features: [
      `${PLANS.pro.activeCourses} classes, synced hourly`,
      "Automatic context inside ChatGPT",
      "Cross-course planning across your whole term",
      "Contextual retrieval, the better index",
      "One year of changes and learning memory",
    ],
  },
  {
    name: "4 months",
    price: formatPrice(SUBSCRIPTION_PLANS.four_month.priceCents),
    cadence: "every 4 months",
    pitch: "Continuous access across a full semester.",
    features: [
      `${PLANS.pro.activeCourses} classes, synced hourly`,
      "Automatic context inside ChatGPT",
      "Cross-course planning and contextual retrieval",
      "One year of changes and learning memory",
    ],
  },
];

export function Pricing() {
  return (
    <div className="figcols grid md:grid-cols-4">
      {TIERS.map((tier) => (
        <div key={tier.name} className="px-0 py-8 md:px-8 md:first:pl-0 md:last:pr-0">
          <div className="flex items-baseline gap-2.5">
            <h3 className="text-[15px] font-medium text-ink">{tier.name}</h3>
            {tier.emphasis && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent-ink">
                Most students
              </span>
            )}
          </div>

          <div className="mt-4 flex items-baseline gap-2">
            <span className="display text-[40px] leading-none text-ink">{tier.price}</span>
            <span className="text-[13px] text-ink-faint">{tier.cadence}</span>
          </div>

          <p className="mt-3 max-w-[30ch] text-[14px] leading-relaxed text-ink-soft">
            {tier.pitch}
          </p>

          <ul className="mt-6 space-y-2.5">
            {tier.features.map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed">
                <Check size={13} className="mt-1 shrink-0 text-accent" />
                <span className="text-ink-soft">{f}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-faint md:col-span-4">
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
