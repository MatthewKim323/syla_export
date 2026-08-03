import Link from "next/link";

/**
 * Numbers, and the rule that governs them.
 *
 * **Every number links to what it counts.** That is not a nicety. The worst
 * defect this product has shipped was a chunk count that silently saturated at
 * 1,000 and read as precise, and the reason it survived is that there was
 * nowhere to click to check it. A number that can be opened is a number a
 * student can falsify, and one they can falsify is one they can trust.
 *
 * A stat without an href is allowed but should be rare, and means "there is
 * genuinely nothing behind this".
 */
export function Stat({
  label,
  value,
  href,
  icon: Icon,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  href?: string;
  icon?: React.ComponentType<{ size?: number }>;
  /** One short line under the number. Units, freshness, or a caveat. */
  hint?: React.ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-ink-soft">
        {Icon && <Icon size={15} />}
        <span className="label-mono">{label}</span>
      </div>
      <div className="mt-3 font-mono text-[32px] font-medium leading-none tabular-nums text-ink">
        {value}
      </div>
      {hint && <div className="mt-2 text-[12px] text-ink-faint">{hint}</div>}
    </>
  );

  if (!href) return <div className="card p-5">{body}</div>;

  return (
    <Link href={href} className="card block p-5 transition hover:shadow-[var(--shadow-lift)]">
      {body}
    </Link>
  );
}

/**
 * Usage against a ceiling.
 *
 * Plan limits are invisible until they bite, which is the worst moment to learn
 * one exists. This is how a limit gets stated before it refuses something.
 *
 * `Infinity` is a real value here: paid tiers set several limits to it, and
 * rendering that as a full bar would be a lie in the other direction.
 */
export function Meter({
  label,
  used,
  limit,
  unit,
}: {
  label: string;
  used: number;
  limit: number;
  unit?: string;
}) {
  const unbounded = !Number.isFinite(limit);
  const pct = unbounded ? 0 : Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  // Amber before it stops working, not at the moment it does.
  const tone = pct >= 100 ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-accent";

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-ink">{label}</span>
        <span className="font-mono text-[12px] tabular-nums text-ink-soft">
          {used.toLocaleString()}
          {unbounded ? "" : ` / ${limit.toLocaleString()}`}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
        {unbounded ? (
          // No bar at all rather than an empty one: an empty track reads as
          // "none used", and unlimited is not a quantity.
          <div className="h-full w-full bg-accent-soft" />
        ) : (
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
        )}
      </div>
      {unbounded && <p className="mt-1.5 text-[11.5px] text-ink-faint">No limit on your plan</p>}
    </div>
  );
}

/** A label and a value, for identity blocks. */
export function KeyValue({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-[13px] text-ink-faint">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13.5px] text-ink">{children}</dd>
    </div>
  );
}
