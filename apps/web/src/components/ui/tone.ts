import type { Tone } from "@syla/core";

/**
 * How a tone looks in this app.
 *
 * Core names the tone and refuses to know what it looks like, because the same
 * states are also rendered by the extension against ChatGPT's palette. This
 * file is the web app's half of that contract.
 *
 * **Six names, four treatments.** `info` and `good` share one, and so do the
 * two calm states, because the palette is deliberately monochrome and six
 * distinguishable pale blues do not exist. That is not a limitation to work
 * around: in this system the *label* carries the state and the tone carries the
 * temperature, of which there are genuinely four. Fine, working, careful,
 * wrong. Keeping six names in core means a future surface with more room can
 * split them without a migration through every call site.
 *
 * Amber and red are the only places the palette leaves the blue family, for the
 * same reason `.callout-trap` does: "you will lose marks here" and "this is
 * broken" must not look like every other row.
 */
export const TONE_CHIP: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-faint",
  info: "bg-accent-soft text-accent-ink",
  good: "bg-accent-soft text-accent-ink",
  working: "bg-cyan text-ink",
  warn: "bg-amber-100 text-amber-900",
  bad: "bg-red-100 text-red-800",
};

/** The same states as a 6px dot, for rows too dense to carry a chip. */
export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-ink-faint",
  info: "bg-accent",
  good: "bg-accent",
  working: "bg-cyan-deep",
  warn: "bg-amber-500",
  bad: "bg-red-500",
};

/** Text-only, for a reason line under a heading. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-ink-faint",
  info: "text-accent-ink",
  good: "text-accent-ink",
  working: "text-ink-soft",
  warn: "text-amber-800",
  bad: "text-red-700",
};

/** Tones that mean something needs a person. Used to decide what to surface. */
export function needsAttention(tone: Tone): boolean {
  return tone === "warn" || tone === "bad";
}
