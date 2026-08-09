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
 * The page's vertical rhythm, in one place.
 *
 * Every section used to set its own `py-24 sm:py-32`, and `Feature` added
 * `py-20 sm:py-28` on top of that. Two adjacent sections therefore left 256px
 * of nothing between one paragraph and the next heading, measured on the live
 * page, which is how a page carrying about 4,500px of content came to be 7,328
 * long on desktop and 11,065 on a phone.
 *
 * Space is not the thing that makes a page feel considered; a reader who has to
 * scroll through a screen of blank canvas between two arguments loses the
 * thread rather than resting. The rule at the top of each section does the
 * separating now, so the gap does not have to do it alone.
 *
 * **Only the bottom.** A section pads below itself and not above. Symmetric
 * padding is the trap the first pass fell into: give every section `py-20` and
 * each boundary costs 160px, because two sections both pay for the same gap.
 * One side means the gap is stated once, by whichever section is above.
 */
export const BAND_BOTTOM = "pb-14 sm:pb-20";

/** What a section leaves between its own rule and its first line. */
const BAND_LEAD = "pt-10";

/**
 * A section, with the page's spacing and its opening rule.
 *
 * The hairline is the section boundary and it is what does the separating, so
 * the space around it does not have to. Some sections drew one and some did
 * not, so the page had two different ideas about where a section starts;
 * `Feature` in particular began with nothing at all. One treatment, applied
 * here, means a section always begins the same way.
 */
export function Band({
  id,
  rule = true,
  className = "",
  children,
}: {
  id?: string;
  /**
   * A section that follows a full-bleed band (the tinted proof strip, the dark
   * honesty band) takes no rule: those already end in a hard edge, and a
   * hairline a few pixels below one reads as a mistake. They take top padding
   * instead, since without a rule there is nothing else holding them off it.
   */
  rule?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className={`scroll-mt-24 ${BAND_BOTTOM} ${rule ? "" : "pt-14 sm:pt-20"} ${className}`}
    >
      <Shell>
        <div
          className={rule ? `border-t border-[var(--color-line-faint)] ${BAND_LEAD}` : ""}
        >
          {children}
        </div>
      </Shell>
    </section>
  );
}

/**
 * The section's number and name.
 *
 * It leads. This used to render *after* the body copy, which meant the ordering
 * system the page is built on — see the note above about numbers being a claim
 * that somebody chose an order — was invisible until the section had already
 * been read, and so made no claim at all.
 */
export function SectionMark({ n, name }: { n: string; name: string }) {
  return (
    <div className="mb-7 flex items-baseline gap-3">
      <span className="label-fig">{n}</span>
      <span className="text-[14px] text-ink">{name}</span>
    </div>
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
    <section
      id={id}
      className={`relative scroll-mt-24 overflow-hidden ${BAND_BOTTOM}`}
    >
      <Shell>
        <div className="border-t border-[var(--color-line-faint)] pt-10">
          <SectionMark n={n} name={name} />
          {/* `items-start` and no top padding on the copy: the mark above now
              establishes the section's top edge, so the headline and the first
              paragraph share a baseline instead of the copy hanging low. */}
          <div className="grid items-start gap-6 md:grid-cols-2 md:gap-16">
            <h2 className="display display-section text-ink">{title}</h2>
            <div className="max-w-[34rem] space-y-4 text-[15.5px] leading-relaxed text-ink-soft">
              {children}
            </div>
          </div>
        </div>
      </Shell>

      {bleed ? (
        // Left edge stays on the page gutter; the right runs off. The inner
        // width is deliberately larger than what is visible.
        <div className="mt-12 pl-[max(1.5rem,calc((100vw-76rem)/2+2rem))] sm:mt-14">
          <div className="w-[calc(100vw-max(1.5rem,calc((100vw-76rem)/2+2rem))+7rem)]">
            {artifact}
          </div>
        </div>
      ) : (
        <Shell className="mt-12 sm:mt-14">{artifact}</Shell>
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
