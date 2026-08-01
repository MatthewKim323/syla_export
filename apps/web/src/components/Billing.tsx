"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { formatPrice, PRO_PRICE_CENTS, type Tier } from "@syla/core";

/**
 * Upgrade, or manage an existing subscription.
 *
 * Both actions are a POST that returns a Stripe URL and a redirect. The price
 * comes from PRO_PRICE_CENTS rather than being written here, so the number on
 * this card and the number Stripe charges cannot drift apart.
 */
export function Billing({ tier, status }: { tier: Tier; status: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(path: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        setError(
          body.error === "billing_not_configured"
            ? "Billing is not switched on yet."
            : (body.error ?? `HTTP ${res.status}`)
        );
        setBusy(false);
        return;
      }
      window.location.href = body.url;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (tier === "pro") {
    return (
      <div className="card flex items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-white">
              Pro
            </span>
            {status === "past_due" && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                Payment failed
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-soft">
            {status === "past_due"
              ? "We could not charge your card. Your classes still work while Stripe retries, but update your card to keep them."
              : "Every class gets state-of-the-art retrieval, with model-written context on each passage."}
          </p>
        </div>
        <button
          onClick={() => go("/api/billing/portal")}
          disabled={busy}
          className="shrink-0 rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink transition hover:bg-sidebar disabled:opacity-60"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : "Manage billing"}
        </button>
        {error && <span className="text-[12.5px] text-red-700">{error}</span>}
      </div>
    );
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-ink">
            <Sparkles size={15} className="text-accent" />
            <span className="text-[15px] font-semibold tracking-[-0.01em]">Syla Pro</span>
            <span className="label-mono">{formatPrice(PRO_PRICE_CENTS)}/month</span>
          </div>
          <ul className="mt-2.5 space-y-1 text-[13.5px] leading-relaxed text-ink-soft">
            <li>Up to 12 classes, synced hourly instead of twice a day</li>
            <li>
              Model-written context on every passage, which is what finds the slide that answers a
              question without repeating its words
            </li>
            <li>Five connected assistants, and a full year of change history</li>
          </ul>
        </div>
        <button
          onClick={() => go("/api/billing/checkout")}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-white transition hover:bg-accent-ink disabled:opacity-60"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? "Opening..." : "Upgrade"}
        </button>
      </div>
      {error && <p className="mt-2 text-[13px] text-red-700">{error}</p>}
    </div>
  );
}
