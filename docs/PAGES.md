# PAGE IMAGES · THE THIRD LAYER OF RETRIEVAL

Designed 2026-08-15. Ships as extension 0.2.0, after the 0.1.2 store
submission; the server side deploys immediately and waits for pages to
arrive.

## 1. WHAT IT IS

Retrieval answers three questions about a lecture, and until now only two
had answers:

1. **Where is it?** citations with file and page (`search_course_materials`)
2. **What does it say?** extracted text, chunked and whole (`fetch`)
3. **What does it look like?** nothing. The graph, the annotated diagram,
   the equation rendered as an image: the richest content on a slide was
   exactly what text extraction lost.

Layer three: every parsed PDF page is also stored as a rendered PNG, and a
`view_page` tool returns the actual image to the model. A passage that says
"as shown in the figure" stops being a dead end: the model reads the text,
sees the page, and answers from both.

## 2. THE ECONOMICS, AND WHY THE OLD OBJECTION DIED

The deleted notes engine measured a slide page at 112 text tokens against
~4,800 vision tokens and rightly refused to pay 40x for Syla-side analysis.
This design pays nothing like that: rendering happens once in the student's
own browser (native canvas, our compute bill: zero), storage is ~150KB a
page (a full heavy corpus ≈ 1.4GB ≈ pennies a month at $0.125/GB), and the
vision tokens are spent by the student's ChatGPT when the model chooses to
look. Syla pays render-once and storage; per-look cost is the assistant's.

## 3. ARCHITECTURE

**Rendering: the extension, during sync.** The collection plane already
holds the PDF bytes in the student's browser, which has a native canvas and
is idle while uploads run. pdf.js (v3 legacy build, vendored: MV3 workers
load classic scripts, and v4 is ESM-only) renders each page at a width of
~1600px and POSTs PNGs to the server. OffscreenCanvas in the worker path,
DOM canvas in the popup path, same code.

**Resumable by construction.** The server tracks `artifacts.rendered_pages`
(contiguous from page 1). Before rendering, the extension asks where the
artifact stands and renders only the gap, so a sync interrupted at page 40
of 63 resumes at 41, and a re-sync of a finished course renders nothing.

**Storage: deterministic keys, no new table.** `pages/{artifactId}/{page}.png`
in the private artifacts bucket. Existence is `page <= rendered_pages`; a
table would restate the filename.

**Delivery: a tool, not inline.** Images inline in every search result
would balloon the model's context on questions that never needed them.
`view_page(document, page)` returns one MCP image content block on demand,
and the search tool's descriptions steer the model to call it when a
passage references something visual. Scope: `files:read`: seeing the page
is reading the document.

**Bounds.** Pages render only for parsed PDFs, capped by the same
MAX_INDEXABLE_PAGES=150 that bounds indexing; per-page upload capped at
600KB; the pages endpoint is device-authed and metered on the existing
artifactWrite bucket; view_page re-checks ownership by user_id like every
tool.

## 4. MEASURED, NOT PROJECTED

The full backfill ran against the live corpus on 15 August 2026, with the
same pdf.js version the extension vendors:

| what | measured |
|---|---|
| documents rendered | 316 of 316, zero failures |
| pages stored | 4,468 (100% of eligible) |
| total storage | 781 MB, $0.016/month at object-store rates |
| page size | avg 179 KB, p50 162, p95 387, max 599 (cap 600) |
| render time | p50 ~114ms/page; upload dominates at p50 ~382ms |
| shrink loops taken | 7 pages of 4,468 needed downscaling to fit |

Serving, through the real view_page handler against stored pages: 9/9 valid
MCP image blocks, zero malformed, and all three refusal paths (unrendered
document, foreign id, page out of range) answer with the honest state.
Visual accuracy on a 5-page sample across three courses: every render
matched its indexed text's page exactly, including the figures the text
layer cannot carry (an indifference-curve diagram, a joint confidence
ellipse, worked equation derivations).

Economics, folded into the executable cost model in plans.ts: rendering
every page of every lecture moved a realistic Pro student's monthly cost by
about two cents. The margin verdict is unchanged: $0.073/month realistic
cost against $7.99.

## 5. FAILURE HONESTY

Rendering failure is never sync failure: pages are an enrichment pass after
ingest succeeds, warnings not errors. A student whose browser cannot render
(old Chrome, broken canvas) has exactly the product that existed before
this document. view_page on an unrendered page says so and names how far
rendering got, so the model can tell the student to finish a sync rather
than hallucinating a figure.
