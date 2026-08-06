import Link from "next/link";
import { AlertTriangle, FileText } from "lucide-react";
import {
  assignCourseColors,
  COURSE_COLORS,
  type Collision,
  type DayGroup,
  type WeightedItem,
} from "@syla/core";
import { CardList, CourseDot, DateChip, EmptyLine, Section } from "@/components/ui";

/**
 * What is due, grouped by the day it is due.
 *
 * This band replaced three stat cards at the top of the semester page.
 * "Chunks indexed: 4,027" is an engineering number and it was sitting where a
 * deadline should be.
 *
 * A list rather than a timeline, deliberately (docs/OVERHAUL.md §0.1): the one
 * thing a timeline does better is make a pile-up visible as a shape, and the
 * density line does that in words for a third of the work.
 *
 * No containers, per docs/SURFACE.md §3.1. A day is a date tile and the work
 * beside it; the reading is done by alignment rather than by boxes.
 */

function relativeDay(iso: string, now: Date): string | null {
  const d = new Date(iso);
  const days = Math.round(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) /
      86_400_000
  );
  // Only the two that carry urgency. "In 9 days" is arithmetic the date already
  // did, and printing it on every row makes the two that matter blend in.
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", timeZone: "UTC" });
}

function timeLabel(iso: string): string | null {
  const d = new Date(iso);
  // Canvas defaults untimed work to 23:59, which is not a time a professor
  // chose and not worth the ink.
  if (d.getUTCHours() === 23 && d.getUTCMinutes() === 59) return null;
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

function WorkRow({ item, color }: { item: WeightedItem; color: string }) {
  const time = timeLabel(item.dueAt);
  const body = (
    <>
      <FileText size={15} className="shrink-0 text-ink-faint" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] text-ink">{item.title}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-faint">
          <CourseDot color={color} />
          {item.courseCode ?? "Course"}
        </span>
      </span>
      {time && (
        <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-faint">{time}</span>
      )}
    </>
  );

  const shared = "row group flex items-center gap-2.5 px-3 py-2.5";
  if (!item.htmlUrl) return <div className={shared}>{body}</div>;
  return (
    <a href={item.htmlUrl} target="_blank" rel="noreferrer" className={shared}>
      {body}
    </a>
  );
}

export function Plan({
  days,
  densest,
  missed,
  horizonDays,
  now = new Date(),
}: {
  days: DayGroup[];
  densest: Collision | null;
  missed: WeightedItem[];
  horizonDays: number;
  now?: Date;
}) {
  // Resolved across everything on screen at once so two courses in the same
  // list never share a hue, which is the point of the de-collision pass.
  const ids = [...new Set([...days.flatMap((d) => d.items), ...missed].map((i) => i.courseId))];
  const colors = assignCourseColors(ids);
  const dot = (courseId: string) => colors.get(courseId)?.dot ?? COURSE_COLORS[0].dot;

  return (
    <>
      <Section title={`Next ${horizonDays} days`}>
        {/* The density line sits above the list. It is the conclusion, and a
            conclusion under the evidence gets read second or not at all. */}
        {densest && (
          <div className="mb-3 flex items-start gap-2.5 px-3 text-[13px] leading-relaxed text-ink-soft">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />
            <p>{densest.headline}</p>
          </div>
        )}

        {days.length === 0 ? (
          <EmptyLine>
            Nothing due in the next {horizonDays} days. If that looks wrong, the class may not have
            synced recently, and Connections will show the repair state.
          </EmptyLine>
        ) : (
          <div className="flex flex-col gap-5">
            {days.map((group) => (
              <div key={group.day} className="flex gap-3">
                <div className="pt-1.5">
                  <DateChip iso={group.day} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="px-3 pb-0.5 text-[12.5px] font-medium text-ink-soft">
                    {relativeDay(group.day, now)}
                  </div>
                  {group.items.map((item) => (
                    <WorkRow key={item.id} item={item} color={dot(item.courseId)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {missed.length > 0 && (
        <Section
          title="Missed"
          description="Past their deadline with nothing submitted. Canvas may still accept some of these."
        >
          <CardList>
            {missed.slice(0, 6).map((item) => (
              <WorkRow key={item.id} item={item} color={dot(item.courseId)} />
            ))}
          </CardList>
          {missed.length > 6 && (
            <p className="mt-2 px-3 text-[12.5px] text-ink-faint">
              <Link href="/courses" className="text-accent-ink hover:text-accent">
                {missed.length - 6} more
              </Link>{" "}
              earlier in the term.
            </p>
          )}
        </Section>
      )}
    </>
  );
}
