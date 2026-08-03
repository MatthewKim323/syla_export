import Link from "next/link";
import { AlertTriangle, CalendarClock } from "lucide-react";
import {
  assignCourseColors,
  COURSE_COLORS,
  type Collision,
  type DayGroup,
  type WeightedItem,
} from "@syla/core";
import { Card, CardList, CourseDot, EmptyLine, Section } from "@/components/ui";

/**
 * What is due, grouped by day.
 *
 * This is the band that replaced three stat cards at the top of the semester
 * page. "Chunks indexed: 4,027" is an engineering number and it was sitting
 * where a deadline should be.
 *
 * It is a list rather than a timeline, deliberately (docs/OVERHAUL.md §0.1).
 * The one thing a timeline does better is make a pile-up visible as a shape,
 * and the density line does that in words for a third of the work. If a real
 * corpus ever shows the list hiding a collision, the timeline is the follow-on
 * and this component's data is already the right shape for it.
 */

function dayLabel(iso: string, now: Date): { weekday: string; date: string; relative?: string } {
  const d = new Date(iso);
  const days = Math.round(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) /
      86_400_000
  );

  return {
    weekday: d.toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }),
    date: d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }),
    // Only the two that carry urgency. "In 9 days" is arithmetic the date
    // already did, and printing it on every row makes the two that matter blend
    // into the rest.
    relative: days <= 0 ? "today" : days === 1 ? "tomorrow" : undefined,
  };
}

function timeLabel(iso: string): string | null {
  const d = new Date(iso);
  // Canvas defaults untimed work to 23:59, which is not a time a professor
  // chose and not worth the ink.
  if (d.getUTCHours() === 23 && d.getUTCMinutes() === 59) return null;
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

function ItemRow({ item, color }: { item: WeightedItem; color: string }) {
  const time = timeLabel(item.dueAt);
  const body = (
    <>
      <CourseDot color={color} />
      <span className="w-[62px] shrink-0 truncate sm:w-[86px] text-[12.5px] font-medium text-ink-soft">
        {item.courseCode ?? "Course"}
      </span>
      <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{item.title}</span>
      {time && (
        <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink-faint">{time}</span>
      )}
    </>
  );

  if (!item.htmlUrl) {
    return <div className="flex items-center gap-2.5 px-4 py-2.5">{body}</div>;
  }
  return (
    <a
      href={item.htmlUrl}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2.5 rounded-[12px] px-4 py-2.5 transition hover:bg-[color:rgba(13,30,62,0.03)]"
    >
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
  // Colours are resolved across everything on screen at once so two courses in
  // the same list never share a hue, which is the whole point of the de-collision
  // pass in palette.ts.
  const ids = [
    ...new Set([...days.flatMap((d) => d.items), ...missed].map((i) => i.courseId)),
  ];
  const colors = assignCourseColors(ids);
  // assignCourseColors returns an entry for every id it was given, so the
  // fallback is unreachable. It reads from the palette rather than repeating a
  // hex, because a duplicated colour is one that drifts.
  const dot = (courseId: string) => colors.get(courseId)?.dot ?? COURSE_COLORS[0].dot;

  return (
    <>
      <Section title={`Next ${horizonDays} days`}>
        {days.length === 0 ? (
          <EmptyLine>
            Nothing due in the next {horizonDays} days. If that looks wrong, the class may not have
            synced recently, and Health will say so.
          </EmptyLine>
        ) : (
          <Card padded={false} className="overflow-hidden">
            {/* The density line sits above the list rather than below it. It is
                the conclusion, and a conclusion under the evidence gets read
                second or not at all. */}
            {densest && (
              <div className="flex items-start gap-2.5 border-b border-line-soft bg-amber-50 px-4 py-3">
                <AlertTriangle size={15} className="mt-px shrink-0 text-amber-700" />
                <p className="text-[13px] leading-relaxed text-amber-900">{densest.headline}</p>
              </div>
            )}

            <div className="p-1">
              {days.map((group) => {
                const label = dayLabel(group.day, now);
                return (
                  <div key={group.day} className="flex gap-3 border-b border-line-soft last:border-0">
                    <div className="w-[58px] shrink-0 py-3 pl-3 sm:w-[74px] sm:pl-4">
                      <div className="text-[13px] font-medium text-ink">{label.weekday}</div>
                      <div className="text-[12px] text-ink-faint">{label.date}</div>
                      {label.relative && (
                        <div className="label-mono mt-1 text-accent-ink">{label.relative}</div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 py-1.5">
                      {group.items.map((item) => (
                        <ItemRow key={item.id} item={item} color={dot(item.courseId)} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </Section>

      {missed.length > 0 && (
        <Section
          title="Missed"
          description="Past their deadline with nothing submitted. Canvas may still accept some of these."
        >
          <CardList>
            {missed.slice(0, 6).map((item) => (
              <div key={item.id} className="flex items-center gap-2.5 px-4 py-2.5">
                <CourseDot color={dot(item.courseId)} />
                <span className="w-[62px] shrink-0 truncate sm:w-[86px] text-[12.5px] font-medium text-ink-soft">
                  {item.courseCode ?? "Course"}
                </span>
                <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{item.title}</span>
                <span className="shrink-0 text-[12px] text-ink-faint">
                  {new Date(item.dueAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    timeZone: "UTC",
                  })}
                </span>
              </div>
            ))}
          </CardList>
          {missed.length > 6 && (
            <p className="mt-2 text-[12.5px] text-ink-faint">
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

/** Header line for the semester page, when there is nothing to plan around. */
export function PlanQuiet({ courses }: { courses: number }) {
  return (
    <Card className="flex items-center gap-3">
      <CalendarClock size={17} className="shrink-0 text-ink-faint" />
      <p className="text-[14px] text-ink-soft">
        Nothing due across your {courses} {courses === 1 ? "class" : "classes"} right now.
      </p>
    </Card>
  );
}
