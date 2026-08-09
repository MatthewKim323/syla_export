import { Equation } from "@/components/note/Math";

/**
 * A lecture note, as the reader actually renders one.
 *
 * The prettiest surface Syla owns and, until now, the one nobody outside the
 * product had ever seen, it sits behind auth, behind a connected Canvas, and
 * behind a generated note.
 *
 * Built from the same primitives as the real thing rather than restyled for
 * marketing: `.callout` and its variants, `.cite`, `.eq`, the `#` gutter
 * marker, and the serif heading treatment all come from `globals.css` and
 * `components/note/NoteReader.tsx`. The equation is rendered by the same KaTeX
 * call the product uses. That constraint is the point, if this drifts from the
 * reader, the page is advertising a thing that does not exist, and the first
 * student to sign up finds out.
 *
 * The trap callout earns its place at the bottom. `docs/NOTES.md` treats it as
 * the highest-value content in a note and the part least recoverable from the
 * slides, since a deck almost never says "this is where people lose marks".
 * That makes it the clearest single answer to "why not just read the slides".
 */

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="relative mt-9 flex items-baseline first:mt-0">
      <span
        aria-hidden
        className="absolute -left-6 select-none font-mono text-[13px] text-ink-faint opacity-40"
      >
        #
      </span>
      <span className="display text-[22px] text-ink">{children}</span>
    </h3>
  );
}

export function NoteSurface() {
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line-soft)] px-6 py-3.5">
        <span className="label-mono">ECON 101 · Lecture 9</span>
        <span className="label-mono">Written by Syla · 2 min after the deck appeared</span>
      </div>

      <div className="note-prose px-6 py-8 pl-12 sm:px-10 sm:pl-16">
        <p className="display mb-1 text-[27px] leading-tight text-ink">
          Substitution and Income Effects
        </p>
        <p className="mt-0 text-[16.5px] leading-relaxed text-ink-soft">
          A price change moves you for two separate reasons, and the exam wants them
          separated.
        </p>

        <Heading>The ideas</Heading>

        <div className="callout callout-concept">
          <h4 className="mb-1 flex items-baseline text-[15.5px] font-semibold text-ink">
            Substitution effect
            <span className="cite">p13</span>
          </h4>
          <p>
            The part of the change that happens because the price{" "}
            <em>ratio</em> moved, holding your wellbeing fixed. You slide along the same
            indifference curve until it is tangent to the new slope.
          </p>
          <p className="border-l-2 border-line pl-3.5 text-[15px]">
            The change in the Hicksian demand <em>h(p, u)</em> at constant utility. Always
            weakly negative in its own price.
          </p>
        </div>

        <div className="callout callout-formula">
          <span className="label-mono mb-2 block">Formula · Slutsky equation</span>
          <Equation latex="\frac{\partial x_i}{\partial p_j} = \frac{\partial h_i}{\partial p_j} - x_j\,\frac{\partial x_i}{\partial m}" />
          <p>
            The total effect splits into the substitution term and the income term. This is
            the decomposition the whole lecture is building toward.
          </p>
          <ul className="mt-3 grid list-none gap-1.5 p-0">
            <li className="flex items-baseline gap-3 text-[13.5px]">
              <span className="min-w-[54px] shrink-0 text-ink">
                <Equation latex="h_i" display={false} />
              </span>
              <span className="text-ink-soft">compensated (Hicksian) demand</span>
            </li>
            <li className="flex items-baseline gap-3 text-[13.5px]">
              <span className="min-w-[54px] shrink-0 text-ink">
                <Equation latex="m" display={false} />
              </span>
              <span className="text-ink-soft">income</span>
            </li>
          </ul>
          <span className="cite">p14</span>
        </div>

        <Heading>Where people lose marks</Heading>

        <div className="callout callout-trap">
          <span className="label-mono mb-2 block">Trap</span>
          <p className="text-ink">
            Giffen and inferior are not the same claim. Every Giffen good is inferior; almost
            no inferior good is Giffen.
          </p>
          <p>
            An inferior good only needs the income effect to point the wrong way. A Giffen
            good needs it to point the wrong way{" "}
            <em>and</em> to be larger than the substitution effect, which is why he spent
            four slides on it and why the exam asks for the sign of the total effect rather
            than the label.
            <span className="cite">p18–19</span>
          </p>
        </div>
      </div>
    </div>
  );
}
