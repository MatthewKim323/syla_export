/**
 * Settings surfaces.
 *
 * Every control on these pages was wrapped in a bordered, rounded card. Five
 * of those stacked is a filing cabinet, and it is the single most reliable
 * visual tell of a generated interface: the container carries no information,
 * it just makes each row look like an object worth boxing.
 *
 * The pattern here is Notion's, because settings is the one surface Notion has
 * genuinely solved: a bold section heading, a hairline under it running the
 * full measure, then rows. Label and description on the left, control on the
 * right, nothing around any of it. Structure comes from the rule and the
 * space, which is exactly enough.
 *
 * This is the same rule docs/SURFACE.md §3.1 already sets for lists, applied
 * to the pages that were still ignoring it.
 */

export function SettingSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-9 first:mt-0">
      <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      {description && (
        <p className="mt-1 text-[13px] leading-relaxed text-ink-faint">{description}</p>
      )}
      {/* The rule is the container. It marks the group without enclosing it,
          which is the whole difference between structure and a box. */}
      <div className="mt-2.5 border-t border-line" />
      <div className="divide-y divide-[var(--color-line-soft)]">{children}</div>
    </section>
  );
}

/**
 * One setting.
 *
 * The control sits right and vertically centred against the label block, so a
 * column of them aligns down the right edge no matter how long the
 * descriptions run. Rows stack on narrow screens rather than squeezing, because
 * a toggle crushed against a wrapped sentence is worse than one below it.
 */
export function SettingRow({
  label,
  description,
  control,
  children,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  /** Right-aligned control: a button, a toggle, a value. */
  control?: React.ReactNode;
  /** Full-width content under the label, for controls too wide to sit right. */
  children?: React.ReactNode;
}) {
  return (
    <div className="py-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="text-[14px] font-medium leading-snug text-ink">{label}</div>
          {description && (
            <div className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{description}</div>
          )}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {children && <div className="mt-3.5">{children}</div>}
    </div>
  );
}

/**
 * A read-only fact, right-aligned to match the controls above and below it.
 *
 * Notion sets these in the muted tone rather than the ink used for labels: a
 * workspace id is something you copy, not something you decide.
 */
export function SettingValue({ children }: { children: React.ReactNode }) {
  return <span className="text-[13px] tabular-nums text-ink-soft">{children}</span>;
}
