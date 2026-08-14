"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * The gap between Stripe and the webhook.
 *
 * Checkout returns the student to /settings/plan?checkout=complete, but
 * entitlement only moves when the webhook lands, which is usually seconds
 * later. Without this state the page they paid on greets them with the buy
 * form again, which reads as the charge not working.
 *
 * So: poll by refreshing the server component. The page re-renders against the
 * database each time, and the moment the webhook has written the subscription
 * the parent stops rendering this component at all.
 */
export function ActivatingSubscription() {
  const router = useRouter();
  const [slow, setSlow] = useState(false);
  // Stamped in the effect rather than at render, which must stay pure.
  const started = useRef(0);

  useEffect(() => {
    if (!started.current) started.current = Date.now();
    const interval = setInterval(() => {
      // Past two minutes, stop hammering the server: the webhook is not
      // coming on its own and the daily reconciliation job will repair the
      // tier. The message below has already switched to saying so.
      if (Date.now() - started.current > 120_000) {
        clearInterval(interval);
        return;
      }
      if (Date.now() - started.current > 20_000) setSlow(true);
      router.refresh();
    }, 2_500);
    return () => clearInterval(interval);
  }, [router]);

  return (
    <div className="border-y border-line py-4">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
        <Loader2 size={14} className="animate-spin text-accent-ink" />
        Payment received
      </p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
        {slow
          ? "Stripe confirmed the payment but it is taking longer than usual to activate. " +
            "It will finish on its own; if this page still says Free in a few minutes, " +
            "email founder@usesyla.app and it will be fixed the same day."
          : "Activating your subscription. This usually takes a few seconds."}
      </p>
    </div>
  );
}
