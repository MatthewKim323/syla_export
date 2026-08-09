import {
  Bell,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Captions,
  Layers,
  ScrollText,
} from "lucide-react";

/**
 * Scattered sources becoming one Classroom Brain.
 *
 * `docs/PRODUCT.md` §8 is built on this metaphor and it had never been drawn.
 * The Brain is the load-bearing idea of the whole product: not a folder of
 * documents, but a structured understanding of one course that an assistant can
 * query. A bulleted list of the file types Syla reads communicates none of
 * that. A convergence does, because the point is the collapse from many things
 * to one.
 *
 * The eight sources are the real ones. Every kind here is a member of
 * `ArtifactKind` in `packages/core/src/syla.ts` and is genuinely ingested,
 * including the two that look like padding: captions come from the Plus
 * pipeline (`PRODUCT.md` §8.2), and a dataset is described from a truncated
 * head rather than embedded (`packages/core/src/dataset.ts`). Inventing a
 * source we do not read would make this a diagram of a roadmap.
 *
 * Motion lives in `Motion.tsx`, scrubbed against the scrollbar. It is the one
 * scroll-linked animation on the page, because it is the one thing here that is
 * a process rather than a state: an entrance can show the result, but only a
 * scrub can show the collapse happening.
 *
 * The resting state (every source in place, nothing merged) is what renders
 * without JavaScript and under reduced motion, and it still reads correctly.
 * A convergence whose resting state is the finished pile would say the opposite
 * of what it means.
 */

interface Source {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  meta: string;
  /** Percentage position of the chip's centre within the field. */
  x: number;
  y: number;
}

const SOURCES: Source[] = [
  { icon: ScrollText, label: "Syllabus", meta: "grading, policies", x: 13, y: 20 },
  { icon: FileText, label: "9. Substitution and Income Effects", meta: "28 slides", x: 8, y: 52 },
  { icon: Bell, label: "Announcement", meta: "Jul 29", x: 15, y: 82 },
  { icon: ClipboardList, label: "Problem Set 4", meta: "due Tue", x: 86, y: 20 },
  { icon: GraduationCap, label: "Midterm 2019", meta: "with solutions", x: 91, y: 52 },
  { icon: FileSpreadsheet, label: "gapminder.csv", meta: "8 columns", x: 84, y: 82 },
  { icon: Captions, label: "Lecture 12 captions", meta: "52 min", x: 40, y: 9 },
  { icon: Layers, label: "Module · Week 6", meta: "ordering", x: 61, y: 91 },
];

/** One source, in the card the two layouts share. */
function SourceChip({ source }: { source: Source }) {
  const Icon = source.icon;
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-card px-3 py-2.5 shadow-[var(--shadow-card)]">
      <Icon size={14} className="shrink-0 text-ink-faint" />
      <span className="min-w-0">
        <span className="block truncate text-[12px] leading-tight text-ink">{source.label}</span>
        <span className="block truncate text-[10.5px] leading-tight text-ink-quiet">
          {source.meta}
        </span>
      </span>
    </div>
  );
}

/** The Brain, in the card the two layouts share. */
function Core() {
  return (
    <div className="relative">
      <div
        aria-hidden
        className="absolute -inset-10 -z-10 rounded-full opacity-70 blur-2xl"
        style={{
          background:
            "radial-gradient(circle, color-mix(in srgb, var(--color-accent) 22%, transparent), transparent 70%)",
        }}
      />
      <div className="card px-6 py-5 text-center shadow-[var(--shadow-lift)]">
        <div className="label-fig mb-2">Classroom Brain</div>
        <div className="display text-[24px] leading-none text-ink sm:text-[28px]">ECON 101</div>
        <div className="mt-3 flex items-center justify-center gap-3 font-mono text-[11px] tabular-nums text-ink-soft">
          <span>345 files</span>
          <span className="text-ink-quiet">·</span>
          <span>4,673 passages</span>
        </div>
      </div>
    </div>
  );
}

