import Link from "next/link";

/**
 * Buttons, and the link that looks like one.
 *
 * The variants are named for what they do rather than how they look, so a
 * screen cannot accidentally make a destructive action look ordinary.
 *
 * On the fill: navy with white text, lifting to accent-ink on hover. That is
 * the opposite direction from an inline link, which is `text-accent-ink` and
 * deepens to `accent` on hover. Both are correct and the difference is not an
 * inconsistency: a fill that lightens reads as rising toward the cursor, and
 * text that lightens reads as fading out of the sentence.
 */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-ink",
  secondary: "border border-line bg-card text-ink hover:bg-surface-2",
  ghost: "text-ink-soft hover:bg-[color:rgba(13,30,62,0.04)] hover:text-ink",
  danger: "border border-red-200 bg-card text-red-700 hover:bg-red-50",
};

const SIZE: Record<Size, string> = {
  sm: "h-[30px] gap-1.5 px-3 text-[12.5px]",
  md: "h-[36px] gap-1.5 px-4 text-[13px]",
};

const BASE =
  "inline-flex items-center justify-center rounded-full font-medium transition " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 " +
  "focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50";

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...props
}: {
  variant?: Variant;
  size?: Size;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`${BASE} ${VARIANT[variant]} ${SIZE[size]} ${className}`}
      {...props}
    />
  );
}

export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  external = false,
  className = "",
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  /** Opens in a new tab, which is right for Canvas and wrong for our own routes. */
  external?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const classes = `${BASE} ${VARIANT[variant]} ${SIZE[size]} ${className}`;

  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={classes}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}

/**
 * Icon-only button.
 *
 * `label` is required rather than optional, because an icon button without an
 * accessible name is a button that does not exist to a screen reader, and it is
 * the single easiest accessibility failure to ship.
 */
export function IconButton({
  label,
  className = "",
  type = "button",
  children,
  ...props
}: {
  label: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={
        "grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-ink-faint transition " +
        "hover:bg-[color:rgba(13,30,62,0.05)] hover:text-ink-soft " +
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 " +
        `focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50 ${className}`
      }
      {...props}
    >
      {children}
    </button>
  );
}
