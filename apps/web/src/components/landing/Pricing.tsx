import Link from "next/link";
import { Check } from "lucide-react";
import { PLANS, PLUS_PRICE_CENTS, PRO_PRICE_CENTS } from "@syla/core";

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
 * Stripe charges cannot drift apart. Typing "$8" into this file would work
 * today and be a lie the first time the price moves.
 *
 * Billing is not switched on yet: `STRIPE_SECRET_KEY` and friends are absent in
 * production, `billingConfigured()` is false, and the API returns 503. Hence
 * the line under the table. Advertising a price that cannot be paid is fine
 * only if the page says so.
 */

const money = (cents: number) => `$${(cents / 100).toFixed(0)}`;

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
      `${PLANS.free.llmIntegrations} connected assistant`,
      "Source-grounded answers with citations",
      `${PLANS.free.notesPerMonth} lecture notes a month, last ${PLANS.free.noteHistory} kept`,
    ],
  },
  {
    name: "Pro",
    price: money(PRO_PRICE_CENTS),
    cadence: "per month",
    pitch: "Your whole semester, organised inside the AI you already use.",
    emphasis: true,
    features: [
      `${PLANS.pro.activeCourses} classes, synced hourly`,
      `${PLANS.pro.llmIntegrations} connected assistants`,
      "Cross-course planning across your whole term",
      "Contextual retrieval, the better index",
      "Unlimited note history, and learning memory",
    ],
  },
  {
    name: "Plus",
    price: money(PLUS_PRICE_CENTS),
    cadence: "per month",
    pitch: "Never take lecture notes again.",
    features: [
      "Everything in Pro",
      "Lecture recordings fused with the slides",
      "Timestamped, so you can jump to what was said",
      "Priority processing",
    ],
  },
];

export function Pricing() {
  return (
    <div className="figcols grid md:grid-cols-3">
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

      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-faint md:col-span-3">
        Everything is free while Syla is in early access, and nobody is charged without
        being asked first.{" "}
        <Link href="/waitlist" className="text-accent-ink transition hover:text-accent">
          Request access
        </Link>
        .
      </p>
    </div>
  );
}
