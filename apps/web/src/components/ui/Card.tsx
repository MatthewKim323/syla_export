import Link from "next/link";

/**
 * Surfaces and rows.
 *
 * The rule that governs this file (docs/SURFACE.md §3.1): **a list row is a
 * row, not a card.** No border, no divider, no container. Structure comes from
 * alignment and spacing, and the only feedback is the ground warming under the
 * cursor.
 *
 * Cards survive in two places, both of which are genuinely objects rather than
 * rows: callouts inside a note, which are insets in prose, and stat tiles.
 * Everywhere else the container was doing nothing except making a list of five
 * things look like a filing cabinet.
 */

export function Card({
  padded = true,
  className = "",
  children,
}: {
  padded?: boolean;
  /** Layout only: width, grid placement, margin. Never colour or radius. */
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={`card ${padded ? "p-5" : ""} ${className}`}>{children}</div>;
}

/**
 * A list.
 *
 * Deliberately renders nothing but a stack. It exists so a screen says "these
 * rows belong together" without that turning into a box, and so the vertical
 * rhythm of every list in the product is set in one place.
 */
export function CardList({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={`-mx-2 flex flex-col ${className}`}>{children}</div>;
}

/**
 * One row.
 *
 * Becomes a real link when given an href, rather than a div with a click
 * handler. A row a student can open should be reachable by keyboard, openable
 * in a new tab, and announced as a link, none of which comes free from onClick.
 *
 * `actions` render at the right and are hidden until the row is hovered or
 * something inside it has focus. That is how Granola surfaces a suggestion on
 * the row it applies to, and the focus-within half is what keeps it usable
 * without a mouse.
 */
export function CardRow({
  href,
  external,
  leading,
  title,
  subtitle,
  trailing,
  actions,
  className = "",
}: {
  href?: string;
  /** Opens in a new tab. Right for Canvas, wrong for our own routes. */
  external?: boolean;
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  const body = (
    <>
      {leading && <span className="shrink-0">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-ink">{title}</span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-[12.5px] text-ink-faint">{subtitle}</span>
        )}
      </span>
      {actions && (
        <span className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {actions}
        </span>
      )}
      {trailing && <span className="shrink-0">{trailing}</span>}
    </>
  );

  const shared = `row group flex items-center gap-3 px-3 py-2.5 ${className}`;

  if (!href) return <div className={shared}>{body}</div>;

  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={shared}>
        {body}
      </a>
    );
  }

  return (
    <Link href={href} className={shared}>
      {body}
    </Link>
  );
}

/**
 * A date, as the one rectangle a list is allowed.
 *
 * A month-and-day tile reads faster than a weekday column and takes less width,
 * which matters on the deadline list where every row already carries a course,
 * a title, and a time.
 */
export function DateChip({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <span
      className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] border border-line bg-card leading-none"
      aria-hidden
    >
      <span className="label-mono text-[9px] text-ink-faint">
        {d.toLocaleDateString(undefined, { month: "short", timeZone: "UTC" }).toUpperCase()}
      </span>
      <span className="mt-0.5 font-mono text-[15px] font-medium tabular-nums text-ink">
        {d.toLocaleDateString(undefined, { day: "numeric", timeZone: "UTC" })}
      </span>
    </span>
  );
}
