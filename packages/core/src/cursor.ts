/**
 * Opaque resume points for agent polling.
 *
 * An agent watching for new coursework calls `changes_since` on a schedule and
 * hands back whatever cursor the last call returned. That value ends up in
 * somebody's cron job, their agent's memory, a config file, a database row. It
 * outlives the deployment that issued it.
 *
 * So it is opaque, and it is versioned. Opaque so the encoding underneath can
 * change without invalidating every cursor already stored in the wild.
 * Versioned so a value from a *future* format is recognisably foreign rather
 * than being misparsed as a date in 1970, which would silently replay a
 * student's entire history on every poll.
 *
 * Lives in core rather than beside the tool that uses it because these are the
 * two halves of one wire format: an encoder that drifts from its decoder is a
 * bug nobody notices until agents in the field start re-reading old events, and
 * a round-trip test only means something if both halves are reachable from a
 * test that runs without a database.
 */

const PREFIX = "v1:";

/*
 * base64url over `btoa`/`atob` rather than `Buffer`, which is Node-only. Core
 * is imported by the extension as well as the server, and a cursor helper that
 * throws in a browser context would be a landmine for the next caller.
 */
function toBase64Url(text: string): string {
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  return atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
}

/** Encode a resume point. Always round-trips through `decodeCursor`. */
export function encodeCursor(at: Date): string {
  return toBase64Url(`${PREFIX}${at.toISOString()}`);
}

/**
 * Decode a resume point, or `null` for anything this version does not
 * recognise.
 *
 * Null rather than throwing, because the caller's fallback is to look back a
 * fixed window. A poller that crashes on a corrupted cursor stops watching
 * entirely, and a watcher that silently stopped is the one outcome worse than
 * a repeated event.
 */
export function decodeCursor(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const decoded = fromBase64Url(raw);
    if (!decoded.startsWith(PREFIX)) return null;
    const at = new Date(decoded.slice(PREFIX.length));
    return Number.isNaN(at.getTime()) ? null : at;
  } catch {
    return null;
  }
}
