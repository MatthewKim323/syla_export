import { Shell } from "./Frame";
import { Reveal } from "./Reveal";

/**
 * The one dark moment on the page.
 *
 * Linear spends its single burst of contrast on two testimonial cards, because
 * testimonials are what they have. We have no logos and forty thousand
 * customers is not a number we can write, so the loudest thing on this page had
 * to be something true.
 *
 * What we have instead is a product that reports its own failures. `Health`
 * exists precisely so a course that failed to index nine PDFs does not look
 * like a course with nine fewer PDFs, and `packages/core/src/sources.ts` leads
 * with the bad news on purpose: a list showing 345 successes and burying 15
 * silent skips reads as fine while a student's textbook is missing.
 *
 * Every competitor's landing page hides this. Putting it in the largest type on
 * ours is the trust play, and it is the only claim here a general model cannot
 * make about itself.
 *
 * The numbers are the real corpus from `docs/AUDIT.md` and the migration
 * verification in `HANDOFF.md`, three classes, 345 materials, 4,673 chunks.
 * If they change, change them here; a rounded-up number on a page whose entire
 * argument is honesty would be a strange thing to get wrong.
 */

const FIGURES: { value: string; label: string; note: string }[] = [
  {
    value: "345",
    label: "files read",
    note: "Slides, readings, syllabi, past exams, announcements.",
  },
  {
    value: "4,673",
    label: "citable passages",
    note: "Never split across a page, so every one can name its slide.",
  },
  {
    value: "15",
    label: "it could not read",
    note: "Named, listed, and linked. Not quietly dropped.",
  },
];

/**
 * Symmetric padding here, unlike the flat sections above and below.
 *
 * This band carries its own ground, so its edges *are* the section boundary and
 * it has to hold its content off both of them itself. Everything else on the
 * page pads only below, because there the boundary is a hairline and the
 * section above has already paid for the gap. See `BAND_BOTTOM` in Frame.tsx.
 */
export function HonestyBand() {
  return (
    <section className="deep py-16 sm:py-24">
      <Shell>
        <Reveal>
          <p
            className="font-mono text-[11px] uppercase tracking-[0.1em]"
            style={{ color: "var(--color-deep-accent)" }}
          >
            What it could not read
          </p>
          <h2 className="display display-section mt-6 max-w-[20ch]">
            It knows what it doesn&rsquo;t have.
          </h2>
          <p
            className="mt-7 max-w-[46ch] text-[16px] leading-relaxed"
            style={{ color: "var(--color-deep-ink-soft)" }}
          >
            A general model will invent a due date, a grading policy, or a definition your
            professor never used, and sound certain doing it. When your materials do not
            cover something, Syla says so, and when a file failed to index it tells you
            which one rather than answering around the hole.
          </p>
        </Reveal>

        <Reveal>
          <div
            className="mt-16 grid gap-px sm:grid-cols-3"
            style={{ background: "var(--color-deep-line)" }}
          >
            {FIGURES.map((f) => (
              <div key={f.label} className="deep px-1 pt-8 sm:px-7 sm:pt-0">
                <div className="font-mono text-[44px] leading-none tabular-nums sm:text-[54px]">
                  {f.value}
                </div>
                <div
                  className="mt-3 text-[14px]"
                  style={{ color: "var(--color-deep-ink)" }}
                >
                  {f.label}
                </div>
                <p
                  className="mt-2 max-w-[28ch] text-[13px] leading-relaxed"
                  style={{ color: "var(--color-deep-ink-soft)" }}
                >
                  {f.note}
                </p>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal>
          <p
            className="mt-14 max-w-[52ch] text-[14px] leading-relaxed"
            style={{ color: "var(--color-deep-ink-soft)" }}
          >
            Measured on one real account across three classes. Your own numbers live on a
            page called Health, which exists so you never have to take our word for any of
            this.
          </p>
        </Reveal>
      </Shell>
    </section>
  );
}
