import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * The landing page's layout vocabulary.
 *
 * Three ideas, all borrowed from Linear and all about restraint rather than
 * decoration:
 *
 *   **Sections are numbered.** `1.0 Grounding`, `2.0 Semester`. A number on a
 *   section is a claim that the page has an order and that somebody chose it,
 *   which is most of what separates a product page from a pile of features.
 *
 *   **A section is a headline on the left and its argument on the right.** Not
 *   a centred column. Centred copy is right for a hero and wrong for six
 *   consecutive sections, where it turns into a single narrow ribbon down the
 *   middle of a wide screen.
 *
 *   **Every section carries a real artifact.** The copy says what Syla does and
 *   the artifact shows it. Where those two disagree the artifact wins, so the
 *   artifacts are built from the shapes the product actually renders rather
 *   than invented for the page.
 */

/** The page measure. Wider than anything inside the product, deliberately. */
export function Shell({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`mx-auto w-full max-w-[76rem] px-6 sm:px-8 ${className}`}>{children}</div>
  );
}

/**
 * A numbered feature section.
 *
 * `artifact` sits below the two columns at full measure rather than beside the
 * copy. Putting a product surface in a half-width column is how it ends up
 * illegible on a laptop, and these surfaces are the reason to scroll.
 */
export function Feature({
  id,
  n,
  name,
  title,
  children,
  artifact,
  bleed = false,
}: {
  /** Anchor target, for links from elsewhere on the page. */
  id?: string;
  /** Shown as `1.0`, `2.0`. Ordinal, not a version. */
  n: string;
  name: string;
  title: React.ReactNode;
  /** The argument. One or two short paragraphs; this is not the place to list. */
  children: React.ReactNode;
  artifact: React.ReactNode;
  /**
   * Lets the artifact run past the right edge of the measure.
   *
   * For surfaces that are genuinely wider than the page and should read as a
   * window onto something larger. Clipped by the section's own overflow, so it
   * never introduces a horizontal scrollbar on the document.
   */
  bleed?: boolean;
}) {
  return (
    <section id={id} className="relative scroll-mt-24 overflow-hidden py-20 sm:py-28">
      <Shell>
        <div className="grid gap-6 md:grid-cols-2 md:gap-16">
          <h2 className="display display-section text-ink">{title}</h2>
          <div className="md:pt-2">
            <div className="max-w-[34rem] space-y-4 text-[15.5px] leading-relaxed text-ink-soft">
              {children}
            </div>
            <div className="mt-7 flex items-baseline gap-3">
              <span className="label-fig">{n}</span>
              <span className="text-[14px] text-ink">{name}</span>
            </div>
          </div>
        </div>
      </Shell>

      {bleed ? (
        // Left edge stays on the page gutter; the right runs off. The inner
        // width is deliberately larger than what is visible.
        <div className="mt-14 pl-[max(1.5rem,calc((100vw-76rem)/2+2rem))] sm:mt-16">
          <div className="w-[calc(100vw-max(1.5rem,calc((100vw-76rem)/2+2rem))+7rem)]">
            {artifact}
          </div>
        </div>
      ) : (
        <Shell className="mt-14 sm:mt-16">{artifact}</Shell>
      )}
    </section>
  );
}

/** A centred beat: eyebrow, big line, one paragraph. Used sparingly. */
export function Beat({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-[46rem] text-center">
      {eyebrow && <p className="label-fig mb-5">{eyebrow}</p>}
      <h2 className="display display-section text-ink">{title}</h2>
      {children && (
        <div className="mx-auto mt-6 max-w-[38rem] space-y-4 text-[16px] leading-relaxed text-ink-soft">
          {children}
        </div>
      )}
    </div>
  );
}

/** The primary action, in the one style it is allowed to take. */
export function Cta({
  href,
  children,
  tone = "accent",
}: {
  href: string;
  children: React.ReactNode;
  /** `deep` is for the dark band, where a navy fill disappears. */
  tone?: "accent" | "deep";
}) {
  const styles =
    tone === "deep"
      ? "bg-deep-ink text-deep hover:opacity-90"
      : "bg-accent text-on-accent hover:bg-accent-ink";
  return (
    <Link
      href={href}
      className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-medium transition ${styles}`}
    >
      {children} <ArrowRight size={14} />
    </Link>
  );
}
