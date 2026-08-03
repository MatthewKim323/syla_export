"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { assignCourseColors } from "@syla/core";
import type { RailCourse, RailTerm } from "@/lib/queries";

/**
 * The sidebar's real content: this term, each class, each lecture with notes.
 *
 * The rail used to hold three navigation tabs, which is a settings menu wearing
 * a sidebar. The test this is built to: a student opens Syla and can see every
 * class they are taking and every lecture there are notes for, without clicking
 * anything. Having to navigate to find your own semester means the information
 * architecture is wrong.
 *
 * See docs/DASHBOARD.md §3.
 */

/** Lectures shown before the list truncates. Six is about a screen. */
const VISIBLE_LECTURES = 6;

const OPEN_KEY = "syla.rail.open";

function lectureLabel(note: { title: string; lectureNumber: number | null }): string {
  return note.lectureNumber ? `Lecture ${note.lectureNumber} — ${note.title}` : note.title;
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Why a course has no notes, in the student's terms.
 *
 * An empty disclosure that says nothing reads as broken. These are the three
 * real cases, and they call for different reactions: wait, open one, or sync.
 */
function emptyReason(course: RailCourse): string {
  if (course.slideDecks === 0) return "No lecture slides synced yet.";
  const decks = `${course.slideDecks} slide ${course.slideDecks === 1 ? "deck" : "decks"}`;
  return `${decks} ready. Notes are written the first time you open a lecture.`;
}

export function CourseTree({ terms }: { terms: RailTerm[] }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showPrevious, setShowPrevious] = useState(false);

  const activeCourseId = pathname.match(/^\/courses\/([^/]+)/)?.[1] ?? null;

  // Read after mount rather than during render. Reading localStorage while
  // rendering makes the server and client disagree on the first paint, and
  // React resolves that by throwing away the markup.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(OPEN_KEY);
      if (saved) setOpen(JSON.parse(saved) as Record<string, boolean>);
    } catch {
      // A corrupt or unavailable store is not worth failing navigation over.
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(open));
    } catch {
      // Private browsing and full quotas both land here. Losing the preference
      // is survivable; losing the sidebar is not.
    }
  }, [open]);

  const searching = query.trim().length > 0;
  const needle = query.trim().toLowerCase();

  /**
   * Colours are assigned across every course at once, in render order, so the
   * de-collision is stable and a course does not change hue when a term is
   * collapsed underneath it.
   */
  const colors = useMemo(
    () => assignCourseColors(terms.flatMap((t) => t.courses.map((c) => c.id))),
    [terms]
  );

  const visibleTerms = useMemo(() => {
    if (!searching) return terms;
    return terms
      .map((term) => ({
        ...term,
        courses: term.courses
          .map((c) => ({
            ...c,
            // A course matches on its own name, or keeps only the lectures
            // that match. Matching the course keeps all of its lectures, which
            // is what someone typing a course code expects.
            notes: `${c.code ?? ""} ${c.name}`.toLowerCase().includes(needle)
              ? c.notes
              : c.notes.filter((n) => lectureLabel(n).toLowerCase().includes(needle)),
          }))
          .filter(
            (c) =>
              `${c.code ?? ""} ${c.name}`.toLowerCase().includes(needle) || c.notes.length > 0
          ),
      }))
      .filter((t) => t.courses.length > 0);
  }, [terms, searching, needle]);

  function isOpen(course: RailCourse): boolean {
    // While searching, matches open themselves without touching the saved
    // state, so clearing the box restores exactly what the student had.
    if (searching) return true;
    if (course.id in open) return open[course.id];
    return course.id === activeCourseId;
  }

  const current = visibleTerms.filter((t) => t.isCurrent);
  const previous = visibleTerms.filter((t) => !t.isCurrent);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-3">
      <label className="relative block">
        <Search
          size={13}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search classes and lectures"
          aria-label="Search classes and lectures"
          className="w-full rounded-[11px] border border-line bg-card py-1.5 pl-8 pr-10 text-[12.5px] text-ink outline-none placeholder:text-ink-faint focus:border-accent"
        />
        {/* The palette searches files and assignments too, which this box does
            not. An undiscoverable shortcut is not a feature, and the place to
            advertise it is the box a student reaches for instead. */}
        {!query && (
          <kbd className="label-mono pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-line px-1 py-0.5 text-ink-faint">
            ⌘K
          </kbd>
        )}
      </label>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visibleTerms.length === 0 && (
          <p className="px-1 py-2 text-[12.5px] leading-relaxed text-ink-faint">
            {searching ? "Nothing matches that." : "No classes connected yet."}
          </p>
        )}

        {current.map((term) => (
          <TermGroup key={term.name} term={term} colors={colors} isOpen={isOpen} {...{ setOpen, expanded, setExpanded, pathname }} />
        ))}

        {previous.length > 0 && (
          <div className="mt-3">
            <button
              onClick={() => setShowPrevious((v) => !v)}
              className="flex w-full items-center gap-2 rounded-[10px] px-1.5 py-1.5 text-[12.5px] font-medium text-ink-faint transition hover:text-ink-soft"
              aria-expanded={showPrevious}
            >
              <ChevronRight
                size={11}
                className={`shrink-0 transition-transform ${showPrevious ? "rotate-90" : ""}`}
              />
              Previous terms
            </button>
            {showPrevious &&
              previous.map((term) => (
                <TermGroup key={term.name} term={term} colors={colors} isOpen={isOpen} {...{ setOpen, expanded, setExpanded, pathname }} />
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TermGroup({
  term,
  colors,
  isOpen,
  setOpen,
  expanded,
  setExpanded,
  pathname,
}: {
  term: RailTerm;
  colors: Map<string, { dot: string }>;
  isOpen: (c: RailCourse) => boolean;
  setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  expanded: Set<string>;
  setExpanded: React.Dispatch<React.SetStateAction<Set<string>>>;
  pathname: string;
}) {
  return (
    <section className="mb-1">
      <div className="label-mono px-1.5 pb-1 pt-2">{term.name}</div>
      <div className="rule-fade mx-1.5 mb-1.5" />

      {term.courses.map((course) => {
        const opened = isOpen(course);
        const showAll = expanded.has(course.id);
        const notes = showAll ? course.notes : course.notes.slice(0, VISIBLE_LECTURES);
        const hidden = course.notes.length - notes.length;
        const dot = colors.get(course.id)?.dot ?? "#93c0fb";

        return (
          <div key={course.id}>
            <button
              onClick={() => setOpen((prev) => ({ ...prev, [course.id]: !opened }))}
              aria-expanded={opened}
              className="flex w-full items-center gap-2 rounded-[11px] px-2 py-[7px] text-left text-[13px] font-medium text-ink transition hover:bg-[color:rgba(13,30,62,0.035)]"
            >
              <ChevronRight
                size={11}
                className={`shrink-0 text-ink-faint transition-transform ${opened ? "rotate-90" : ""}`}
              />
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: dot }}
                aria-hidden
              />
              <span className="truncate">{course.code ?? course.name}</span>
              {course.notesReady > 0 && (
                <span className="ml-auto shrink-0 text-[11.5px] font-normal tabular-nums text-ink-faint">
                  {course.notesReady}
                </span>
              )}
            </button>

            {opened && (
              <div className="syla-unfurl mb-1 ml-[13px] border-l border-line-soft pl-1">
                {course.notes.length === 0 && (
                  <p className="px-2.5 py-1.5 text-[11.5px] leading-relaxed text-ink-faint">
                    {emptyReason(course)}
                  </p>
                )}

                {notes.map((note) => {
                  const href = `/courses/${course.id}/lectures/${note.id}`;
                  const active = pathname === href;
                  const writing = note.status === "queued" || note.status === "writing";

                  // A note still being written is not a destination. Rendering
                  // it as a link that lands on an empty page is worse than
                  // rendering it as visibly in progress.
                  if (writing) {
                    return (
                      <div
                        key={note.id}
                        className="flex items-baseline gap-2 px-2.5 py-[5px] text-[12px]"
                      >
                        <span className="syla-glow-text truncate">{lectureLabel(note)}</span>
                        <span className="ml-auto shrink-0 text-[10.5px] text-ink-faint">
                          writing
                        </span>
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={note.id}
                      href={href}
                      prefetch
                      style={active ? { borderLeftColor: dot } : undefined}
                      className={`-ml-1 flex items-baseline gap-2 border-l-2 px-2.5 py-[5px] text-[12px] transition ${
                        active
                          ? "border-l-current bg-surface-2 font-medium text-ink"
                          : "border-l-transparent text-ink-soft hover:bg-[color:rgba(13,30,62,0.03)] hover:text-ink"
                      }`}
                    >
                      <span className="truncate">{lectureLabel(note)}</span>
                      <span className="ml-auto shrink-0 text-[10.5px] text-ink-faint">
                        {note.status === "degraded" ? "partial" : shortDate(note.lectureDate)}
                      </span>
                    </Link>
                  );
                })}

                {hidden > 0 && (
                  // Expands in place. Navigating away to see the rest of a list
                  // the student is already looking at is a wasted page load.
                  <button
                    onClick={() =>
                      setExpanded((prev) => new Set(prev).add(course.id))
                    }
                    className="px-2.5 py-1 text-[11.5px] text-ink-faint transition hover:text-ink-soft"
                  >
                    + {hidden} more
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
