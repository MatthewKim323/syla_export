"use client";

import type { Explained, LectureNote } from "@syla/core";
import { Equation } from "./Math";
import { RichText } from "./RichText";
import { useSlideViewer } from "./SlideViewer";

/**
 * Renders a lecture note.
 *
 * This was a stack of bordered cards, each holding one dense paragraph, and it
 * looked exactly like what it was: a generated document wearing a design
 * system. Cards say "these are peer objects in a list". A note is not a list of
 * objects, it is a document, and the way you read one is by scanning for the
 * thing you forgot.
 *
 * So the chrome is gone. Hierarchy comes from weight, indentation and space,
 * the way it does in Granola, in Notion, and in the notes a student actually
 * writes. The only things that keep a visual frame are the two that genuinely
 * are different in kind: an equation, and a warning.
 *
 * Every layer still ships into the DOM and CSS decides what shows, so changing
 * a preference is a class swap rather than a regeneration. See globals.css
 * `.note-layers` and docs/NOTES.md.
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
        onClick={() =>
          viewer.open({ artifactId, page: first, title: deckTitle ?? "Slides", sourceUrl: url })
        }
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
 * A takeaway line, then its bullets.
 *
 * The lead is set at reading weight and the bullets sit under it, which is the
 * shape of every note anyone has ever written by hand: the thing, then why.
 */
