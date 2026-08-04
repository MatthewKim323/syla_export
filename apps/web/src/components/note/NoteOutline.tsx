"use client";

import { useEffect, useState } from "react";
import type { LectureNote } from "@syla/core";

/**
 * Jump links for the note, tracking where the reader is.
 *
 * Built from the note's own structure rather than from headings scraped out of
 * the DOM, so a section that renders nothing never gets a link pointing at it.
 *
 * Hidden below 1280px rather than moved inline. On a narrow screen the note is
 * short enough to scroll, and a contents block stacked above the first
 * paragraph delays the thing the student came for.
 */
export function NoteOutline({ note }: { note: LectureNote }) {
  const entries: { id: string; label: string }[] = [];

  // The arc is the read, so the outline is the arc. Unnumbered, matching the
  // page: the order is carried by the order.
  note.arc.forEach((step, i) => {
    entries.push({ id: `step-${i + 1}`, label: step.heading });
  });
  if (note.concepts.length) entries.push({ id: "concepts", label: "Other ideas" });
  if (note.formulas.length) entries.push({ id: "formulas", label: "Formulas at a glance" });
  if (note.figures.length) entries.push({ id: "figures", label: "The pictures" });
  if (note.examples.length) entries.push({ id: "examples", label: "Worked through" });
  if (note.traps.length) entries.push({ id: "traps", label: "Where marks go" });
  entries.push({ id: "study", label: "Before the exam" });

  const active = useActiveHeading(entries.map((e) => e.id));

  return (
    <nav className="hidden self-start xl:sticky xl:top-10 xl:block" aria-label="Contents">
      <span className="label-mono mb-3 block">On this page</span>
      {entries.map((e) => {
        const on = e.id === active;
        return (
          <a
            key={e.id}
            href={`#${e.id}`}
            aria-current={on ? "location" : undefined}
            className={`block overflow-hidden border-l-2 py-1.5 pl-3 text-[12.5px] leading-snug transition [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] ${
              on
                ? "border-accent font-medium text-ink"
                : "border-line text-ink-faint hover:border-ink-faint hover:text-ink-soft"
            }`}
          >
            {e.label}
          </a>
        );
      })}
    </nav>
  );
}

/**
 * Which heading the reader is currently under.
 *
 * IntersectionObserver rather than a scroll listener: the browser does the
 * geometry off the main thread, and a scroll handler firing on every frame of a
 * long note is the classic way to make reading feel heavy.
 *
 * The root margin is the trick. `-88px 0px -70% 0px` shrinks the observed band
 * to a strip near the top of the viewport, so a heading counts as active once
 * it reaches roughly where the eye is, rather than the moment it enters from
 * the bottom. Without it every heading below the fold reports as visible at
 * once and the marker sits on the last one.
 */
function useActiveHeading(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  // Joined so the effect re-runs when the note's structure changes but not on
  // every render, which a fresh array identity would cause.
  const key = ids.join("|");

  useEffect(() => {
    const list = key.split("|").filter(Boolean);
    const seen = new Map<string, boolean>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) seen.set(entry.target.id, entry.isIntersecting);
        // First in document order wins, so scrolling up restores the heading
        // above rather than keeping whichever fired most recently.
        const current = list.find((id) => seen.get(id));
        if (current) setActive(current);
      },
      { rootMargin: "-88px 0px -70% 0px", threshold: 0 }
    );

    const nodes = list
      .map((id) => document.getElementById(id))
      .filter((n): n is HTMLElement => Boolean(n));
    nodes.forEach((n) => observer.observe(n));

    return () => observer.disconnect();
  }, [key]);

  return active;
}
