export interface SourcePrefs {
  canvas: { enabled: boolean };
}

export const DEFAULT_SOURCE_PREFS: SourcePrefs = {
  canvas: { enabled: true },
};

/** Treat old or malformed rows as enabled so a migration never stops sync. */
export function cleanSourcePrefs(raw: unknown): SourcePrefs {
  const prefs = (raw ?? {}) as Record<string, unknown>;
  const canvas = (prefs.canvas ?? {}) as Record<string, unknown>;

  return {
    canvas: { enabled: canvas.enabled !== false },
  };
}
