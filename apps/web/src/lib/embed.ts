import "server-only";

/**
 * Embeddings.
 *
 * text-embedding-3-large pinned to 1536 dimensions. Two things matter here:
 *
 *   1. The dimension is pinned explicitly. 3-large defaults to 3072 server-side,
 *      and a mismatch against a vector(1536) column does not fail loudly, it
 *      fails at insert time after the request has already been paid for. gbrain
 *      treats this as load-bearing and so do we.
 *
 *   2. 3-large over 3-small is a deliberate quality-for-pennies trade. A whole
 *      two-course semester is roughly 600k tokens: 8 cents on large, 1 cent on
 *      small. Retrieval quality is the product, so the 7 cents is not a
 *      decision worth agonizing over.
 */

export const EMBEDDING_MODEL = "text-embedding-3-large";
export const EMBEDDING_DIMENSIONS = 1536;

/** Per 1M tokens, for the cost accounting that decides whether free tier works. */
const COST_PER_1M_TOKENS = 0.13;

/** Requests are capped by tokens, not items, so keep batches modest. */
const MAX_BATCH_SIZE = 64;
const MAX_INPUT_CHARS = 8000;

export interface EmbedResult {
  embeddings: number[][];
  promptTokens: number;
  costUsd: number;
}

async function callOpenAI(inputs: string[]): Promise<{ data: { embedding: number[] }[]; usage: { prompt_tokens: number } }> {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      input: inputs,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw Object.assign(new Error(`embeddings ${res.status}: ${detail.slice(0, 300)}`), {
      status: res.status,
    });
  }

  return res.json();
}

/**
 * Embed a batch, halving and retrying if the request exceeds the token limit.
 *
 * Chunk sizes are bounded, but a batch of unusually dense chunks can still trip
 * the per-request cap. Halving costs one wasted call rather than failing an
 * entire sync.
 */
export async function embedBatch(texts: string[]): Promise<EmbedResult> {
  /*
   * Break glass.
   *
   * Checked here rather than only in the routes, because a switch that depends
   * on every caller remembering it is not a switch. This is the boundary money
   * actually crosses, so putting it here means an endpoint added next month is
   * covered without anyone thinking about it.
   *
   * Throwing is right even though it reads harsh. Retrieval already runs its
   * vector stage inside a try that degrades to keyword-only, so search keeps
   * answering from the same corpus with slightly worse ranking, and indexing
   * stops outright, which is what stopping spend means.
   */
  if (process.env.SYLA_DISABLE_PAID_INFERENCE === "1") {
    throw new Error("paid inference is disabled (SYLA_DISABLE_PAID_INFERENCE)");
  }
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  if (!texts.length) return { embeddings: [], promptTokens: 0, costUsd: 0 };

  const inputs = texts.map((t) => t.slice(0, MAX_INPUT_CHARS));

  if (inputs.length > MAX_BATCH_SIZE) {
    const mid = Math.ceil(inputs.length / 2);
    const [a, b] = await Promise.all([
      embedBatch(inputs.slice(0, mid)),
      embedBatch(inputs.slice(mid)),
    ]);
    return {
      embeddings: [...a.embeddings, ...b.embeddings],
      promptTokens: a.promptTokens + b.promptTokens,
      costUsd: a.costUsd + b.costUsd,
    };
  }

  let body;
  try {
    body = await callOpenAI(inputs);
  } catch (e) {
    const status = (e as { status?: number }).status;
    // 400 on a multi-item batch is nearly always the token cap. Split and retry
    // once; a single item that still fails is a genuine error.
    if (status === 400 && inputs.length > 1) {
      const mid = Math.ceil(inputs.length / 2);
      const [a, b] = await Promise.all([
        embedBatch(inputs.slice(0, mid)),
        embedBatch(inputs.slice(mid)),
      ]);
      return {
        embeddings: [...a.embeddings, ...b.embeddings],
        promptTokens: a.promptTokens + b.promptTokens,
        costUsd: a.costUsd + b.costUsd,
      };
    }
    throw e;
  }

  const embeddings = body.data.map((d) => d.embedding);

  // A dimension mismatch here means the pinning above silently stopped working.
  // Catching it now beats a confusing insert failure downstream.
  const width = embeddings[0]?.length;
  if (width && width !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `embedding width ${width} does not match schema ${EMBEDDING_DIMENSIONS}. ` +
        `Check the dimensions parameter for ${EMBEDDING_MODEL}.`
    );
  }

  const promptTokens = body.usage?.prompt_tokens ?? 0;
  return {
    embeddings,
    promptTokens,
    costUsd: (promptTokens / 1_000_000) * COST_PER_1M_TOKENS,
  };
}

/** pgvector accepts its own bracketed text form over PostgREST. */
export function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
