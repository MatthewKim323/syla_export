"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BookOpen, ClipboardList, FileText, LayoutGrid, MessageSquare, Plug, Search, Settings } from "lucide-react";
import type { AppShell } from "@/lib/queries";
import type { PaletteHit } from "@/app/api/palette/route";

/**
 * Everything reachable, from one keystroke.
 *
 * The rail is bounded by the term on purpose (docs/DASHBOARD.md §7), so it
 * cannot list a semester of files. This is how the other few hundred objects
 * stay reachable without growing the navigation.
 *
 * Split deliberately: courses, lectures, and destinations match on the client
 * against data the rail already holds, so they are instant. Materials and
 * assignments are too large to ship, so they come from a debounced route. The
 * two halves render as one list, and the client half never waits on the
 * network half.
 */

type Item = {
  id: string;
  title: string;
  subtitle?: string | null;
  href: string;
  external?: string | null;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  group: string;
};

function match(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

export function Palette({ shell }: { shell: AppShell }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<PaletteHit[]>([]);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Flattened once. The rail tree is small (a term of classes) and rebuilding
  // this per keystroke would be the only expensive thing in the component.
  const local = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const term of [shell.currentTerm, ...shell.previousTerms].filter(Boolean)) {
      if (!term) continue;
      for (const course of term.courses) {
        out.push({
          id: `c-${course.id}`,
          title: course.code ?? course.name,
          subtitle: course.code ? course.name : term.label,
          href: `/courses/${course.id}`,
          icon: BookOpen,
          group: "Classes",
        });
      }
    }
    return out;
  }, [shell]);

  const destinations = useMemo<Item[]>(
    () => [
      { id: "d-term", title: shell.calendarLabel, href: "/home", icon: LayoutGrid, group: "Go to" },
      { id: "d-changes", title: "Changes", href: "/changes", icon: Bell, group: "Go to" },
      { id: "d-courses", title: "Courses", href: "/courses", icon: BookOpen, group: "Go to" },
      { id: "d-connections", title: "Connections", href: "/connections", icon: Plug, group: "Go to" },
      { id: "d-settings", title: "Settings", href: "/settings", icon: Settings, group: "Go to" },
      {
        id: "d-chatgpt",
        title: shell.chatgptConnected ? "Open in ChatGPT" : "Connect ChatGPT",
        href: shell.chatgptConnected ? "/home" : "/connections#assistant-connection-url",
        external: shell.chatgptConnected ? "https://chatgpt.com/" : null,
        icon: MessageSquare,
        group: "Go to",
      },
    ],
    [shell.calendarLabel, shell.chatgptConnected]
  );

  // Reset on open happens where the state changes rather than in an effect
  // watching it, so there is no render with a stale query in the box.
  const show = useCallback(() => {
    setQuery("");
    setRemote([]);
    setCursor(0);
    setOpen(true);
    // Focused on the next frame: the input does not exist until this render
    // commits, and focusing a node not yet in the document does nothing.
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) setOpen(false);
        else show();
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, show]);

  // Debounced, and only past three characters. Two characters matches most of a
  // corpus, which is a slow query returning nothing useful.
  useEffect(() => {
    if (query.trim().length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/palette?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        });
        if (res.ok) setRemote(((await res.json()) as { hits: PaletteHit[] }).hits ?? []);
      } catch {
        // An aborted or failed lookup leaves the local half working, which is
        // the whole reason the two are separate.
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const results = useMemo<Item[]>(() => {
    const q = query.trim();
    const matchedDestinations = q
      ? destinations.filter((destination) => match(destination.title, q))
      : destinations;
    const matched = q
      ? local.filter((i) => match(i.title, q) || match(i.subtitle ?? "", q)).slice(0, 12)
      : local.slice(0, 6);

    // Derived rather than cleared in an effect. Below the threshold the last
    // response is simply not shown, so there is never a frame where stale hits
    // sit under a query that no longer justifies them.
    const fresh = q.length >= 3 ? remote : [];

    const fromServer: Item[] = fresh.map((h) => ({
      id: `${h.kind}-${h.id}`,
      title: h.title,
      subtitle: h.courseCode,
      href: h.href,
      external: h.external,
      icon: h.kind === "work" ? ClipboardList : FileText,
      group: h.kind === "work" ? "Work" : "Materials",
    }));

    return [...matched, ...fromServer, ...matchedDestinations];
  }, [query, local, remote, destinations]);

  // Clamped on read rather than corrected in an effect. Storing a cursor that
  // can point past the end and fixing it a render later means one frame where
  // nothing is highlighted; clamping here means the selection just stops at the
  // last row. It is also why typing another character does not throw the
  // selection back to the top of a list somebody was moving through.
  const active = Math.min(cursor, Math.max(0, results.length - 1));

  const go = useCallback(
    (item: Item) => {
      setOpen(false);
      if (item.external) window.open(item.external, "_blank", "noopener,noreferrer");
      else router.push(item.href);
    },
    [router]
  );

  if (!open) return null;

  const grouped: { group: string; items: Item[] }[] = [];
  for (const item of results) {
    const last = grouped.at(-1);
    if (last?.group === item.group) last.items.push(item);
    else grouped.push({ group: item.group, items: [item] });
  }

  let index = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-scrim px-4 pt-[12vh]"
      onClick={() => setOpen(false)}
      role="presentation"
    >
      <div
        className="glass-strong w-full max-w-lg overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Search Syla"
      >
        <div className="flex items-center gap-2.5 border-b border-line-soft px-4">
          <Search size={16} className="shrink-0 text-ink-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(c + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(c - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const chosen = results[active];
                if (chosen) go(chosen);
              }
            }}
            placeholder="Search courses, files, and assignments"
            className="h-12 w-full bg-transparent text-[14.5px] text-ink outline-none placeholder:text-ink-faint"
            aria-label="Search"
          />
          <kbd className="label-mono shrink-0 rounded border border-line px-1.5 py-0.5">esc</kbd>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13.5px] text-ink-soft">
              Nothing matching “{query}”.
            </p>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-1 last:mb-0">
                <div className="label-mono px-3 pb-1 pt-2">{section.group}</div>
                {section.items.map((item) => {
                  index += 1;
                  const isActive = index === active;
                  const at = index;
                  return (
                    <button
                      key={item.id}
                      onClick={() => go(item)}
                      onMouseEnter={() => setCursor(at)}
                      className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-left transition ${
                        isActive ? "bg-[color:var(--row-hover)]" : ""
                      }`}
                    >
                      <item.icon size={14} className="shrink-0 text-ink-faint" />
                      <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                        {item.title}
                      </span>
                      {item.subtitle && (
                        <span className="shrink-0 truncate text-[12px] text-ink-faint">
                          {item.subtitle}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
