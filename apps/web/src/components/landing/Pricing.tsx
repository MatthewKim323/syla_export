import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import type { SignupCta } from "@/lib/signups";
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
 * **Every number here is read from `packages/core/src/plans.ts`.** `BILLING.md`
 * requires it: the checkout session, the upgrade card, and any pricing page
 * all read from the same constants, so the number a student sees and the number
 * Stripe charges cannot drift apart. Typing a price directly into this file
 * would work today and become a lie the first time the catalog moves.
 *
 * ── Shape ───────────────────────────────────────────────────────────────────
 *
 * One card per plan, and each card is self-contained: name, what it is for,
 * the price, the button, then the feature list. A student never has to carry
 * their eye across columns to find out what the thing they are looking at
 * costs or how to get it.
 *
 * Pro's list is progressive — "Everything in Free, and:" — rather than a
 * restatement. Repeating the shared rows in both columns is what forced the
 * old layout to reword the same capability three ways, and a reworded
 * duplicate reads as a feature ladder that does not exist.
 *
 * The palette stays Syla's paper, not the dark ground this layout is usually
 * seen on. The structure is what carries the familiarity; the brand rules in
 * AGENTS.md carry the colour.
 *
 * ── Pro is one plan, not three ──────────────────────────────────────────────
 *
 * The cadences differ only in how often Stripe charges, so they live inside
 * the Pro card as price lines, stated in the one unit that makes them
 * comparable: per month. Monthly leads because the figure shown must never be
 * less than what is charged; the longer cadences follow with their equivalent
 * and their saving.
 *
 * ── No selector ─────────────────────────────────────────────────────────────
 *
 * A cadence toggle would make this a client component. The page is
 * deliberately server-rendered except for `Motion`, and the real cadence
 * choice happens at checkout, where it is enforced. Here it only has to be
 * legible.
 */

const FREE = PLANS.free;
const PRO = PLANS.pro;
const MONTHLY = SUBSCRIPTION_PLANS.monthly;
const LONGER = [SUBSCRIPTION_PLANS.three_month, SUBSCRIPTION_PLANS.four_month];

const FREE_FEATURES = [
  // FREE.activeCourses is 1, and this read "1 classes" until the count and
  // its noun were made to agree.
  plural(FREE.activeCourses, "class", "classes") + ", synced twice a day",
  "Automatic context inside ChatGPT",
  "Source-grounded answers with citations",
  plural(FREE.changeHistoryDays, "day") + " of meaningful course changes",
  plural(FREE.llmIntegrations, "assistant connection", "assistant connections"),
];

/** Only what Free does not already have. The header says the rest. */
const PRO_FEATURES = [
  plural(PRO.activeCourses, "class", "classes") + ", synced hourly",
  "Cross-course planning across your whole term",
  "Contextual retrieval, the better index",
  "A year of changes and learning memory",
  plural(PRO.llmIntegrations, "assistant connection", "assistant connections"),
  "Tokens for your own agents and scripts",
];

function Features({ items }: { items: string[] }) {
  return (
    <ul className="space-y-2.5">
      {items.map((f) => (
        <li key={f} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed">
          <Check size={13} className="mt-1 shrink-0 text-accent" />
          <span className="text-ink-soft">{f}</span>
        </li>
      ))}
    </ul>
  );
}

function PlanButton({
  href,
  label,
  emphasis,
}: {
  href: string;
  label: string;
  emphasis: boolean;
}) {
  return (
    <Link
      href={href}
      className={`mt-7 inline-flex h-11 w-full items-center justify-center rounded-full text-[14px] font-medium transition ${
        emphasis
          ? "bg-accent text-on-accent hover:bg-accent-ink"
          : "border border-line bg-card text-ink hover:bg-surface-2"
      }`}
    >
      {label}
    </Link>
  );
}

export function Pricing({ cta }: { cta: SignupCta }) {
  // While the door is open the button names the plan it starts; while it is
  // closed both cards make the same honest offer, which is the waitlist.
  const open = cta.href === "/login";

  return (
    <div>
      {/* Capped narrower than the shell: two cards stretched across 76rem read
          as panels, not plans. ~56rem puts each card at the width the feature
          rows were measured for. */}
      <div className="mx-auto grid max-w-[56rem] gap-4 md:grid-cols-2">
        {/* ── Free ─────────────────────────────────────────────────────────── */}
        <div className="card flex flex-col p-7 sm:p-8">
          <h3 className="text-[22px] font-medium tracking-[-0.02em] text-ink">Free</h3>
          <p className="mt-1 text-[14px] leading-relaxed text-ink-soft">
            Prove it on one real class.
          </p>

          <div className="mt-6 flex items-baseline gap-2">
            <span className="display text-[44px] leading-none text-ink">$0</span>
            <span className="text-[13px] text-ink-faint">forever</span>
          </div>
          {/* Reserves the same two lines Pro's cadence note occupies, so the
              two buttons sit on one line across the row. */}
          <p className="mt-2 min-h-[2.5rem] text-[12.5px] leading-relaxed text-ink-quiet">
            No card. No trial clock.
          </p>

          <PlanButton
            href={cta.href}
            label={open ? "Start free" : cta.label}
            emphasis={false}
          />

          <div className="mt-7 border-t border-line-soft pt-6">
            <Features items={FREE_FEATURES} />
          </div>
        </div>

        {/* ── Pro ──────────────────────────────────────────────────────────── */}
        <div className="card flex flex-col p-7 sm:p-8">
          <div className="flex items-center gap-2.5">
            <h3 className="text-[22px] font-medium tracking-[-0.02em] text-ink">Pro</h3>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent-ink">
              Every class you take
            </span>
          </div>
          <p className="mt-1 text-[14px] leading-relaxed text-ink-soft">
            Your whole term, one context layer.
          </p>

          <div className="mt-6 flex items-baseline gap-2">
            <span className="display text-[44px] leading-none text-ink">
              {formatPrice(MONTHLY.priceCents)}
            </span>
            <span className="text-[13px] text-ink-faint">a month</span>
          </div>
          {/* The longer cadences, in the same per-month unit. Three raw prices
              in three units make the best-value plan look like the most
              expensive one. */}
          <p className="mt-2 min-h-[2.5rem] text-[12.5px] leading-relaxed text-ink-quiet">
            {LONGER.map((plan, i) => {
              const perMonth = monthlyEquivalentCents(plan);
              const saving = savingVsMonthlyPercent(plan);
              return (
                // The separator lives outside the nowrap span: that gap is the
                // one legal wrap point, so a narrow card breaks between
                // cadences rather than mid-phrase or past its own edge.
                <span key={plan.id}>
                  {i > 0 && " · "}
                  <span className="whitespace-nowrap">
                    {formatPrice(plan.priceCents)}/{plan.label.toLowerCase()}
                    {saving > 0 && ` (${formatPrice(perMonth)} a month, ${saving}% less)`}
                  </span>
                </span>
              );
            })}
          </p>

          <PlanButton
            href={cta.href}
            label={open ? "Get Pro" : cta.label}
            emphasis
          />

          <div className="mt-7 border-t border-line-soft pt-6">
            <p className="mb-4 flex items-center gap-2 text-[13px] font-medium text-ink">
              <Sparkles size={13} className="text-accent" />
              Everything in Free, and:
            </p>
            <Features items={PRO_FEATURES} />
          </div>

          <p className="mt-auto pt-6 text-[12px] leading-relaxed text-ink-quiet">
            Renews automatically at the cadence you pick. Cancel anytime through Stripe.{" "}
            <Link href="/refunds" className="text-accent-ink transition hover:text-accent">
              Refund policy
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
