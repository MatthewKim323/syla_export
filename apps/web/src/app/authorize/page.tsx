"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpen, Check, Loader2, ShieldCheck, Sparkles, X } from "lucide-react";
import type { PlanLimits, Tier } from "@syla/core";

interface Me {
  email: string;
  tier: Tier;
  limits: PlanLimits;
  usage: { courses: number; devices: number };
}

export default function AuthorizeExtensionPage() {
  return (
    <Suspense>
      <Authorize />
    </Suspense>
  );
}

function Authorize() {
  const state = useSearchParams().get("state");
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me")
      .then((r) => r.json())
      .then((data) => (data.error ? setError(data.error) : setMe(data)))
      .catch((e) => setError(e.message));
  }, []);

  async function authorize() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/devices/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? `HTTP ${res.status}`);
        setBusy(false);
        return;
      }
      // The extension is polling for this approval and mints its own token.
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <Shell>
        <p className="text-[14px] leading-relaxed text-ink-soft">
          This page is opened by the Syla extension. Open it from the extension rather than
          visiting it directly.
        </p>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell>
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent-ink">
          <Check size={18} />
        </div>
        <h1 className="mt-3.5 text-[20px] font-medium tracking-[-0.01em]">Approved</h1>
        <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
          Close this tab and click the Syla icon in your toolbar to finish connecting. It may
          already have connected on its own.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-[22px] font-medium leading-tight tracking-[-0.02em]">
        Connect Syla for Canvas
      </h1>
      <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
        {me ? (
          <>
            Signed in as <span className="text-ink">{me.email}</span>
          </>
        ) : (
          "Checking your account..."
        )}
      </p>

      {me && (
        <div className="mt-5 rounded-xl border border-line bg-sidebar px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="label-mono">Plan</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                me.tier === "free" ? "bg-accent-soft text-accent-ink" : "bg-accent text-on-accent"
              }`}
            >
              {/* Every tier by name. Branching on "pro" alone printed "Free"
                  on a Plus account, which is the wrong thing to tell somebody
                  on the screen where they decide to trust the extension. */}
              {me.tier === "pro" ? "Pro" : me.tier === "plus" ? "Plus" : "Free"}
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-[13px] text-ink-soft">
            <BookOpen size={13} className="text-ink-faint" />
            {me.usage.courses} of {me.limits.activeCourses} courses syncing
          </div>
        </div>
      )}

      <div className="label-mono mb-2 mt-6">This extension will</div>
      <ul className="space-y-2">
        {[
          { ok: true, text: "Read your courses, assignments, announcements, and files from Canvas" },
          { ok: true, text: "Send them to your Syla account to build your Classroom Brains" },
          { ok: false, text: "Never see or store your Canvas password" },
          { ok: false, text: "Never read tabs other than Canvas" },
        ].map((row) => (
          <li key={row.text} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed">
            <span
              className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                row.ok ? "bg-accent-soft text-accent-ink" : "bg-surface-2 text-ink-faint"
              }`}
            >
              {row.ok ? <Check size={10} /> : <X size={10} />}
            </span>
            <span className="text-ink-soft">{row.text}</span>
          </li>
        ))}
      </ul>

      <button
        onClick={authorize}
        disabled={busy || !me}
        className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink disabled:opacity-60"
      >
        {busy && <Loader2 size={14} className="animate-spin" />}
        {busy ? "Connecting..." : "Connect this browser"}
      </button>

      {error && (
        <p className="mt-3 rounded-xl border border-bad-line bg-bad-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-bad">
          {error}
        </p>
      )}

      <p className="mt-4 flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-faint">
        <ShieldCheck size={14} className="mt-px shrink-0" />
        You can disconnect this browser at any time from Syla or from the extension.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </div>
        <div className="glass-strong rounded-2xl p-6">{children}</div>
      </div>
    </div>
  );
}
