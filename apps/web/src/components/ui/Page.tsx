/**
 * Page frame, and the three measures the product uses.
 *
 * Before this every route set `max-w-4xl` because that was the default, which
 * meant the note reader and the connections screen were the same width while
 * doing completely different jobs. A document wants a measure. A management
 * screen wants room for two columns. A dense table wants neither and should
 * scroll inside itself rather than push the page sideways.
 *
 * Naming them makes the choice deliberate at every call site.
 */

type Measure = "wide" | "read" | "full";

const MEASURE: Record<Measure, string> = {
  /** Management surfaces: courses, connections, health. Fits two columns. */
  wide: "max-w-[74rem]",
  /** Prose. The one thing in this product that is read rather than scanned. */
  read: "max-w-[44rem]",
  /** Dense tables, which bring their own overflow container. */
  full: "max-w-none",
};

export function Page({
  measure = "wide",
  children,
}: {
  measure?: Measure;
  children: React.ReactNode;
}) {
  // Narrower gutters on a phone. 32px each side of a 390px screen spends a
  // sixth of the width on nothing.
  return <div className={`mx-auto ${MEASURE[measure]} px-5 py-8 sm:px-8`}>{children}</div>;
}

/**
 * The top of a page: eyebrow, title, optional live state, and actions.
 *
 * Static descriptions that restate the title are noise. `description` is for
 * state that changes, or context the controls below cannot communicate.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-7">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          {eyebrow && <div className="label-mono mb-2.5">{eyebrow}</div>}
          {/* Serif, and large. One editorial face against an interface set in a
              grotesk is the contrast that carries most of the character, and a
              page title is the right place to spend it. */}
          <h1 className="display text-[30px] leading-[1.15] text-ink">{title}</h1>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2 pt-1">{actions}</div>}
      </div>
      {description && (
        <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-ink-soft">{description}</p>
      )}
    </header>
  );
}

/**
 * A titled band of content.
 *
 * Sections own the vertical rhythm of a page. That is the one deliberate
 * exception to "no component owns its own margin": something has to, and
 * spreading it across every call site is how the spacing drifted in the first
 * place.
 */
export function Section({
  title,
  action,
  description,
  children,
}: {
  title?: string;
  action?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8 first:mt-0">
      {(title || action) && (
        <div className="mb-2 flex items-center justify-between gap-4 px-3">
          {title && <h2 className="label-mono">{title}</h2>}
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {description && (
        <p className="mb-3 px-3 text-[13px] leading-relaxed text-ink-faint">{description}</p>
      )}
      {children}
    </section>
  );
}

/**
 * Two sections separated by a change of ground rather than a rule.
 *
 * Full-bleed on purpose: the point is that the ground under one group is a
 * different tone, which only reads if it runs edge to edge. Inside, content
 * returns to the page measure.
 */
export function Band({
  measure = "wide",
  children,
}: {
  measure?: Measure;
  children: React.ReactNode;
}) {
  return (
    <div className="band -mx-5 mt-9 px-5 py-8 sm:-mx-8 sm:px-8">
      <div className={`mx-auto ${MEASURE[measure]}`}>{children}</div>
    </div>
  );
}
