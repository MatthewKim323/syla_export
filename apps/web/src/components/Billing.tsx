"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import {
  SUBSCRIPTION_PLANS,
  formatPrice,
  subscriptionPlanForInterval,
  type BillingPlan,
  type Tier,
} from "@syla/core";

interface SubscriptionView {
  status: string;
  priceId: string;
  intervalMonths: 1 | 3 | 4;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

const PLAN_ORDER: BillingPlan[] = ["monthly", "three_month", "four_month"];

function cadence(months: number): string {
  return months === 1 ? "month" : `${months} months`;
}

export function Billing({
  subscription,
  tier,
}: {
  subscription: SubscriptionView | null;
  /**
   * What the account is entitled to, which is not the same question as what
   * Stripe is charging for. An account can hold Pro with no subscription at
   * all: comped, granted by an operator, or the demo account app reviewers
   * sign in to. Branching on `subscription` alone showed all of them a
   * checkout form for a plan they already have.
   */
  tier: Tier;
}) {
  const [selected, setSelected] = useState<BillingPlan>("three_month");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(path: string, body?: object) {
    setBusy(path);
    setError(null);
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        const messages: Record<string, string> = {
          billing_not_configured: "Billing is not switched on yet.",
          already_subscribed: "You already have a subscription to manage.",
          no_subscription: "There is no Stripe subscription to manage yet.",
          invalid_plan: "Choose one of the available plans.",
        };
        setError(messages[result.error] ?? "Could not open Stripe.");
        setBusy(null);
        return;
      }
      window.location.href = result.url;
    } catch {
      setError("Could not reach Stripe.");
      setBusy(null);
    }
  }

  /*
   * Pro, with nothing for Stripe to manage.
   *
   * There is no portal to open and no plan to choose, so this states what the
   * account has and stops. Saying where the access came from matters more than
   * it looks: somebody who never paid and sees a billing page with no charge on
   * it should be told that is correct, not left to wonder what they are being
   * charged.
   */
  if (!subscription && tier !== "free") {
    return (
      <div className="border-y border-line py-4">
        <p className="text-[14px] font-semibold text-ink">Syla Pro</p>
        <p className="mt-0.5 text-[13px] text-ink-soft">
          Granted directly, so there is no billing to manage and nothing to cancel.
        </p>
      </div>
    );
  }

  if (subscription && subscription.status !== "canceled") {
    const plan = subscriptionPlanForInterval(subscription.intervalMonths);
    const date = subscription.currentPeriodEnd
      ? new Date(subscription.currentPeriodEnd).toLocaleDateString(undefined, {
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : null;
    const statusLabel =
      subscription.status === "past_due"
        ? "Payment needs attention"
        : subscription.status === "incomplete"
          ? "Payment incomplete"
          : "Syla Pro";

    return (
      <div className="border-y border-line py-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[14px] font-semibold text-ink">{statusLabel}</p>
            {plan && (
              <p className="mt-0.5 text-[13px] text-ink-soft">
                {formatPrice(plan.priceCents)} every {cadence(plan.intervalMonths)}
              </p>
            )}
            {date && (
              <p className="mt-1 text-[12.5px] text-ink-faint">
                {subscription.cancelAtPeriodEnd ? `Access ends ${date}` : `Renews ${date}`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => open("/api/billing/portal")}
            disabled={busy !== null}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-3.5 text-[13px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            Manage billing
          </button>
        </div>
        {error && <p className="mt-2 text-[12px] text-bad">{error}</p>}
      </div>
    );
  }

  const choice = SUBSCRIPTION_PLANS[selected];
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Billing plan">
        {PLAN_ORDER.map((id) => {
          const plan = SUBSCRIPTION_PLANS[id];
          const active = selected === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setSelected(id)}
              className={`relative min-h-[92px] rounded-md border p-3 text-left transition ${
                active
                  ? "border-accent bg-accent-soft"
                  : "border-line bg-card hover:bg-surface-2"
              }`}
            >
              <span className="block text-[12.5px] font-medium text-ink-soft">{plan.label}</span>
              <span className="mt-2 block text-[22px] font-semibold text-ink">
                {formatPrice(plan.priceCents)}
              </span>
              {active && (
                <Check size={14} className="absolute right-3 top-3 text-accent-ink" />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => open("/api/billing/checkout", { plan: selected })}
          disabled={busy !== null}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-accent px-4 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink disabled:opacity-60"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          Subscribe for {formatPrice(choice.priceCents)}
        </button>
        <span className="text-[12px] text-ink-faint">
          Renews every {cadence(choice.intervalMonths)}. Cancel anytime.
        </span>
      </div>
      {error && <p className="mt-2 text-[12px] text-bad">{error}</p>}
      <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
        By subscribing, you agree to the <Link href="/terms" className="underline hover:text-ink">Terms</Link> and{" "}
        <Link href="/refunds" className="underline hover:text-ink">Refund Policy</Link>.
      </p>
    </div>
  );
}
