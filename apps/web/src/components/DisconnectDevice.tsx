"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * Revoke a browser from the Syla site.
 *
 * The extension can sign itself out, but that needs the browser in front of
 * you. This is the path for a laptop you no longer have, which is the case the
 * control actually exists for.
 */
export function DisconnectDevice({ deviceId, label }: { deviceId: string; label: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function disconnect() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/devices/${deviceId}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? `HTTP ${res.status}`);
      setBusy(false);
      return;
    }
    router.refresh();
  }

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        className="shrink-0 text-[13px] font-medium text-ink-faint transition hover:text-red-700"
      >
        Disconnect
      </button>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      {error && <span className="text-[12.5px] text-red-700">{error}</span>}
      <button
        onClick={disconnect}
        disabled={busy}
        title={`Disconnect ${label}`}
        className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-red-700 disabled:opacity-60"
      >
        {busy && <Loader2 size={12} className="animate-spin" />}
        {busy ? "Disconnecting..." : "Confirm"}
      </button>
      <button
        onClick={() => setConfirming(false)}
        disabled={busy}
        className="text-[12.5px] font-medium text-ink-soft transition hover:text-ink"
      >
        Cancel
      </button>
    </div>
  );
}
