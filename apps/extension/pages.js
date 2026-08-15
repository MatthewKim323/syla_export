/**
 * Page rendering: the third layer of retrieval. See docs/PAGES.md.
 *
 * Every parsed PDF page becomes a PNG in the student's own browser, posted to
 * the server so ChatGPT's view_page tool can show the model the actual figure
 * a passage cites. Rendering happens here and not on a server because here is
 * where a native canvas, an idle CPU, and (for fresh files) the bytes already
 * in hand all live; Syla's compute bill for the entire feature is zero.
 *
 * Two entry points, one renderer:
 *
 *   sylaRenderArtifact   fresh files, called from the upload loop while the
 *                        downloaded bytes are still in memory.
 *   sylaRenderBacklog    everything else: the corpus that predates this
 *                        feature, and any run that died mid-document. The
 *                        server names what is missing and signs a download URL
 *                        for its own stored copy, so backfill never touches
 *                        Canvas at all.
 *
 * Resumable by construction: the server's rendered_pages counter is contiguous
 * from page 1, uploads go in order, and a 409 out_of_order answer includes
 * where to resume. Killing the worker at page 40 of 63 costs pages 41-63 until
 * the next wake, nothing more.
 *
 * pdf.js note: vendored v3 legacy build, because the MV3 service worker loads
 * classic scripts and v4 is ESM-only. Both pdf.min.js and pdf.worker.min.js
 * are loaded into this same context, which pdf.js treats as its "fake worker"
 * setup; there is no nested Worker, which service workers cannot spawn.
 */

/** Pages rendered per sync run, across all documents. Bounds one wake's work. */
const SYLA_PAGES_PER_SYNC = 400;

/** Target bitmap width. Enough for a projected slide's smallest caption text. */
const SYLA_PAGE_WIDTH = 1600;

/** Must stay at or under the server's MAX_PAGE_BYTES. */
const SYLA_PAGE_MAX_BYTES = 600 * 1024;

/** The server's MAX_INDEXABLE_PAGES: citations stop there, so renders do too. */
const SYLA_PAGE_CAP = 150;

/** %PDF. Only PDFs render; everything else has no pages to draw. */
function sylaLooksLikePdf(bytes) {
  return (
    bytes.length > 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

/**
 * One page to one PNG blob, shrinking until it fits the server's cap.
 *
 * Parsed PDFs have text layers, so their renders are text and vector art that
 * PNG compresses well; the shrink loop is for the occasional dense page, not
 * the common case. Floor of 0.4x initial scale (~640px) before giving up,
 * because a page that cannot fit even there would be unreadable anyway.
 */
async function sylaRenderPageBlob(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const initial = Math.min(SYLA_PAGE_WIDTH / base.width, 4);

  let scale = initial;
  for (;;) {
    const viewport = page.getViewport({ scale });
    const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const context = canvas.getContext("2d");
    await page.render({ canvasContext: context, viewport }).promise;
    const blob = await canvas.convertToBlob({ type: "image/png" });
    if (blob.size <= SYLA_PAGE_MAX_BYTES || scale <= initial * 0.4) {
      return blob.size <= SYLA_PAGE_MAX_BYTES ? blob : null;
    }
    scale *= 0.75;
  }
}

async function sylaPostPage({ token, artifactId, page, blob }) {
  return sylaReadResponse(
    await fetch(`${globalThis.SYLA_API}/api/artifacts/pages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/png",
        "x-syla-artifact-id": artifactId,
        "x-syla-page": String(page),
      },
      body: blob,
    })
  );
}

/**
 * Render an artifact's unrendered pages and post them in order.
 *
 * `budget` is shared across the whole sync run ({ left: N }); rendering stops
 * mid-document when it runs out and the next sync resumes from the counter.
 * Failures degrade, never throw: a page that cannot render or upload ends this
 * document's pass and the rest of the sync continues untouched.
 */
async function sylaRenderArtifact({ token, artifactId, bytes, from = 1, budget, on = () => {} }) {
  const pdfjs = globalThis.pdfjsLib;
  if (!pdfjs || typeof OffscreenCanvas === "undefined") return { rendered: 0 };
  if (!sylaLooksLikePdf(bytes)) return { rendered: 0 };

  let pdf;
  try {
    // slice(): getDocument transfers the buffer it is given, and the caller
    // may still be holding these bytes.
    pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  } catch {
    return { rendered: 0 };
  }

  const total = Math.min(pdf.numPages, SYLA_PAGE_CAP);
  let rendered = 0;
  try {
    let page = Math.max(1, from);
    while (page <= total) {
      if (budget && budget.left <= 0) break;

      let blob;
      try {
        blob = await sylaRenderPageBlob(pdf, page);
      } catch {
        break; // one corrupt page ends this document, not the sync
      }
      if (!blob) break;

      const res = await sylaPostPage({ token, artifactId, page, blob });
      if (res.ok) {
        rendered += 1;
        if (budget) budget.left -= 1;
        on({ type: "page", artifactId, page, total });
        page += 1;
      } else if (res.status === 409 && res.body?.next) {
        // Another device got ahead, or a replay landed behind. The server
        // knows the true position; follow it.
        if (res.body.next <= page) break; // no forward progress possible
        page = res.body.next;
      } else {
        break;
      }
    }
  } finally {
    await pdf.destroy().catch(() => {});
  }
  return { rendered };
}

/**
 * Work through the server's list of documents with missing pages.
 *
 * Each round asks for a few artifacts with signed URLs to Syla's own stored
 * copies, renders their gaps, and asks again, until the server has nothing
 * left or the run's page budget is spent.
 */
async function sylaRenderBacklog({ token, budget, on = () => {} }) {
  if (!globalThis.pdfjsLib || typeof OffscreenCanvas === "undefined") return { rendered: 0 };

  let rendered = 0;
  // Bounded rounds: even an inconsistent server answer cannot loop forever.
  for (let round = 0; round < 40; round++) {
    if (budget.left <= 0) break;

    let res;
    try {
      res = await sylaReadResponse(
        await fetch(`${globalThis.SYLA_API}/api/artifacts/pages?backlog=1`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      );
    } catch {
      break;
    }
    if (!res.ok || !Array.isArray(res.body?.backlog) || !res.body.backlog.length) break;

    let progressed = false;
    for (const item of res.body.backlog) {
      if (budget.left <= 0) break;
      let bytes;
      try {
        const file = await fetch(item.url);
        if (!file.ok) continue;
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        continue;
      }
      const out = await sylaRenderArtifact({
        token,
        artifactId: item.artifactId,
        bytes,
        from: (item.rendered ?? 0) + 1,
        budget,
        on,
      });
      rendered += out.rendered;
      if (out.rendered > 0) progressed = true;
    }

    // A full round with zero forward progress means every remaining document
    // is failing; asking again would just replay the failures.
    if (!progressed) break;
  }
  return { rendered };
}

globalThis.sylaLooksLikePdf = sylaLooksLikePdf;
globalThis.sylaRenderArtifact = sylaRenderArtifact;
globalThis.sylaRenderBacklog = sylaRenderBacklog;
