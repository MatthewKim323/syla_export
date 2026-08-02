import type { LectureNote } from "@syla/core";

/**
 * Jump links for the note.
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

  if (note.concepts.length) entries.push({ id: "concepts", label: "The ideas" });
  if (note.formulas.length) entries.push({ id: "formulas", label: "The maths" });
  if (note.figures.length) entries.push({ id: "figures", label: "The pictures" });
  for (const s of note.sections) {
    entries.push({ id: `s-${s.heading.replace(/\W+/g, "-").toLowerCase()}`, label: s.heading });
  }
  if (note.examples.length) entries.push({ id: "examples", label: "What happened when he ran it" });
  if (note.traps.length) entries.push({ id: "traps", label: "Where marks go" });
  entries.push({ id: "study", label: "Before the exam" });

  return (
    <nav className="hidden self-start xl:sticky xl:top-10 xl:block" aria-label="Contents">
      <span className="label-mono mb-3 block">On this page</span>
      {entries.map((e) => (
        <a
          key={e.id}
          href={`#${e.id}`}
          className="block border-l-2 border-line py-1.5 pl-3 text-[12.5px] leading-snug text-ink-soft transition hover:border-accent hover:text-accent-ink"
        >
          {e.label}
        </a>
      ))}
    </nav>
  );
}
