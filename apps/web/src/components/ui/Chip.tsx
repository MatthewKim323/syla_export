import { meaning, type StatusMeaning, type Tone } from "@syla/core";
import { TONE_CHIP, TONE_DOT } from "./tone";

/**
 * Small state markers.
 *
 * StatusChip is the one that matters: it takes a state table from core and a
 * raw value out of Postgres, and renders whatever that means. Screens no longer
 * decide what "attention" is called, which is what stopped two pages disagreeing
 * about the same row.
 */

export function Chip({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${TONE_CHIP[tone]}`}
    >
      {children}
    </span>
  );
}

export function StatusChip({
  table,
  value,
  /** Renders the label with the syncing shimmer. Only for genuinely live states. */
  animate = true,
}: {
  table: Record<string, StatusMeaning>;
  value: string | null | undefined;
  animate?: boolean;
}) {
  const state = meaning(table, value);
  const live = animate && state.tone === "working";

  return (
    <Chip tone={state.tone}>
      {/* The reason travels with the chip rather than living in a tooltip
          nobody opens on a touch screen. Screens that have room should render
          state.detail as text instead. */}
      <span className={live ? "syla-glow-text" : undefined} title={state.detail}>
        {state.label}
      </span>
    </Chip>
  );
}

/** The same state as a dot, for rows too dense to carry a chip. */
export function StatusDot({
  table,
  value,
}: {
  table: Record<string, StatusMeaning>;
  value: string | null | undefined;
}) {
  const state = meaning(table, value);
  return (
    <span
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[state.tone]}`}
      title={state.detail ? `${state.label}. ${state.detail}` : state.label}
      aria-label={state.label}
      role="img"
    />
  );
}

/** A course's identity colour. Not a status: it means "which class", nothing more. */
export function CourseDot({ color, label }: { color: string; label?: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
      style={{ background: color }}
      aria-hidden={!label}
      title={label}
    />
  );
}
