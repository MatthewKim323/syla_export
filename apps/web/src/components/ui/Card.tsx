import Link from "next/link";

/**
 * The default content surface, and the list built from it.
 *
 * `.card` in globals.css is the visual definition. These exist because the
 * *composition* was being rebuilt by hand on every screen: a card, a one-pixel
 * divider set in a variable nobody could remember, a row with padding that
 * differed by two pixels from the same row on the next page.
 *
 * Glass deliberately has no component here. It is for things that float, and
 * nothing in the control plane floats except the sheet and the palette, both of
 * which reach for it directly.
 */

export function Card({
  padded = true,
  className = "",
  children,
}: {
  /** Off for a card whose children own their own padding, like CardList. */
  padded?: boolean;
  /** Layout only: width, grid placement, margin. Never colour or radius. */
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={`card ${padded ? "p-5" : ""} ${className}`}>{children}</div>;
}

/**
 * A card that is a list of rows.
 *
 * The `p-1` and the soft divider are the fiddly part that was being copied
 * around. Padding on the container rather than the first and last row is what
 * keeps the divider from touching the border radius.
 */
export function CardList({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`card divide-y divide-[var(--color-line-soft)] p-1 ${className}`}>
      {children}
    </div>
  );
}

/**
 * One row of a CardList.
 *
 * Becomes a real link when given an href, rather than a div with a click
 * handler. A row a student can open should be reachable by keyboard, openable
 * in a new tab, and visible to a screen reader as a link, and none of that
 * comes free from an onClick.
 */
export function CardRow({
  href,
  leading,
  title,
  subtitle,
  trailing,
  className = "",
}: {
  href?: string;
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  const body = (
    <>
      {leading && <span className="shrink-0">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-ink">{title}</span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-[13px] text-ink-soft">{subtitle}</span>
        )}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </>
  );

  const shared = `flex items-center gap-3 px-4 py-3 ${className}`;

  if (!href) return <div className={shared}>{body}</div>;

  return (
    <Link
      href={href}
      className={`${shared} -m-px rounded-[12px] transition hover:bg-[color:rgba(13,30,62,0.03)]`}
    >
      {body}
    </Link>
  );
}
