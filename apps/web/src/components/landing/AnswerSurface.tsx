import { FileText } from "lucide-react";

/**
 * The hero artifact: an answer, and the slide it came from, open at the page.
 *
 * Three layers rather than one window, which is the composition both references
 * use and neither of them uses by accident. A single flat rectangle is a
 * screenshot; overlapping planes at different depths read as a product with
 * parts, and they let one image carry a sequence instead of a state. Here the
 * sequence is the entire pitch: a question, an answer that cites a slide, and
 * the slide itself.
 *
 *   back    the raw deck, tilted, mostly hidden. What a student has today.
 *   middle  the conversation. What they already do.
 *   front   the deck open at page 13. What Syla adds.
 *
 * The front layer deliberately overlaps the citation chips it resolves, so the
 * eye travels chip to slide without a caption explaining that it should.
 *
 * Rendered rather than screenshotted, for three reasons that have all bitten
 * this repo: it stays sharp at any density, it stays legible when a phone
 * shrinks it, and it cannot go stale the week ChatGPT restyles its interface.
 * The cost is that the slide has to be drawn, which is the SVG below.
 */

/**
 * Slide 13 of a real deck, redrawn.
 *
 * The substitution/income decomposition, which is the single most reliably
 * confusing hour of an intro micro course and therefore a fair example of what
 * a student is actually asking about at 1am. Drawn in the course palette rather
 * than the brand navy: this is a professor's slide, not a Syla surface, and
 * making it look like ours would misrepresent what is being cited.
 */
function Slide({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      viewBox="0 0 420 300"
      className="h-auto w-full"
      role="img"
      aria-label="Lecture slide: substitution and income effects on an indifference curve diagram"
    >
      <g stroke="var(--color-ink-faint)" strokeWidth="1.1" strokeLinecap="round">
        <path d="M52 34 L52 250" />
        <path d="M52 250 L392 250" />
      </g>
      <text x="30" y="40" fontSize="10" fill="var(--color-ink-faint)" fontFamily="var(--font-mono)">Y</text>
      <text x="392" y="268" fontSize="10" fill="var(--color-ink-faint)" fontFamily="var(--font-mono)">X</text>

      {/* budget lines: original, steeper new price, and the compensated one */}
      <path d="M52 62 L300 250" stroke="var(--color-ink-soft)" strokeWidth="1.4" fill="none" />
      <path d="M52 62 L188 250" stroke="var(--color-ink-soft)" strokeWidth="1.4" fill="none" />
      <path
        d="M52 128 L246 250"
        stroke="var(--color-ink-faint)"
        strokeWidth="1.2"
        strokeDasharray="4 4"
        fill="none"
      />

      <path d="M92 244 C 150 176, 196 140, 288 122" stroke="var(--color-sky-deep)" strokeWidth="1.8" fill="none" />
      <path d="M74 218 C 122 158, 158 128, 232 112" stroke="var(--color-cyan-deep)" strokeWidth="1.8" fill="none" />

      <g>
        <circle cx="214" cy="153" r="3.6" fill="var(--color-ink)" />
        <text x="222" y="150" fontSize="10.5" fill="var(--color-ink)" fontFamily="var(--font-mono)">A</text>
        <circle cx="150" cy="177" r="3.6" fill="var(--color-ink)" />
        <text x="130" y="174" fontSize="10.5" fill="var(--color-ink)" fontFamily="var(--font-mono)">B</text>
        <circle cx="126" cy="199" r="3.6" fill="var(--color-ink)" />
        <text x="106" y="197" fontSize="10.5" fill="var(--color-ink)" fontFamily="var(--font-mono)">C</text>
      </g>

      <g stroke="var(--color-accent)" strokeWidth="1.1" fill="none">
        <path d="M208 163 C 190 176, 172 180, 158 179" markerEnd="url(#tip)" />
        <path d="M144 187 C 138 193, 134 195, 130 196" markerEnd="url(#tip)" />
      </g>
      <defs>
        <marker id="tip" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M0 1 L6 4 L0 7 z" fill="var(--color-accent)" />
        </marker>
      </defs>

      {!compact && (
        <>
          <text x="176" y="212" fontSize="9.5" fill="var(--color-accent)" fontFamily="var(--font-mono)">
            A→B substitution
          </text>
          <text x="176" y="226" fontSize="9.5" fill="var(--color-ink-faint)" fontFamily="var(--font-mono)">
            B→C income
          </text>
        </>
      )}
    </svg>
  );
}

function Chip({ page, active = false }: { page: string; active?: boolean }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 " +
        (active ? "border-accent/35 bg-accent-soft" : "border-line bg-canvas")
      }
    >
      <FileText size={11} className={active ? "shrink-0 text-accent-ink" : "shrink-0 text-accent"} />
      <span className="truncate text-[11.5px] text-ink-soft">
        9. Substitution and Income Effects.pdf
      </span>
      <span className={active ? "label-mono text-accent-ink" : "label-mono"}>{page}</span>
    </span>
  );
}

