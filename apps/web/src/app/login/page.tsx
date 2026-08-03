"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { Loader2, MailCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type State = { kind: "idle" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

/** Google's mark. lucide dropped brand icons in v1, so this is inlined. */
function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}

function LoginForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [googleBusy, setGoogleBusy] = useState(false);
  const next = useSearchParams().get("next");

  /**
   * Where Supabase sends the browser back to. Both providers land on the same
   * callback, and `next` rides along so an extension authorize request that
   * detoured through sign-in resumes where it left off.
   */
  function callbackUrl() {
    const callback = new URL("/auth/callback", location.origin);
    if (next) callback.searchParams.set("next", next);
    return callback.toString();
  }

  async function signInWithGoogle() {
    setGoogleBusy(true);
    setState({ kind: "idle" });

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl() },
    });

    // On success the browser is already navigating away, so only failure
    // returns here.
    if (error) {
      setState({ kind: "error", message: error.message });
      setGoogleBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState({ kind: "sending" });

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl() },
    });

    setState(error ? { kind: "error", message: error.message } : { kind: "sent" });
  }

  return (
    <div className="aurora grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-sm">
        {/* The drawn lockup rather than a mark beside typed text. This is the
            first screen anybody sees, and the one place worth the bytes. */}
        <Image
          src="/wordmark@2x.png"
          alt="Syla"
          width={516}
          height={192}
          priority
          className="mb-7 h-[34px] w-auto"
        />

        {state.kind === "sent" ? (
          <div className="glass-strong rounded-2xl p-6">
            <MailCheck size={20} className="text-accent" />
            <h1 className="mt-3 text-[19px] font-medium tracking-[-0.01em]">Check your email</h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
              We sent a sign-in link to <span className="text-ink">{email}</span>. It expires in an
              hour.
            </p>
            <button
              onClick={() => setState({ kind: "idle" })}
              className="mt-4 text-[13px] font-medium text-accent-ink hover:text-accent"
            >
              Use a different email
            </button>
          </div>
        ) : (
          <div className="glass-strong rounded-2xl p-6">
            <h1 className="text-[22px] font-medium leading-tight tracking-[-0.02em]">
              Your classes, inside ChatGPT
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-ink-soft">
              Connect Canvas once. Then talk to the AI you already use like it understands your
              semester.
            </p>

            {/* Primary path. Students have .edu Google accounts, and starting
                on Google means Gmail and Drive ingestion are later a scope
                request on an existing grant, not a new connection flow. */}
            <button
              onClick={signInWithGoogle}
              disabled={googleBusy}
              className="mt-5 inline-flex w-full items-center justify-center gap-2.5 rounded-full border border-line bg-white px-4 py-2.5 text-[14px] font-medium text-ink transition hover:bg-sidebar disabled:opacity-60"
            >
              {googleBusy ? <Loader2 size={15} className="animate-spin" /> : <GoogleMark />}
              {googleBusy ? "Opening Google..." : "Continue with Google"}
            </button>

            <div className="my-4 flex items-center gap-3">
              <div className="rule-fade flex-1" />
              <span className="label-mono">or</span>
              <div className="rule-fade flex-1" />
            </div>

            <form onSubmit={onSubmit}>
              <label htmlFor="email" className="label-mono mb-2 block">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@ucsb.edu"
                autoComplete="email"
                className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
              />

              <button
                type="submit"
                disabled={state.kind === "sending"}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-[14px] font-medium text-white transition hover:bg-accent-ink disabled:opacity-60"
              >
                {state.kind === "sending" && <Loader2 size={14} className="animate-spin" />}
                {state.kind === "sending" ? "Sending..." : "Send sign-in link"}
              </button>

              {state.kind === "error" && (
                <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-red-800">
                  {state.message}
                </p>
              )}
            </form>
          </div>
        )}

        <p className="mt-4 px-1 text-[12.5px] leading-relaxed text-ink-faint">
          Syla is invite-only right now.{" "}
          <a href="/waitlist" className="text-accent-ink hover:text-accent">
            Request access
          </a>
          . It never receives your Canvas password.
        </p>
      </div>
    </div>
  );
}
