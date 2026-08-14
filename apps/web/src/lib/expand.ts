import "server-only";

/**
 * Multi-query expansion, for the questions the first pass finds weakly.
 *
 * The design doc reserved up to three query expansions from the start
 * (docs/RETRIEVAL.md §1, stage 4); this is that reservation implemented, with
 * the one decision that makes it affordable: **expansion is confidence-gated,
 * not universal.** Most questions retrieve strongly on the first pass, and
 * paying an extra model call plus extra vector searches on every one of them
 * would roughly double retrieval latency to improve nothing. The weak zone —
 * best cosine below EXPANSION_TRIGGER — is where the paraphrase, typo, and
 * student-phrasing slices live, and it is exactly where a second phrasing of
 * the same question has room to find what the first missed.
 *
 * The trigger was swept on the eval corpus, not guessed. 0.45 caught only the
 * recall-starved tail, which keyword already carried: no measured change.
 * 0.55 reaches the confidently-mediocre middle — good cosine to related
 * material, wrong ranking within it — and lifted the paraphrase slice from
 * R@10 0.85 to 0.90 and its nDCG by ~0.04. 0.60 was flat on quality while
 * costing +476ms p50 and +17% per query: past the knee, paying for rewrites
 * of questions the first pass already answered.
 *
 * Rewrites come from the same small model the reranker uses, at a strict
 * budget: two rewrites, tight token cap, JSON out, and any failure returns []
 * so retrieval proceeds exactly as if expansion did not exist.
 */

const MODEL = "gpt-4.1-nano";

/**
 * Best-cosine ceiling under which a second phrasing is worth paying for.
 * Overridable so the harness can sweep it rather than trust it.
 */
export const EXPANSION_TRIGGER = Number(process.env.SYLA_EXPANSION_TRIGGER ?? 0.55);

/** Per 1M tokens, for the usage ledger. */
const IN_PER_1M = 0.1;
const OUT_PER_1M = 0.4;

export interface Expansion {
  queries: string[];
  costUsd: number;
}

/**
 * What a model's rewrite list must survive before it touches the index.
 *
 * Pure, so the offline suite can hold the line without a network: strings
 * only, trimmed, bounded, never an echo of the original question (an
 * identical rewrite finds identical chunks and pays for nothing), and never
 * more than two, whatever the model felt like returning.
 */
export function sanitizeRewrites(raw: unknown, query: string): string[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((q): q is string => typeof q === "string")
    .map((q) => q.trim())
    .filter((q) => q.length > 0 && q.length <= 200)
    .filter((q) => q.toLowerCase() !== query.toLowerCase())
    .slice(0, 2);
}

export async function expandQuery(query: string): Promise<Expansion> {
  if (process.env.SYLA_DISABLE_PAID_INFERENCE === "1") return { queries: [], costUsd: 0 };

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: "system",
            content:
              "You rewrite a student's course question into the vocabulary a " +
              "professor's slides would use. Fix typos. Replace casual phrasing " +
              "with the standard term. Keep the question's meaning exactly.",
          },
          {
            role: "user",
            content:
              `Question: "${query.slice(0, 300)}"\n\n` +
              `Return JSON: {"rewrites": ["...", "..."]} with exactly two ` +
              `rewrites, each under 20 words, each a different phrasing.`,
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: 120,
        temperature: 0,
        // Best-effort determinism, same rationale as the reranker's seed.
        seed: 7,
      }),
      signal: AbortSignal.timeout(4_000),
    });

    if (!res.ok) return { queries: [], costUsd: 0 };
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const costUsd =
      ((data.usage?.prompt_tokens ?? 0) * IN_PER_1M +
        (data.usage?.completion_tokens ?? 0) * OUT_PER_1M) /
      1_000_000;

    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as {
      rewrites?: unknown;
    };
    return { queries: sanitizeRewrites(parsed.rewrites, query), costUsd };
  } catch {
    // Expansion is an upgrade, never a dependency. No provider, a timeout, or
    // malformed JSON all mean the first-pass ranking stands.
    return { queries: [], costUsd: 0 };
  }
}
