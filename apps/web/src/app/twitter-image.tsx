/**
 * The Twitter/X card.
 *
 * Identical to the Open Graph card. Kept as a re-export rather than letting X
 * fall back to the OG tags, because the fallback is only reliable when the
 * `twitter:` tags are absent entirely, and `layout.tsx` sets a `summary_large_image`
 * card, which then wants an image of its own.
 */
export { default, alt, size, contentType } from "./opengraph-image";
