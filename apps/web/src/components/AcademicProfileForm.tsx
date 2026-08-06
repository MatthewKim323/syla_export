"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Search } from "lucide-react";
import type { AcademicCalendar } from "@syla/core";
import type { InstitutionSearchResult } from "@/lib/institutions";

export function AcademicProfileForm({
  institution: initialInstitution = "",
  institutionUnitId: initialInstitutionUnitId = null,
  calendar: initialCalendar = null,
  compact = false,
}: {
  institution?: string;
  institutionUnitId?: number | null;
  calendar?: AcademicCalendar | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const listboxId = useId();
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [institution, setInstitution] = useState(initialInstitution);
  const [institutionUnitId, setInstitutionUnitId] = useState<number | null>(
    initialInstitutionUnitId
  );
  const [calendar, setCalendar] = useState<AcademicCalendar | null>(initialCalendar);
  const [calendarLabel, setCalendarLabel] = useState<string | null>(null);
  const [results, setResults] = useState<InstitutionSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (institutionUnitId || institution.trim().length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const response = await fetch(`/api/institutions?q=${encodeURIComponent(institution)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("search failed");
        const payload = (await response.json()) as { results?: InstitutionSearchResult[] };
        const next = payload.results ?? [];
        setResults(next);
        setActiveIndex(next.length ? 0 : -1);
        setOpen(true);
      } catch (searchError) {
        if ((searchError as Error).name !== "AbortError") setResults([]);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [institution, institutionUnitId]);

  function selectInstitution(result: InstitutionSearchResult) {
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setInstitution(result.name);
    setInstitutionUnitId(result.unitId);
    setCalendar(result.calendar);
    setCalendarLabel(result.calendarLabel);
    setResults([]);
    setOpen(false);
    setSearching(false);
    setActiveIndex(-1);
    setError(null);
  }

  async function save() {
    if (!institution.trim() || !calendar) {
      setError("Enter your school and choose its academic calendar.");
      return;
    }
    setBusy(true);
    setError(null);
    const response = await fetch("/api/me/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ institution, institutionUnitId, academicCalendar: calendar }),
    });
    if (!response.ok) {
      setBusy(false);
      setError("Could not save your school profile.");
      return;
    }
    router.refresh();
  }

  return (
    <div className={compact ? "max-w-xl" : "card p-5"}>
      <label className="block text-[12.5px] font-medium text-ink-soft" htmlFor="institution">
        School
      </label>
      <div className="relative mt-1.5">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-faint"
        />
        <input
          id="institution"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={
            open && activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined
          }
          value={institution}
          onChange={(event) => {
            setInstitution(event.target.value);
            setInstitutionUnitId(null);
            setCalendar(null);
            setCalendarLabel(null);
            setResults([]);
            setOpen(false);
            setSearching(false);
            setError(null);
          }}
          onFocus={() => {
            if (results.length) setOpen(true);
          }}
          onBlur={() => {
            blurTimer.current = setTimeout(() => setOpen(false), 120);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && results.length) {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((index) => Math.min(index + 1, results.length - 1));
            } else if (event.key === "ArrowUp" && results.length) {
              event.preventDefault();
              setActiveIndex((index) => Math.max(index - 1, 0));
            } else if (event.key === "Enter" && open && activeIndex >= 0) {
              event.preventDefault();
              selectInstitution(results[activeIndex]);
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Search your school"
          autoComplete="off"
          className="h-10 w-full rounded-md border border-line bg-field py-0 pl-9 pr-9 text-[14px] text-ink outline-none placeholder:text-ink-faint focus:border-accent"
        />
        {searching && (
          <Loader2
            size={14}
            aria-label="Searching schools"
            className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-ink-faint"
          />
        )}

        {open && (
          <div
            id={listboxId}
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-72 overflow-y-auto rounded-md border border-line bg-card shadow-lg"
          >
            {results.length ? (
              results.map((result, index) => (
                <button
                  id={`${listboxId}-${index}`}
                  key={result.unitId}
                  type="button"
                  role="option"
                  aria-selected={activeIndex === index}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectInstitution(result)}
                  className={`flex min-h-14 w-full items-center justify-between gap-4 border-b border-line px-3 py-2 text-left last:border-b-0 ${
                    activeIndex === index ? "bg-field" : "bg-card hover:bg-field"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-ink">
                      {result.name}
                    </span>
                    <span className="block truncate text-[12px] text-ink-faint">
                      {result.city}, {result.state}
                    </span>
                  </span>
                  {result.calendarLabel && (
                    <span className="shrink-0 text-[11px] text-ink-faint">
                      {result.calendarLabel}
                    </span>
                  )}
                </button>
              ))
            ) : (
              <div className="px-3 py-3 text-[12.5px] text-ink-faint">No matching schools</div>
            )}
          </div>
        )}
      </div>

      {institutionUnitId && calendarLabel && (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-faint">
          <Check size={12} aria-hidden="true" />
          <span>IPEDS reports {calendarLabel.toLowerCase()}</span>
        </div>
      )}

      <fieldset className="mt-4">
        <legend className="text-[12.5px] font-medium text-ink-soft">Academic calendar</legend>
        <div className="mt-1.5 grid grid-cols-2 rounded-md border border-line bg-field p-1">
          {(["quarter", "semester"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={calendar === value}
              onClick={() => {
                setCalendar(value);
                setError(null);
              }}
              className={`h-8 rounded text-[13px] font-medium capitalize transition ${
                calendar === value
                  ? "bg-card text-ink shadow-sm"
                  : "text-ink-soft hover:text-ink"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-4 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink disabled:opacity-60"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}
          {busy ? "Saving" : "Save school"}
        </button>
        {error && (
          <p role="alert" className="text-[12.5px] text-bad">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