function Body({ explain }: { explain: Explained }) {
  return (
    <>
      <p className="note-lead">
        <RichText>{explain.plain}</RichText>
      </p>
      {explain.points.length > 0 && (
        <ul className="note-points">
          {explain.points.map((point, i) => (
            <li key={i}>
              <RichText>{point}</RichText>
            </li>
          ))}
        </ul>
      )}
      {explain.formal && (
        <p className="layer-formal note-formal">
          <RichText>{explain.formal}</RichText>
        </p>
      )}
    </>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-14 first:mt-10">
      <h2 id={id} className="note-h2">
        {title}
      </h2>
      {children}
    </section>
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
  deckId?: string | null;
  deckTitle?: string;
}) {
  const cite = (pages: number[]) => (
    <Cite pages={pages} url={deckUrl} artifactId={deckId} deckTitle={deckTitle} />
  );

  return (
    <div className="note-prose">
      <p className="note-oneline">
        <RichText>{note.oneLine}</RichText>
      </p>

      {note.arc.length > 0 && (
        <ol className="note-arc">
          {note.arc.map((step, i) => (
            <li key={i} className={`note-step ${step.mustKnow ? "" : "layer-optional"}`}>
              {/* The number is not decoration. It is the claim the section makes:
                  that this comes after that one, and that reading them out of
                  order will not work. */}
              <span className="note-step-n" aria-hidden>
                {i + 1}
              </span>
              <div className="note-step-body">
                {/* Why this step follows the last. The slides never say this,
                    which is exactly why it is the most valuable line here. */}
                {step.why && <p className="note-why">{step.why}</p>}
                <h3 id={`step-${i + 1}`} className="note-step-head">
                  <RichText>{step.heading}</RichText>
                  {cite(step.pages)}
                </h3>
                <p className="note-lead">
                  <RichText>{step.lead}</RichText>
                </p>
                {step.points.length > 0 && (
                  <ul className="note-points">
                    {step.points.map((point, j) => (
                      <li key={j}>
                        <RichText>{point}</RichText>
                      </li>
                    ))}
                  </ul>
                )}
                {step.formula && (
                  <>
                    <Equation latex={step.formula.latex} />
                    {step.formula.variables.length > 0 && (
                      <dl className="note-vars">
                        {step.formula.variables.map((v) => (
                          <div key={v.symbol}>
                            <dt>
                              <Equation latex={v.symbol} display={false} />
                            </dt>
                            <dd>{v.meaning}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {note.concepts.length > 0 && (

        <Section id="concepts" title="Other ideas">
          {note.concepts.map((c) => (
            <div key={c.name} className={`note-entry ${c.mustKnow ? "" : "layer-optional"}`}>
              <h3 className="note-term">
                {c.name}
                {cite(c.pages)}
              </h3>
              <Body explain={c.explain} />
            </div>
          ))}
        </Section>
      )}

      {note.formulas.length > 0 && (
        <Section id="formulas" title="Formulas at a glance">
          {note.formulas.map((f) => (
            <div key={f.name} className={`note-entry ${f.mustKnow ? "" : "layer-optional"}`}>
              <h3 className="note-term">
                {f.name}
                {f.page ? cite([f.page]) : null}
              </h3>
              {/* The equation keeps a frame. It is genuinely a different kind of
                  object from a sentence, and letting it sit flush in the text
                  column makes the whole page harder to scan, not easier. */}
              <Equation latex={f.latex} />
              <Body explain={f.explain} />
              {f.variables.length > 0 && (
                <dl className="note-vars">
                  {f.variables.map((v) => (
                    <div key={v.symbol}>
                      <dt>
                        <Equation latex={v.symbol} display={false} />
                      </dt>
                      <dd>{v.meaning}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          ))}
        </Section>
      )}

      {note.figures.length > 0 && (
        <Section id="figures" title="The pictures">
          {note.figures.map((fig) => (
            <div key={fig.page} className="note-entry">
              <h3 className="note-term">
                {fig.caption}
                {cite([fig.page])}
              </h3>
              <p className="note-lead">
                <RichText>{fig.whatItShows}</RichText>
              </p>
              {fig.axes && (
                <p className="layer-formal note-formal">
                  <span className="text-ink">Axes.</span> {fig.axes}
                </p>
              )}
            </div>
          ))}
        </Section>
      )}

      {note.sections.length > 0 &&
        note.sections.map((s) => (
          <Section
            key={s.heading}
            id={`s-${s.heading.replace(/\W+/g, "-").toLowerCase()}`}
            title={s.heading}
          >
            <div className={s.mustKnow ? "" : "layer-optional"}>
              <Body explain={s.explain} />
            </div>
          </Section>
        ))}

      {note.examples.length > 0 && (
        <Section id="examples" title="Worked through">
          {note.examples.map((e, i) => (
            <div key={i} className="note-entry">
              <p className="note-lead">
                <RichText>{e.setup}</RichText>
                {cite(e.pages)}
              </p>
              {e.steps.length > 0 && (
                <ol className="note-steps">
                  {e.steps.map((step, j) => (
                    <li key={j}>
                      <RichText>{step}</RichText>
                    </li>
                  ))}
                </ol>
              )}
              <p className="note-answer">
                <RichText>{e.answer}</RichText>
              </p>
              {/* Why the professor chose this example is usually the part a
                  student skims and the exam tests, so it is set apart. */}
              {e.point && (
                <p className="note-point">
                  <RichText>{e.point}</RichText>
                </p>
              )}
            </div>
          ))}
        </Section>
      )}

      {note.traps.length > 0 && (
        <Section id="traps" title="Where marks go">
          {note.traps.map((t, i) => (
            <div key={i} className="note-trap">
              <p className="note-trap-head">
                <RichText>{t.trap}</RichText>
                {cite(t.pages)}
              </p>
              <p className="layer-formal note-trap-why">
                <RichText>{t.why}</RichText>
              </p>
              <p className="note-trap-fix">
                <RichText>{t.correction}</RichText>
              </p>
            </div>
          ))}
        </Section>
      )}

      <Section id="study" title="Before the exam">
        {(
          [
            ["Know cold", note.studyGuide.mustKnow, false],
            ["Likely tested", note.studyGuide.likelyTested, false],
            ["Assumed from earlier", note.studyGuide.prerequisites, true],
          ] as const
        ).map(([heading, items, optional]) =>
          items.length ? (
            <div key={heading} className={`note-entry ${optional ? "layer-optional" : ""}`}>
              <h3 className="note-term">{heading}</h3>
              <ul className="note-points">
                {items.map((item) => (
                  <li key={item}>
                    <RichText>{item}</RichText>
                  </li>
                ))}
              </ul>
            </div>
          ) : null
        )}
      </Section>
    </div>
  );
}
