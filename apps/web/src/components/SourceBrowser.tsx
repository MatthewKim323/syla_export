import { AlertTriangle, Check, Clock, ExternalLink, MinusCircle } from "lucide-react";
import { formatBytes, type Source, type SourceReport, type SourceState } from "@syla/core";

/**
 * The honest answer to "is my stuff actually in there".
 *
 * Ordered by problem rather than by date, which is the one decision that makes
 * this useful. A list of 345 successes with fifteen silent skips scattered
 * through it reads as fine, and a student only finds out otherwise when Syla
 * cannot answer something it should have been able to. Putting the failures at
 * the top costs nothing on a healthy course, where there is nothing to put
 * there.
 *
 * Every row says what state it is in and why, in the same words for the student
 * and for us. There is no "something went wrong": the real parse error is
 * shown, because it is usually specific enough to tell someone whether
 * re-uploading would help.
 */

const ICON: Record<SourceState, React.ComponentType<{ size?: number; className?: string }>> = {
  searchable: Check,
  partial: AlertTriangle,
  processing: Clock,
  skipped: MinusCircle,
  failed: AlertTriangle,
};

const TONE: Record<SourceState, string> = {
  searchable: "bg-accent-soft text-accent-ink",
  partial: "bg-warn-soft text-warn",
  processing: "bg-surface-2 text-ink-faint",
  skipped: "bg-surface-2 text-ink-faint",
  failed: "bg-bad-soft text-bad",
};

const LABEL: Record<SourceState, string> = {
  searchable: "Searchable",
  partial: "Partly indexed",
  processing: "Processing",
  skipped: "Skipped",
  failed: "Failed",
};

function Row({ source }: { source: Source }) {
  const Icon = ICON[source.state];
  const detail = [
    source.pageCount ? `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}` : null,
    source.chunks ? `${source.chunks.toLocaleString()} chunks` : null,
    formatBytes(source.byteSize),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <span
        className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] ${TONE[source.state]}`}
      >
        <Icon size={14} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[14px] text-ink">{source.title}</span>
          {source.sourceUrl && (
            <a
              href={source.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-ink-faint transition hover:text-accent-ink"
              aria-label="Open in Canvas"
            >
              <ExternalLink size={11} />
            </a>
          )}
        </div>
        {detail && <div className="mt-0.5 text-[12.5px] text-ink-faint">{detail}</div>}
        {source.note && (
          <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-faint">{source.note}</div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <span className="label-mono">{source.kind}</span>
        {source.state !== "searchable" && (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TONE[source.state]}`}>
            {LABEL[source.state]}
          </span>
        )}
      </div>
    </div>
  );
}

export function SourceBrowser({ report }: { report: SourceReport }) {
  const { summary, sources } = report;

  if (!summary.total) {
    return (
      <div className="card px-5 py-4">
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          Nothing indexed yet. Course materials appear here once the extension syncs them, and this
          list is the honest answer to what Syla actually knows about this class.
        </p>
      </div>
    );
  }

  // Split rather than paginate. The problems are the reason to open this page,
  // so they are never behind a "show more", while a healthy course's long tail
  // of working files does not need to be read at all.
  const problems = sources.filter((s) => s.state !== "searchable");
  const working = sources.filter((s) => s.state === "searchable");

  return (
    <>
      <p className="mb-3 text-[14px] text-ink-soft">
        {summary.headline}{" "}
        <span className="text-ink-faint">
          {summary.chunks.toLocaleString()} passages indexed.
        </span>
      </p>

      {problems.length > 0 && (
        <div className="card mb-3 divide-y divide-[var(--color-line-soft)] p-1">
          {problems.map((s) => (
            <Row key={s.artifactId} source={s} />
          ))}
        </div>
      )}

      {working.length > 0 && (
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {working.map((s) => (
            <Row key={s.artifactId} source={s} />
          ))}
        </div>
      )}
    </>
  );
}

/** A file Syla holds is not the same as a sync that worked. This is the latter. */
export function SyncHistory({
  runs,
}: {
  runs: {
    id: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    counts: Record<string, number> | null;
    error: string | null;
    filesVia: string | null;
    warnings: string[];
  }[];
}) {
  if (!runs.length) {
    return (
      <div className="card px-5 py-4 text-[13.5px] text-ink-soft">
        No sync has been recorded for this course yet.
      </div>
    );
  }

  return (
    <div className="card divide-y divide-[var(--color-line-soft)] p-1">
      {runs.map((r) => {
        const counts = Object.entries(r.counts ?? {})
          .filter(([, n]) => Number(n) > 0)
          .map(([k, n]) => `${n} ${k}`)
          .join(" · ");
        const seconds = r.finishedAt
          ? Math.max(1, Math.round((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000))
          : null;

        return (
          <div key={r.id} className="flex items-start gap-3 px-4 py-3">
            <span
              className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[10px] ${
                r.status === "failed"
                  ? "bg-bad-soft text-bad"
                  : r.status === "partial"
                    ? "bg-warn-soft text-warn"
                    : "bg-accent-soft text-accent-ink"
              }`}
            >
              {r.status === "success" ? <Check size={14} /> : <AlertTriangle size={14} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] text-ink">
                {new Date(r.startedAt).toLocaleString(undefined, {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
                {seconds !== null && (
                  <span className="text-ink-faint"> · {seconds}s</span>
                )}
              </div>
              {counts && <div className="mt-0.5 text-[12.5px] text-ink-faint">{counts}</div>}
              {/* Worth showing rather than hiding: many institutions restrict the
                  Files tab, and knowing Syla reached the files another way is
                  the difference between "this is broken" and "this is fine". */}
              {r.filesVia && r.filesVia !== "files" && (
                <div className="mt-0.5 text-[12.5px] text-ink-faint">
                  Files reached through {r.filesVia}, because the Files tab was not readable.
                </div>
              )}
              {r.error && (
                <div className="mt-0.5 text-[12.5px] leading-relaxed text-bad">{r.error}</div>
              )}
            </div>
            <span className="label-mono shrink-0 pt-0.5">{r.status}</span>
          </div>
        );
      })}
    </div>
  );
}
