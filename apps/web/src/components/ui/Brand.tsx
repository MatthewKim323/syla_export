/**
 * The lockup, in whichever cut the current theme needs.
 *
 * Both use `<picture>` with a `prefers-color-scheme` source rather than two
 * images toggled by a class. The browser picks before first paint, so there is
 * no flash of the wrong cut and no JavaScript involved — which matters because
 * the rail's mark is the first thing on screen.
 *
 * The dark cut of the mark is derived rather than drawn: measured on the source
 * art the cube averages 40/255 luminance against a 25/255 canvas, so as drawn
 * it is a black shape on a black field. See brand/build-icons.mjs.
 */

/**
 * The bare mark. Not currently rendered anywhere: the rail shows the drawn
 * lockup, and every icon context uses the square app icon, which carries its
 * own ground. Kept because the mark alone is the right cut for a narrow rail
 * if the sidebar ever collapses to icons.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function Mark({
  size = 26,
  className = "",
  priority = false,
}: {
  size?: number;
  className?: string;
  /** Set on the rail's mark, which is above the fold on every route. */
  priority?: boolean;
}) {
  // Deliberately a plain <picture>, not next/image. next/image cannot express
  // an art-directed source swap, and at 26px the optimiser has nothing to win.
  return (
    <picture className={`block ${className}`}>
      <source srcSet="/icon-64-dark.png" media="(prefers-color-scheme: dark)" />
      <img
        src="/icon-64.png"
        alt=""
        width={size}
        height={size}
        className="shrink-0"
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
      />
    </picture>
  );
}

/**
 * The lockup.
 *
 * Two `<img>` elements switched by CSS rather than one `<picture>` with a
 * `prefers-color-scheme` source. `<picture>` only ever consults the operating
 * system, and this app also lets a student override the theme by hand, so on a
 * light OS with dark chosen the browser served the light cut onto a near-black
 * ground: the mark is a black shape on a black field and the lettering is
 * unreadable. The `cut-light` / `cut-dark` rules in globals.css follow the same
 * system-then-override order as the colour tokens, so all four combinations are
 * right and the choice is still made before first paint.
 */
export function Wordmark({
  height = 34,
  className = "",
}: {
  height?: number;
  className?: string;
}) {
  const shared = "w-auto";
  return (
    <span className={`block ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/wordmark-light@2x.png"
        alt="Syla"
        style={{ height }}
        className={`cut-light ${shared}`}
        fetchPriority="high"
        decoding="async"
      />
      {/* Empty alt: the light cut above already names the brand, and two images
          with the same alt announces "Syla Syla" to a screen reader. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/wordmark-dark@2x.png"
        alt=""
        style={{ height }}
        className={`cut-dark ${shared}`}
        decoding="async"
      />
    </span>
  );
}
