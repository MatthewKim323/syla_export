"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";

/**
 * The deck, open to the slide a note is citing.
 *
 * This closes the gap the citation chips have carried since they shipped. The
 * comment on `Cite` used to read "Canvas has no per-page deep link, so this
 * opens the deck", which means a student checking a claim about slide 14 landed
 * on slide 1 of a 40-page PDF in a new tab, lost the note, and gave up. A
 * citation that cannot be checked in one action is decoration, and docs/NOTES.md
 * treats provenance as the thing that separates a study aid from a
 * hallucination surface.
 *
 * Rendered as a panel beside the note rather than a new tab, because the point
 * is to compare the claim against the slide, and that needs both on screen.
 *
 * The viewer is the browser's own, via `#page=`. Every desktop browser
 * implements it, it costs no bundle, and it streams by range request so opening
 * page 40 does not download the first 39. Shipping pdf.js to render a document
 * the platform already renders would be several hundred kilobytes spent to be
 * slightly more in control of a scrollbar.
 */

interface SlideRequest {
  artifactId: string;
  page: number;
  title: string;
  /** Canvas, for the escape hatch when the file was never stored. */
  sourceUrl?: string | null;
}

const SlideContext = createContext<{
  open: (req: SlideRequest) => void;
} | null>(null);

/** Opens the deck panel. Null outside a provider, so callers degrade to a link. */
export function useSlideViewer() {
  return useContext(SlideContext);
}

export function SlideViewerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [request, setRequest] = useState<SlideRequest | null>(null);

  const open = useCallback((req: SlideRequest) => setRequest(req), []);

  useEffect(() => {
    if (!request) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setRequest(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request]);

  return (
    <SlideContext.Provider value={{ open }}>
      {children}
      {request && <SlidePanel request={request} onClose={() => setRequest(null)} />}
    </SlideContext.Provider>
  );
}

function SlidePanel({
  request,
  onClose,
}: {
  request: SlideRequest;
  onClose: () => void;
}) {
  // `toolbar=0` hides the browser's own chrome so the panel's header is the
  // only one. `view=FitH` fits the slide to the panel width, which is what a
  // 16:9 deck in a narrow column needs.
  const src = `/api/artifacts/${request.artifactId}/file#page=${request.page}&toolbar=0&view=FitH`;

  return (
    <>
      {/* Scrim below lg only. On a wide screen the panel sits beside the note
          and the note stays readable, which is the entire point. */}
      <div
        className="fixed inset-0 z-40 bg-[color:rgba(0,0,0,0.28)] lg:hidden"
        onClick={onClose}
        role="presentation"
      />
      <aside
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-line bg-card shadow-[var(--shadow-lift)] sm:w-[min(560px,50vw)]"
        role="dialog"
        aria-modal="false"
        aria-label={`${request.title}, slide ${request.page}`}
      >
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-medium text-ink">{request.title}</p>
            <p className="label-mono mt-0.5">Slide {request.page}</p>
          </div>
          {request.sourceUrl && (
            <a
              href={request.sourceUrl}
              target="_blank"
              rel="noreferrer"
              title="Open in Canvas"
              className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink"
            >
              <ExternalLink size={15} />
            </a>
          )}
          <button
            onClick={onClose}
            aria-label="Close slides"
            className="grid h-8 w-8 place-items-center rounded-[10px] text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink"
          >
            <X size={16} />
          </button>
        </header>

        {/* Keyed on the request so re-citing a different page reloads the frame.
            Without the key the browser keeps the old fragment and the panel
            silently shows the previous slide, which is worse than no viewer. */}
        <iframe
          key={`${request.artifactId}-${request.page}`}
          src={src}
          title={`${request.title}, slide ${request.page}`}
          className="min-h-0 flex-1 border-0 bg-surface-2"
        />
      </aside>
    </>
  );
}
