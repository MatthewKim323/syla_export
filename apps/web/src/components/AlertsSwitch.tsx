"use client";

import { useState } from "react";

/**
 * Whether Syla may email when a class stops syncing.
 *
 * Optimistic, and it reverts on failure. A preference control that silently
 * fails is worse than one that errors: the student believes they have turned
 * something off, and the next message proves them wrong in the one place they
 * cannot argue with it.
 */
export function AlertsSwitch({ initialEnabled }: { initialEnabled: boolean }) {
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
      const response = await fetch("/api/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertsEnabled: next }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch {
      setEnabled(!next);
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Email me when a class stops syncing"
        onClick={toggle}
        disabled={saving}
        className={`relative h-6 w-10 shrink-0 rounded-full transition disabled:opacity-60 ${
          enabled ? "bg-accent" : "bg-[var(--color-line)]"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-card shadow-sm transition-all ${
            enabled ? "left-[1.125rem]" : "left-0.5"
          }`}
        />
      </button>
      {error && <span className="text-[12px] text-bad">Could not save</span>}
    </div>
  );
}
