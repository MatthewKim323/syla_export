"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ConnectionSwitch({
  source,
  initialEnabled,
  name,
}: {
  source: "canvas";
  initialEnabled: boolean;
  name: string;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function toggle() {
    if (saving) return;

    const next = !enabled;
    setEnabled(next);
    setSaving(true);
    setError(false);

    try {
      const response = await fetch("/api/connections", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, enabled: next }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const saved = (await response.json()) as { enabled: boolean };
      setEnabled(saved.enabled);
      router.refresh();
    } catch {
      setEnabled(!next);
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-[12px] text-bad">Could not save</span>}
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`${enabled ? "Pause" : "Resume"} ${name} updates`}
        aria-busy={saving}
        title={`${enabled ? "Pause" : "Resume"} ${name} updates`}
        disabled={saving}
        onClick={toggle}
        className={`relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait ${
          enabled ? "bg-accent" : "bg-line"
        } ${saving ? "opacity-65" : ""}`}
      >
        <span
          className={`pointer-events-none absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
            enabled ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </button>
    </span>
  );
}
