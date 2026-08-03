"use client";

import type { Explained, LectureNote } from "@syla/core";
import { Equation } from "./Math";
import { useSlideViewer } from "./SlideViewer";

/**
 * Renders a lecture note.
 *
 * Every layer goes into the document once and CSS decides what is visible, so
 * changing a preference is a class swap rather than a regeneration. See
 * globals.css `.note-layers` and docs/NOTES.md.
 *
 * Nothing here is conditional on preference in JavaScript. That is the point:
 * if this component branched on prefs, the server would have to re-render to
 * change one, and a setting that takes a round trip is a setting nobody flips.
 */

/**
 * Slide pages, as a chip that opens the deck at that page.
 *
 * This used to link to Canvas, which has no per-page anchor, so checking a
 * claim about slide 14 meant landing on slide 1 of a 40-page PDF in a new tab
 * and losing the note. A citation that cannot be checked in one action is
 * decoration, and docs/NOTES.md treats provenance as the thing separating a
 * study aid from a hallucination surface.
 *
 * Falls back to the Canvas link when the deck was never stored — some schools
 * disable file downloads — so the chip is never dead.
 */
function Cite({
  pages,
  url,
  artifactId,
  deckTitle,
}: {
  pages: number[];
  url?: string | null;
  artifactId?: string | null;
  deckTitle?: string;
}) {
  const viewer = useSlideViewer();
  if (!pages.length) return null;
  const first = pages[0]!;
  const label = pages.length === 1 ? `p${first}` : `p${first}–${pages[pages.length - 1]}`;

  if (viewer && artifactId) {
    return (
      <button
        type="button"
        className="cite"
        onClick={() => viewer.open({ artifactId, page: first, title: deckTitle ?? "Slides", sourceUrl: url })}
        title={`Open slide${pages.length > 1 ? "s" : ""} ${pages.join(", ")}`}
      >
        {label}
      </button>
    );
  }

  if (!url) return <span className="cite">{label}</span>;
  return (
    <a className="cite" href={url} target="_blank" rel="noreferrer" title={`Slides ${pages.join(", ")}`}>
      {label}
    </a>
  );
}

/**
 * The plain explanation, with the precise one underneath when that layer is on.
 *
 * Plain is never wrapped in a layer class: it is the floor, and a note that can
 * render as nothing is a bug waiting to happen.
 */
function Layers({ explain }: { explain: Explained }) {
  return (
    <>
      <p>{explain.plain}</p>
      {explain.analogy && <p className="layer-formal text-ink-faint">{explain.analogy}</p>}
      {explain.formal && (
        <p className="layer-formal border-l-2 border-line pl-3.5 text-[15px]">{explain.formal}</p>
      )}
    </>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <span className="label-mono mb-2 block">{children}</span>;
}

/**
 * A section heading, with its level marked in the gutter.
 *
 * The `#` sits in the left margin rather than the heading being made enormous.
 * Six 21px semibold headings down a long note read as six competing headlines
 * and flatten the hierarchy they are supposed to create; a quiet marker plus a
 * serif keeps the structure legible while the page stays calm.
 */
function Heading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="group relative mt-11 flex items-baseline">
      <span
        aria-hidden
        className="absolute -left-6 select-none font-mono text-[13px] text-ink-faint opacity-40"
      >
        #
      </span>
      <span className="display text-[22px] text-ink">{children}</span>
    </h2>
  );
}