/**
 * The narrow layout.
 *
 * A radial field cannot survive a phone. At 390px the field is 342 by 192, the
 * chips are wider than a third of it, and all eight stack underneath the Brain
 * card: the section whose entire subject is the sources rendered as a card with
 * nothing around it, on the device most of this traffic arrives on.
 *
 * So narrow screens get the same argument as a column instead of a collapse:
 * the sources listed, then the merge, then the Brain. It reads top to bottom
 * and needs no animation to make its point.
 */
function Stacked() {
  return (
    <div className="mx-auto w-full max-w-[26rem] md:hidden">
      <div className="grid grid-cols-2 gap-2">
        {SOURCES.map((s) => (
          <SourceChip key={s.label} source={s} />
        ))}
      </div>

      {/* The merge, as a funnel rather than eight lines that would not resolve
          at this width. */}
      <svg viewBox="0 0 200 44" className="mt-3 h-11 w-full text-ink-faint" aria-hidden>
        <defs>
          <linearGradient id="funnel" gradientUnits="userSpaceOnUse" x1="100" y1="2" x2="100" y2="40">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.12" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <path
          d="M6 2 L100 40 M50 2 L100 40 M100 2 L100 40 M150 2 L100 40 M194 2 L100 40"
          stroke="url(#funnel)"
          strokeWidth="1.25"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      <div className="flex justify-center">
        <Core />
      </div>
    </div>
  );
}

export function BrainConvergence() {
  return (
    <>
      <Stacked />
      <RadialField />
    </>
  );
}

/**
 * The wide layout: sources arranged around the Brain, collapsing into it.
 *
 * `data-converge` lives only here, so the scrubbed timeline in `Motion.tsx`
 * never attaches to a hidden element and try to measure a zero-sized rect.
 */
function RadialField() {
  return (
    <div
      data-converge
      className="relative isolate mx-auto hidden w-full max-w-[64rem] md:block"
      style={{ aspectRatio: "16 / 9" }}
    >
      {/* Connectors, behind everything.

          They ramp from nearly nothing at the source to legible at the core,
          which is the whole subject of the artifact: eight things going one
          way. Drawn flat at `--color-line` they were a 1px line at 11% alpha
          spanning half the field, so at normal viewing distance this read as
          nine cards floating on a page and the convergence, which is the only
          idea here, was the one thing you could not see.

          `currentColor` rather than a named token, so the ramp inverts with the
          theme instead of needing a dark-mode value hardcoded next to it.

          `vectorEffect` is load-bearing: the stroke width is in device pixels
          rather than in the 0-100 user space this viewBox declares. Authored as
          a fraction of that space it resolved to about a fifth of a pixel and
          the connectors did not render at all. */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
        className="absolute inset-0 -z-10 h-full w-full text-ink-faint"
      >
        <defs>
          {SOURCES.map((s, i) => (
            <linearGradient
              key={s.label}
              id={`converge-${i}`}
              gradientUnits="userSpaceOnUse"
              x1={s.x}
              y1={s.y}
              x2={50}
              y2={50}
            >
              <stop offset="0" stopColor="currentColor" stopOpacity="0.1" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0.55" />
            </linearGradient>
          ))}
        </defs>
        {SOURCES.map((s, i) => (
          <line
            key={s.label}
            x1={s.x}
            y1={s.y}
            x2={50}
            y2={50}
            stroke={`url(#converge-${i})`}
            strokeWidth="1.25"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>

      {/* Positioning and animation are deliberately on different elements.
          GSAP writes an inline `transform`, and these chips are centred on
          their coordinate with a Tailwind translate, which is also a
          transform. One would silently overwrite the other and every chip would
          animate from a position half its own size off. The outer element owns
          placement, the inner one is the tween target. */}
      {SOURCES.map((s) => (
        <div
          key={s.label}
          className="absolute w-[168px] -translate-x-1/2 -translate-y-1/2 lg:w-[196px]"
          style={{ left: `${s.x}%`, top: `${s.y}%` }}
        >
          <div data-converge-source>
            <SourceChip source={s} />
          </div>
        </div>
      ))}

      {/* The Brain. Same split, for the same reason. */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div data-converge-core>
          <Core />
        </div>
      </div>
    </div>
  );
}
