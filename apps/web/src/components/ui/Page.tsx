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
  return <div className={`mx-auto ${MEASURE[measure]} px-5 py-10 sm:px-8`}>{children}</div>;
}

/**
 * The top of a page: eyebrow, title, one line of orientation, and actions.
 *
 * `description` is not decoration and should say what this screen is for or
 * what state it is in. A heading with nothing under it makes the student work
 * out the purpose of the screen from its contents.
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
    <header className="mb-9">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          {eyebrow && <div className="label-mono mb-3">{eyebrow}</div>}
          <h1 className="text-[34px] font-medium leading-tight tracking-[-0.02em] text-ink">
            {title}
          </h1>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2 pt-1">{actions}</div>}
      </div>
      {description && (
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-soft">{description}</p>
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
    <section className="mt-10 first:mt-0">
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-4">
          {title && <h2 className="label-mono">{title}</h2>}
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {description && <p className="mb-3 text-[13.5px] text-ink-soft">{description}</p>}
      {children}
    </section>
  );
}
