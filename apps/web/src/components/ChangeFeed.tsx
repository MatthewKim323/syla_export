import Link from "next/link";
import { AlertTriangle, CalendarClock, ClipboardList, FileText, Megaphone } from "lucide-react";
import type { ChangeDigest, ChangeEvent } from "@syla/core";

/**
 * What changed, ordered by what should change the student's next hour.
 *
 * Deliberately not a feed. A reverse-chronological list of everything Canvas
 * touched is a changelog, and a changelog gets read once. The ordering comes
 * from the salience model, so a deadline that moved to tomorrow sits above a
 * lecture posted this morning even though the lecture is newer.
 */

const ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  deadline_moved: CalendarClock,
  deadline_set: CalendarClock,
  new_assignment: ClipboardList,
  new_announcement: Megaphone,
  new_material: FileText,
  rubric_changed: AlertTriangle,
};

/** Above this, a change is worth pulling out of the flow visually. */
const URGENT = 0.75;

function Row({ event }: { event: ChangeEvent }) {
  const Icon = ICON[event.kind] ?? FileText;
  const urgent = event.salience >= URGENT;

  const body = (
    <div className="flex items-start gap-3 px-4 py-3.5">
      <span
        className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] ${
          urgent ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent-ink"
        }`}
      >
        <Icon size={14} />
      </span>
      <div className="min-w-0 flex-1">
        <div className={`text-[14px] leading-snug ${urgent ? "font-medium text-ink" : "text-ink"}`}>
          {event.headline}
        </div>
        {event.detail && (
          <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-faint">{event.detail}</div>
        )}
        {event.occurrences > 1 && (
          <div className="mt-0.5 text-[12px] text-ink-faint">
            Changed {event.occurrences} times since we started watching.
          </div>
        )}
      </div>
      {event.courseCode && (
        <span className="label-mono shrink-0 pt-0.5">{event.courseCode}</span>
      )}
    </div>
  );

  // Canvas is the source of truth for acting on a change, so link out when we
  // have somewhere to send them.
  return event.htmlUrl ? (
    <a href={event.htmlUrl} target="_blank" rel="noreferrer" className="block transition hover:bg-[color:var(--row-hover)]">
      {body}
    </a>
  ) : (
    body
  );
}

export function ChangeFeed({
  digest,
  limit = 8,
  moreHref = "/changes",
}: {
  digest: ChangeDigest;
  limit?: number;
  moreHref?: string | null;
}) {
  if (!digest.events.length) {
    return (
      <div className="card px-5 py-4">
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          {digest.totalRows > 0
            ? "Nothing worth flagging this week. Only minor edits."
            : "No changes yet. Syla compares each sync against the last one, so this fills in from your second sync onward."}
        </p>
      </div>
    );
  }

  return (
    <>
      {digest.headline && (
        <p className="mb-3 text-[14px] text-ink-soft">{digest.headline}</p>
      )}
      <div className="card divide-y divide-[var(--color-line-soft)] p-1">
        {digest.events.slice(0, limit).map((e, i) => (
          <Row key={`${e.entityId ?? e.entityTitle}-${e.kind}-${i}`} event={e} />
        ))}
      </div>
      {digest.suppressed > 0 && (
        <p className="mt-2 px-1 text-[12.5px] text-ink-faint">
          {digest.suppressed} minor edit{digest.suppressed === 1 ? "" : "s"} not shown, such as
          reworded instructions.
        </p>
      )}
      {moreHref && digest.events.length > limit && (
        <Link href={moreHref} className="mt-2 inline-block px-1 text-[12.5px] text-accent-ink hover:text-accent">
          {digest.events.length - limit} more
        </Link>
      )}
    </>
  );
}
