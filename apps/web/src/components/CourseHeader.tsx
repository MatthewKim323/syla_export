import Link from "next/link";
import { ArrowLeft, ExternalLink, MessageSquare } from "lucide-react";
import { BRAIN_STATUS, courseColor, meaning } from "@syla/core";
import type { CourseHeader as Header } from "@/lib/course";
import { timeAgo } from "@/lib/queries";
import { StatusChip } from "@/components/ui";

/**
 * Identity and tabs for a class.
 *
 * Rendered by each tab rather than by a layout. A layout at `courses/[id]`
 * would also wrap the note reader, which is a document surface and must not
 * grow a tab bar, and splitting the routes with a group to avoid that makes two
 * definitions of the same URL segment. One shared component is the boring
 * option and it cannot produce an ambiguous route.
 */

const TABS = [
  { segment: "", label: "Overview" },
  { segment: "work", label: "Work" },
  { segment: "changes", label: "Changes" },
  { segment: "materials", label: "Sources" },
] as const;

type CourseSection = (typeof TABS)[number]["segment"] | "lectures";

export function CourseHeader({
  course,
  active,
}: {
  course: Header;
  /** The tab segment currently open. Empty string is Overview. */
  active: CourseSection;
}) {
  const state = meaning(BRAIN_STATUS, course.brainStatus);
  const dot = courseColor(course.id).dot;

  return (
    <header className="mb-8">
      <Link
        href="/courses"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
      >
        <ArrowLeft size={14} /> Courses
      </Link>

      <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: dot }}
              aria-hidden
            />
            <h1 className="truncate text-[32px] font-medium leading-tight tracking-[-0.02em] text-ink">
              {course.code ?? course.name}
            </h1>
            <StatusChip table={BRAIN_STATUS} value={course.brainStatus} />
          </div>
          <p className="mt-1.5 text-[14.5px] text-ink-soft">
            {[
              course.name,
              course.professor,
              course.term,
              `synced ${timeAgo(course.lastSyncedAt)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 sm:pt-1.5">
          <a
            href="https://chatgpt.com/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[12.5px] font-medium text-on-accent transition hover:bg-accent-ink"
          >
            <MessageSquare size={13} /> Open in ChatGPT
          </a>
          {course.canvasUrl && (
            <a
              href={course.canvasUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[13px] text-accent-ink transition hover:text-accent"
            >
              Canvas <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>

      {/* The reason a Brain is not ready sits under the title, where it is read,
          rather than inside a chip tooltip that a touch screen cannot open. */}
      {state.detail && (
        <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">{state.detail}</p>
      )}

      <nav
        className="mt-6 flex gap-1 overflow-x-auto border-b border-line"
        aria-label="Class sections"
      >
        {TABS.map((tab) => {
          const href = tab.segment ? `/courses/${course.id}/${tab.segment}` : `/courses/${course.id}`;
          const on = tab.segment === active;
          return (
            <Link
              key={tab.label}
              href={href}
              aria-current={on ? "page" : undefined}
              className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-[13.5px] font-medium transition ${
                on
                  ? "border-accent text-ink"
                  : "border-transparent text-ink-soft hover:border-line hover:text-ink"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