/** The conversation. The thing a student already does every day. */
function Conversation() {
  return (
    <div className="card overflow-hidden shadow-[var(--shadow-lift),inset_0_1px_0_var(--color-line-soft)]">
      <div className="flex items-center gap-2 border-b border-[var(--color-line-soft)] px-4 py-2.5">
        <span className="h-2 w-2 rounded-full bg-[var(--color-line)]" />
        <span className="h-2 w-2 rounded-full bg-[var(--color-line)]" />
        <span className="h-2 w-2 rounded-full bg-[var(--color-line)]" />
        <span className="label-mono ml-1.5 text-[10px]">chatgpt.com</span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="text-[10.5px] font-medium text-accent-ink">Syla · ECON 101</span>
        </span>
      </div>

      <div className="space-y-4 px-5 py-5">
        <div className="flex justify-end">
          <p className="max-w-[85%] rounded-2xl bg-surface-2 px-3.5 py-2 text-[13px] leading-relaxed text-ink">
            wait what did he say about the substitution effect
          </p>
        </div>

        <div className="space-y-2.5">
          <p className="text-[13px] leading-relaxed text-ink">
            Your lecture defines it as the change in consumption from a price change{" "}
            <span className="italic">holding utility constant</span>. You slide along the same
            indifference curve to the new price ratio.
          </p>
          <p className="text-[13px] leading-relaxed text-ink-soft">
            Your professor works the Giffen case on the next slide, where the income effect is
            large enough to reverse the sign.
          </p>

          {/* Left-aligned and low, so the layer above lands beside them. */}
          <div className="flex flex-col items-start gap-1.5 pt-1">
            <Chip page="p13" active />
            <Chip page="p8" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The deck, open at the cited page. The layer that is only true with Syla. */
function Deck() {
  return (
    <div className="card overflow-hidden shadow-[var(--shadow-lift),inset_0_1px_0_var(--color-line-soft)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-line-soft)] bg-sidebar px-3.5 py-2">
        <span className="truncate text-[11px] text-ink-soft">
          9. Substitution and Income Effects.pdf
        </span>
        <span className="label-mono shrink-0 text-[10px]">13 / 28</span>
      </div>
      <div className="p-3">
        <p className="mb-1 text-[11px] font-medium text-ink">Decomposing a price change</p>
        <Slide />
      </div>
    </div>
  );
}

export function AnswerSurface() {
  return (
    <>
      {/* ── Narrow: the same three things, stacked and legible ────────────────
          A layered collage needs width to stay readable. Below `lg` the layers
          would overlap into mush, so they become a column: what you asked, and
          what it opened. */}
      <div className="space-y-4 lg:hidden" data-hero-artifact>
        <Conversation />
        <div className="mx-auto w-[86%]">
          <Deck />
        </div>
      </div>

      {/* ── Wide: three planes ───────────────────────────────────────────────
          Sized as percentages of a fixed-ratio field so the composition holds
          at every width instead of being tuned to one. */}
      <div
        data-hero-artifact
        className="relative hidden lg:block"
        style={{ aspectRatio: "10 / 9" }}
      >
        {/* Back: the raw deck a student has today, tilted and running out of
            frame. This is the only layer allowed past the edge, because it is
            the only one carrying no information: it is texture that says "there
            is more of this", and cropping it costs nothing.

            No `opacity` on it. It used to sit at 70%, which reads as "behind" on
            paper and as "gone" on a near-black ground: the card fell back toward
            the canvas it was meant to sit on, and its label, already the faintest
            ink, went with it. Unreadable type is worse than either a legible
            layer or no layer.

            Nothing is lost by dropping it. The tilt, the crop, the smaller
            scale, and the conversation painting over it — this element is first
            in the DOM — already say "back" without dimming anything. */}
        <div aria-hidden className="absolute -right-[4%] top-0 w-[34%] rotate-[4deg]">
          <div className="card overflow-hidden p-2.5">
            <p className="mb-1 text-[10px] font-medium text-ink-faint">Lecture 9</p>
            <Slide compact />
          </div>
        </div>

        {/* Middle: the conversation. */}
        <div className="absolute left-0 top-[8%] w-[72%]">
          <Conversation />
        </div>

        {/* Front: the deck, open at 13.
            Held inside the field, and held clear of the citation chips to its
            left. It overlapped them in the first pass and cropped the page
            numbers off the end, which is the one detail in this entire image
            that cannot be lost: the filename proves a real file, the page
            number proves the citation. */}
        <div className="absolute bottom-0 right-[2%] w-[46%]">
          <Deck />
        </div>
      </div>
    </>
  );
}
