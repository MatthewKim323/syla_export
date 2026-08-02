"use client";

import { useState } from "react";

/**
 * The layer switch.
 *
 * Every layer of the note is already in the DOM; this only decides which are
 * visible, by toggling a class on the container. That is why switching is
 * instant: there is no fetch, no re-render of the note, and no regeneration.
 *
 * A setting that costs a round trip is a setting nobody flips, and a setting
 * that costs a generation is one we would have to bill for. See docs/NOTES.md.
 *
 * The choice is persisted in the background because it is a preference, not a
 * transaction. If the write fails the class has already changed, so this
 * session behaves correctly and the next one falls back to the stored default.
 */
export function NoteLayers({
  initialFormal,
  initialCram,
  children,
}: {
  initialFormal: boolean;
  initialCram: boolean;
  children: React.ReactNode;
}) {
  const [formal, setFormal] = useState(initialFormal);
  const [cram, setCram] = useState(initialCram);

  function persist(next: { formal?: boolean; depth?: "full" | "cram" }) {
    void fetch("/api/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => {
      // Preferences are not worth interrupting reading over.
    });
  }

  return (
    <>
      <div className="mb-7 flex flex-wrap items-center gap-2.5 border-b border-line-soft pb-4">
        <div className="inline-flex gap-0.5 rounded-full bg-surface-2 p-[3px]">
          <Segment
            on={!formal}
            label="Just explain it"
            onClick={() => {
              setFormal(false);
              persist({ formal: false });
            }}
          />
          <Segment
            on={formal}
            label="Add the formal version"
            onClick={() => {
              setFormal(true);
              persist({ formal: true });
            }}
          />
        </div>

        <button
          onClick={() => {
            const next = !cram;
            setCram(next);
            persist({ depth: next ? "cram" : "full" });
          }}
          aria-pressed={cram}
          className={`rounded-full border px-3.5 py-[7px] text-[12.5px] font-medium transition ${
            cram
              ? "border-accent bg-accent-soft text-accent-ink"
              : "border-line bg-card text-ink-soft hover:text-ink"
          }`}
          title="Hide everything that is not on the must-know list"
        >
          Exam mode
        </button>

        <span className="text-[11.5px] text-ink-faint">
          Switching re-renders. Nothing is regenerated.
        </span>
      </div>

      <div className={`note-layers ${formal ? "show-formal" : ""} ${cram ? "cram" : ""}`}>
        {children}
      </div>
    </>
  );
}

function Segment({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full px-3.5 py-[6px] text-[12.5px] font-medium transition ${
        on ? "bg-card text-ink shadow-[0_1px_2px_rgba(13,30,62,0.08)]" : "text-ink-soft hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
}