export function NoteReader({
  note,
  deckUrl,
  deckId,
  deckTitle,
}: {
  note: LectureNote;
  deckUrl: string | null;
  /** The stored deck. Absent when the school blocked the download. */
  deckId?: string | null;
  deckTitle?: string;
}) {
  return (
    <div className="note-prose">
      <p className="mt-0 text-[17px] leading-relaxed text-ink-soft">{note.oneLine}</p>

      {note.concepts.length > 0 && (
        <section>
          <Heading id="concepts">The ideas</Heading>
          {note.concepts.map((c) => (
            <div
              key={c.name}
              className={`callout callout-concept ${c.mustKnow ? "" : "layer-optional"}`}
            >
              <h3 className="mb-1 flex items-baseline text-[15.5px] font-semibold text-ink">
                {c.name}
                <Cite pages={c.pages} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />
              </h3>
              <Layers explain={c.explain} />
            </div>
          ))}
        </section>
      )}

      {note.formulas.length > 0 && (
        <section>
          <Heading id="formulas">The maths</Heading>
          {note.formulas.map((f) => (
            <div
              key={f.name}
              className={`callout callout-formula ${f.mustKnow ? "" : "layer-optional"}`}
            >
              <Label>
                Formula &middot; {f.name}
                {!f.mustKnow && " · reference"}
              </Label>
              <Equation latex={f.latex} />
              <Layers explain={f.explain} />
              {f.variables.length > 0 && (
                <ul className="mt-3 grid list-none gap-1.5 p-0">
                  {f.variables.map((v) => (
                    <li key={v.symbol} className="flex items-baseline gap-3 text-[13.5px]">
                      <span className="min-w-[54px] shrink-0 text-ink">
                        <Equation latex={v.symbol} display={false} />
                      </span>
                      <span className="text-ink-soft">{v.meaning}</span>
                    </li>
                  ))}
                </ul>
              )}
              {f.whenToUse && (
                <p className="mt-2.5 text-[14px] text-ink-faint">{f.whenToUse}</p>
              )}
              {f.page && <Cite pages={[f.page]} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />}
            </div>
          ))}
        </section>
      )}

      {note.figures.length > 0 && (
        <section>
          <Heading id="figures">The pictures</Heading>
          {note.figures.map((fig) => (
            <div key={fig.page} className="callout callout-figure">
              <Label>
                Figure &middot; slide {fig.page}
              </Label>
              <p className="mb-1 text-[15px] font-semibold text-ink">{fig.caption}</p>
              {fig.axes && (
                <p className="layer-formal text-[14px] text-ink-faint">
                  <strong className="font-medium">Axes.</strong> {fig.axes}
                </p>
              )}
              <p>{fig.whatItShows}</p>
              {fig.whatChangesIt && <p>{fig.whatChangesIt}</p>}
            </div>
          ))}
        </section>
      )}

      {note.sections.length > 0 && (
        <section>
          {note.sections.map((s) => (
            <div key={s.heading} className={s.mustKnow ? "" : "layer-optional"}>
              <Heading id={`s-${s.heading.replace(/\W+/g, "-").toLowerCase()}`}>
                {s.heading}
                <Cite pages={s.pages} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />
              </Heading>
              <Layers explain={s.explain} />
            </div>
          ))}
        </section>
      )}

      {note.examples.length > 0 && (
        <section>
          <Heading id="examples">What happened when he ran it</Heading>
          {note.examples.map((e, i) => (
            <div key={i} className="callout callout-example">
              <p className="mt-0">{e.setup}</p>
              <ol className="mt-3 space-y-1.5 pl-5 text-[15px]">
                {e.steps.map((step, j) => (
                  <li key={j}>{step}</li>
                ))}
              </ol>
              <p className="mt-3 rounded-lg bg-surface-2 px-3.5 py-2.5 text-[14px] tabular-nums text-ink">
                {e.answer}
              </p>
              {/* The point is why the professor chose this example, which is
                  usually the part a student skims past and the exam tests. */}
              {e.point && <p className="mt-3 font-medium text-ink">{e.point}</p>}
              <Cite pages={e.pages} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />
            </div>
          ))}
        </section>
      )}

      {note.traps.length > 0 && (
        <section>
          <Heading id="traps">Where marks go</Heading>
          {note.traps.map((t, i) => (
            <div key={i} className="callout callout-trap">
              <Label>Trap</Label>
              <p className="mt-0 font-medium">{t.trap}</p>
              <p className="layer-formal">{t.why}</p>
              <p>
                <strong>{t.correction}</strong>
                <Cite pages={t.pages} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />
              </p>
            </div>
          ))}
        </section>
      )}

      <section>
        <Heading id="study">Before the exam</Heading>
        {(
          [
            ["Know cold", note.studyGuide.mustKnow],
            ["Likely tested", note.studyGuide.likelyTested],
            ["Assumed from earlier", note.studyGuide.prerequisites],
          ] as const
        ).map(([heading, items]) =>
          items.length ? (
            <div key={heading} className={heading === "Know cold" ? "" : "layer-optional"}>
              <h3 className="mt-6 text-[15px] font-semibold text-ink">{heading}</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null
        )}
      </section>
    </div>
  );
}
