import { ButtonLink } from "./Button";

/**
 * The state a screen is in most often before a student has done anything, and
 * the one that was least designed.
 *
 * Two rules, both learned from the existing dashboard.
 *
 * **An empty state says why it is empty.** "No assignments" is indistinguishable
 * from a broken sync. "Nothing due, and the last sync found 42 assignments in
 * this class" is a working product with a quiet week.
 *
 * **It never invents content.** No sample courses, no placeholder rows. A
 * dashboard that renders imaginary data to a signed-in student reads as a
 * mockup and undermines every real number shown later.
 */
export function Empty({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon?: React.ComponentType<{ size?: number }>;
  title: string;
  /** Why it is empty, and what fills it. */
  children?: React.ReactNode;
  action?: { href: string; label: string; external?: boolean };
}) {
  return (
    <div className="card px-6 py-8 text-center">
      {Icon && (
        <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent-ink">
          <Icon size={19} />
        </div>
      )}
      <h3 className="text-[16px] font-medium tracking-[-0.01em] text-ink">{title}</h3>
      {children && (
        <p className="mx-auto mt-1.5 max-w-md text-[14px] leading-relaxed text-ink-soft">
          {children}
        </p>
      )}
      {action && (
        <ButtonLink
          href={action.href}
          external={action.external}
          variant="primary"
          className="mt-5"
        >
          {action.label}
        </ButtonLink>
      )}
    </div>
  );
}

/**
 * A quieter empty, for a band inside a page that is otherwise full.
 *
 * The full card treatment on every empty section turns a working dashboard into
 * a column of apologies.
 */
export function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="card px-5 py-4 text-[13.5px] leading-relaxed text-ink-soft">{children}</div>
  );
}

/**
 * Something failed, and the student can do something about it.
 *
 * Distinct from Empty on purpose. Empty means the product is working and has
 * nothing to show; this means the product is not working. Rendering them the
 * same way is how a broken sync gets mistaken for a quiet week.
 */
export function ErrorState({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4">
      <p className="text-[14px] font-medium text-red-900">{title}</p>
      {detail && <p className="mt-1 text-[13px] leading-relaxed text-red-800">{detail}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/**
 * A warning that is not an error: something needs attention and nothing is lost.
 *
 * Amber rather than red, matching `.callout-trap`, which is the other place in
 * the product that means "careful" rather than "wrong".
 */
export function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
      <p className="text-[14px] font-medium text-amber-900">{title}</p>
      {children && (
        <p className="mt-1 text-[13px] leading-relaxed text-amber-900/85">{children}</p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
