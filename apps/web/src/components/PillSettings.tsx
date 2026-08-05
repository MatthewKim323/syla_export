"use client";

import { useState } from "react";
import { COURSE_COLORS } from "@syla/core";

/**
 * How the Syla pill looks inside ChatGPT.
 *
 * These used to be configurable only from the extension popup, which meant the
 * one place a student went to manage integrations was not the place they could
 * manage this one. The values were already stored server-side on `users`; the
 * extension just happened to be the only thing that could edit them.
 *
 * Whether the pill *runs* is not here on purpose. That depends on a Chrome host
 * permission which only the extension can see or request, so it is reported
 * rather than set, and shown as a fact next to a nudge.
 */

const POSITIONS = [
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
  { value: "top-right", label: "Top right" },
] as const;

const COLLAPSED = [
  { value: "course", label: "Current class" },
  { value: "deadline", label: "Next deadline" },
  { value: "mark", label: "Just the mark" },
] as const;

export function PillSettings({
  initial,
  disabled,
}: {
  initial: { accent?: string; position?: string; collapsed?: string };
  disabled: boolean;
}) {
  const [accent, setAccent] = useState(initial.accent ?? "");
  const [position, setPosition] = useState(initial.position ?? "bottom-right");
  const [collapsed, setCollapsed] = useState(initial.collapsed ?? "course");

  function save(panel: Record<string, string>) {
    void fetch("/api/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ panel }),
    }).catch(() => {
      // Appearance is not worth interrupting anything over. The extension
      // re-reads on its next poll either way.
    });
  }

  return (
    <div
      className={`mt-4 grid gap-4 border-t border-line-soft pt-4 ${disabled ? "opacity-45" : ""}`}
      aria-disabled={disabled}
    >
      <Row label="Corner">
        <div className="flex flex-wrap gap-1.5">
          {POSITIONS.map((p) => (
            <Choice
              key={p.value}
              on={position === p.value}
              disabled={disabled}
              onClick={() => {
                setPosition(p.value);
                save({ position: p.value });
              }}
            >
              {p.label}
            </Choice>
          ))}
        </div>
      </Row>

      <Row label="Collapsed, it shows">
        <div className="flex flex-wrap gap-1.5">
          {COLLAPSED.map((c) => (
            <Choice
              key={c.value}
              on={collapsed === c.value}
              disabled={disabled}
              onClick={() => {
                setCollapsed(c.value);
                save({ collapsed: c.value });
              }}
            >
              {c.label}
            </Choice>
          ))}
        </div>
      </Row>

      <Row label="Accent">
        <div className="flex flex-wrap items-center gap-1.5">
          {COURSE_COLORS.map((c) => (
            <button
              key={c.name}
              type="button"
              disabled={disabled}
              onClick={() => {
                setAccent(c.dot);
                save({ accent: c.dot });
              }}
              aria-label={c.name}
              aria-pressed={accent === c.dot}
              className={`h-6 w-6 rounded-full transition ${
                accent === c.dot ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""
              }`}
              style={{ background: c.dot }}
            />
          ))}
          {/* ChatGPT's own palette, which is what it uses when nothing is set.
              On someone else's page a brand colour reads as an advert. */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setAccent("");
              save({ accent: "#10a37f" });
            }}
            aria-pressed={!accent}
            className={`rounded-full border border-line px-2.5 py-1 text-[12px] font-medium text-ink-soft transition hover:text-ink ${
              !accent ? "bg-surface-2 text-ink" : ""
            }`}
          >
            Match ChatGPT
          </button>
        </div>
      </Row>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center sm:gap-4">
      <span className="text-[13px] text-ink-soft">{label}</span>
      {children}
    </div>
  );
}

function Choice({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition ${
        on
          ? "border-accent bg-accent-soft text-accent-ink"
          : "border-line bg-card text-ink-soft hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
