/**
 * Three isometric line drawings.
 *
 * Straight theft from Linear, and the most stealable thing on their page: a
 * row of columns split by hairlines, each carrying a wireframe drawing, a
 * `FIG` number, a two-word title and one sentence. No cards, no icons, no
 * screenshots.
 *
 * Why it works, and why it suits Syla specifically: an icon says a category and
 * a screenshot says a feature, but a wireframe says *mechanism*. All three of
 * these steps are mechanisms a student is right to be suspicious of. How are
 * you in my Canvas? What did you do to my files? How does my assistant reach
 * it? Drawing the shape of each answers the suspicion faster than the paragraph
 * underneath does.
 *
 * Everything is `currentColor` at varying opacity, so the drawings invert with
 * the theme for free and no hex appears in this file.
 *
 * ── On the opacities ────────────────────────────────────────────────────────
 *
 * They were roughly 0.6x these values, spanning 0.22 to 0.75, and at that range
 * the drawings did not survive being looked at: the faintest strokes vanished
 * outright and the strongest read as a smudge, so three explanations of
 * mechanism landed as decoration. A drawing that argues has to be visible
 * enough to be read as an argument.
 *
 * The *relative* ordering is the part that carries meaning and it is unchanged.
 * Within each drawing the thing being claimed is the darkest stroke — the
 * session dot, the lifted passage, the Brain — and context recedes behind it.
 */

/** Half-width and half-height of the isometric rhombus these are built from. */
const A = 62;
const B = 34;

/** The top face of a box centred at (cx, cy). */
function plate(cx: number, cy: number, a = A, b = B) {
  return `${cx},${cy - b} ${cx + a},${cy} ${cx},${cy + b} ${cx - a},${cy}`;
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 240 210" className="h-auto w-full max-w-[240px]" aria-hidden>
      <g fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
        {children}
      </g>
    </svg>
  );
}

/**
 * Connect. A tab you already have open, and the course material under it.
 *
 * The gap between the two plates is the drawing's whole argument: nothing
 * passes but a read, and the session never leaves the plane it started on.
 */
export function FigConnect() {
  return (
    <Frame>
      {/* the browser tab, above */}
      <polygon points={plate(120, 66)} strokeWidth="1.3" opacity="0.78" />
      <polyline points="88,66 120,50 152,66" strokeWidth="1.15" opacity="0.72" />

      {/* the read, downward and dotted: nothing is written back */}
      <line
        x1="120"
        y1="82"
        x2="120"
        y2="126"
        strokeWidth="1.3"
        strokeDasharray="3 5"
        opacity="0.72"
      />
      <polyline points="114,118 120,126 126,118" strokeWidth="1.3" opacity="0.72" />

      {/* Canvas, below */}
      <polygon points={plate(120, 146)} strokeWidth="1.3" opacity="0.78" />
      <polygon points={plate(120, 146, 40, 22)} strokeWidth="1.15" opacity="0.36" />

      {/* the session, already yours */}
      <circle cx="120" cy="66" r="4" strokeWidth="1.4" opacity="0.92" />
    </Frame>
  );
}

/**
 * Ground. One document becoming a stack of citable passages.
 *
 * The lifted top plate is the chunk being pulled out and pointed at, which is
 * the difference between a search index and a citation.
 */
export function FigGround() {
  return (
    <Frame>
      {/* the lifted passage */}
      <polygon points={plate(120, 52, 50, 27)} strokeWidth="1.4" opacity="0.92" />
      <line x1="120" y1="79" x2="120" y2="104" strokeWidth="1.15" strokeDasharray="3 4" opacity="0.78" />

      {/* the deck it came out of */}
      {[112, 128, 144, 160].map((cy, i) => (
        <polygon
          key={cy}
          points={plate(120, cy)}
          strokeWidth="1.3"
          opacity={0.64 - i * 0.09}
        />
      ))}
      {/* the near edge, so the stack reads as solid rather than as four rings */}
      <line x1="58" y1="112" x2="58" y2="160" strokeWidth="1.15" opacity="0.36" />
      <line x1="182" y1="112" x2="182" y2="160" strokeWidth="1.15" opacity="0.36" />
    </Frame>
  );
}

/**
 * Ask. One Brain, and whichever assistant the student prefers.
 *
 * Two satellites rather than one, because model portability is a load-bearing
 * claim (`PRODUCT.md` §31) and a drawing with a single satellite quietly says
 * the opposite.
 */
export function FigAsk() {
  const cx = 120;
  const cy = 118;
  const h = 26;
  return (
    <Frame>
      {/* the Brain */}
      <polygon points={plate(cx, cy, 44, 24)} strokeWidth="1.4" opacity="0.92" />
      <polyline
        points={`${cx - 44},${cy} ${cx - 44},${cy + h} ${cx},${cy + 24 + h} ${cx + 44},${cy + h} ${cx + 44},${cy}`}
        strokeWidth="1.3"
        opacity="0.72"
      />
      <line x1={cx} y1={cy + 24} x2={cx} y2={cy + 24 + h} strokeWidth="1.15" opacity="0.78" />

      {/* two assistants, reaching in */}
      <polygon points={plate(46, 62, 26, 14)} strokeWidth="1.3" opacity="0.66" />
      <polygon points={plate(194, 62, 26, 14)} strokeWidth="1.3" opacity="0.66" />
      <line x1="62" y1="72" x2="98" y2="104" strokeWidth="1.15" strokeDasharray="3 4" opacity="0.62" />
      <line x1="178" y1="72" x2="142" y2="104" strokeWidth="1.15" strokeDasharray="3 4" opacity="0.62" />
    </Frame>
  );
}

export function Figure({
  n,
  title,
  drawing,
  children,
}: {
  n: string;
  title: string;
  drawing: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="px-0 pb-8 pt-8 md:px-9 md:py-2 md:first:pl-0 md:last:pr-0">
      <p className="label-fig">{n}</p>
      <div className="my-8 flex h-[160px] items-center justify-center text-ink sm:h-[190px]">
        {drawing}
      </div>
      <h3 className="text-[16px] font-medium tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-2 max-w-[30ch] text-[14px] leading-relaxed text-ink-soft">{children}</p>
    </div>
  );
}
