"use client";

import { useState } from "react";
import Link from "next/link";
import { Wordmark } from "@/components/ui";
import { Check, Loader2 } from "lucide-react";

export default function WaitlistPage() {
  const [email, setEmail] = useState("");
  const [school, setSchool] = useState("");
  const [referral, setReferral] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const res = await fetch("/api/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // `referral` was accepted by the API and never sent by this form, so
      // every signup landed with a null source. It is the only attribution
      // Syla has: the launch plan is student creators, campus channels, and
      // word of mouth (docs/PRODUCT.md §38), and none of those arrive with a
      // referrer header worth trusting.
      body: JSON.stringify({ email, school, referral, note }),
    });
    setState(res.ok ? "done" : "error");
  }

  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-md">
        <Wordmark height={34} className="mb-7 block" />

        {state === "done" ? (
          <div className="glass-strong rounded-2xl p-6">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent-ink">
              <Check size={18} />
            </div>
            <h1 className="mt-3.5 text-[20px] font-medium tracking-[-0.01em]">You are on the list</h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
              Syla is in a small private beta while we get retrieval right on real courses. We will
              email <span className="text-ink">{email}</span> when there is a spot.
            </p>
          </div>
        ) : (
          <div className="glass-strong rounded-2xl p-6">
            <h1 className="text-[24px] font-medium leading-tight tracking-[-0.02em]">
              Your classes, inside ChatGPT
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-ink-soft">
              Connect Canvas once. Then ask the AI you already use what is due, what changed, or
              where your professor explained something, and get an answer with the slide number.
            </p>

            <form onSubmit={submit} className="mt-6 space-y-3">
              <div>
                <label htmlFor="email" className="label-mono mb-2 block">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                  className="w-full rounded-xl border border-line bg-field px-3.5 py-2.5 text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
              </div>

              <div>
                <label htmlFor="school" className="label-mono mb-2 block">
                  School
                </label>
                <input
                  id="school"
                  value={school}
                  onChange={(e) => setSchool(e.target.value)}
                  placeholder="Search for your school"
                  className="w-full rounded-xl border border-line bg-field px-3.5 py-2.5 text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
              </div>

              <div>
                <label htmlFor="referral" className="label-mono mb-2 block">
                  How did you hear about Syla?
                </label>
                <input
                  id="referral"
                  value={referral}
                  onChange={(e) => setReferral(e.target.value)}
                  placeholder="TikTok, a friend, Reddit..."
                  className="w-full rounded-xl border border-line bg-field px-3.5 py-2.5 text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
              </div>

              <div>
                <label htmlFor="note" className="label-mono mb-2 block">
                  What would you use it for?
                </label>
                <textarea
                  id="note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="The class that's kicking my ass right now is..."
                  className="w-full resize-none rounded-xl border border-line bg-field px-3.5 py-2.5 text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
              </div>

              <button
                type="submit"
                disabled={state === "sending"}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink disabled:opacity-60"
              >
                {state === "sending" && <Loader2 size={14} className="animate-spin" />}
                {state === "sending" ? "Joining..." : "Request access"}
              </button>

              {state === "error" && (
                <p className="rounded-xl border border-bad-line bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
                  Something went wrong. Try again in a moment.
                </p>
              )}
            </form>
          </div>
        )}

        <p className="mt-4 px-1 text-[12.5px] leading-relaxed text-ink-faint">
          Already invited?{" "}
          <Link href="/login" className="text-accent-ink hover:text-accent">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
