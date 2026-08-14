"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, MailCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-next";
import { Wordmark } from "@/components/ui";

/**
 * Sign in.
 *
 * No card. The content sits directly on the ground, centred in the viewport,
 * with more space around it than feels comfortable while writing it. That
 * restraint is the design: a sign-in screen has three elements, and putting a
 * bordered, shadowed panel around three elements is how it ends up looking like
 * a form rather than a threshold. It is also what docs/SURFACE.md §3.1 already
 * asks for everywhere else in the product, and this screen had not been swept.
 *
 * **One dominant action.** Google is a full-width, full-contrast button; the
 * magic link is folded behind a text link. Students have .edu Google accounts,
 * so this is genuinely the primary path rather than a guess, and starting there
 * means Gmail and Drive ingestion are later a scope request on an existing
 * grant instead of a new connection flow. Two equally weighted buttons make a
 * person choose before they have any basis to. One button and an escape hatch
 * does not.
 *
 * The ground is the theme's own canvas, so this is warm paper on a light
 * machine and warm near-black on a dark one, flat in both, with grain over it.
 * Nothing here is pinned to one theme.
 */
/** Google's mark. lucide dropped brand icons in v1, so this is inlined. */
function GoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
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

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string };

/**
 * How the email panel signs someone in.
 *
 * A link is the right default: nobody has a password until they deliberately
 * set one, so offering the field first would ask most people for a credential
 * that does not exist. A password is here because a link cannot be delivered
 * to someone who does not hold the inbox, which is the position every app
 * reviewer is in, and because an emailed link is a poor daily experience for
 * anyone signing in from a machine where their mail is not open.
 */
type EmailMode = "link" | "password";

export function LoginForm({ open }: { open: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [googleBusy, setGoogleBusy] = useState(false);
  /** The magic link is opt-in, so the screen opens with exactly one action. */
  const [emailOpen, setEmailOpen] = useState(false);
  const [mode, setMode] = useState<EmailMode>("link");
  const router = useRouter();
  // Sanitized at the single point it is read. Raw, router.push(next) after a
  // password sign-in navigated wherever the query string said, which makes the
  // real login page the front half of a phishing link.
  const next = safeNextPath(useSearchParams().get("next"));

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

    if (mode === "password") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });

      if (error) {
        setState({ kind: "error", message: error.message });
        return;
      }

      /*
       * There is no callback round trip here: the browser client already holds
       * the session. `refresh` is not optional, because every authenticated
       * screen is a server component and the cached render it would otherwise
       * reuse was produced for a signed-out request.
       */
      router.push(next ?? "/home");
      router.refresh();
      return;
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl() },
    });

    setState(error ? { kind: "error", message: error.message } : { kind: "sent" });
  }

  return (
    <div className="grain grid min-h-dvh place-items-center px-6 py-14">
      {/* The measure is set by the button, not the prose.
       *
       * Everything here is sized as a ratio of that button, because that is
       * what the eye actually compares: the reference this was built against
       * runs a stack roughly two thirds as tall as its button is wide, and the
       * first pass came out at one and a half times, which is what "too spaced
       * out" looks like when you measure it. The title also has to hold one
       * line at this width. Two lines of serif at the top of a screen with
       * four elements on it turns the heading into the subject of the page. */}
      <div className="arrive w-full max-w-[25rem] text-center">
        <Wordmark height={40} className="mx-auto mb-9 w-fit" />

        {state.kind === "sent" ? (
          <>
            <span className="mx-auto mb-5 grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent-ink">
              <MailCheck size={18} />
            </span>
            <h1 className="display text-[25px] leading-tight text-ink">Check your email</h1>
            <p className="mx-auto mt-2 max-w-[21rem] text-[13.5px] leading-relaxed text-ink-soft">
              We sent a sign-in link to <span className="text-ink">{email}</span>. It expires in
              an hour.
            </p>
            <button
              onClick={() => setState({ kind: "idle" })}
              className="mt-5 text-[13px] font-medium text-accent-ink transition hover:text-accent"
            >
              Use a different email
            </button>
          </>
        ) : (
          <>
            {/* Sized to hold one line rather than forced to with `nowrap`,
                which on a 360px phone would have overflowed the viewport
                instead of wrapping. It fits at both steps; if a longer string
                ever lands here it wraps, which is the failure worth having. */}
            <h1 className="display text-[22px] leading-[1.2] tracking-[-0.012em] text-ink sm:text-[25px]">
              Your classes, inside ChatGPT
            </h1>
            {/* Short enough to hold one line at this measure. The previous
                wording wrapped and left "it." alone on the second line, and a
                one-word orphan under a heading is the loudest small mistake a
                screen this empty can make. */}
            <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
              Sign in to connect Canvas and your assistants.
            </p>

            {/* The one action.
             *
             * Deliberately not `bg-accent`. On a light ground the brand navy is
             * already a near-black slab and this looks identical; on a dark one
             * the accent lifts to #8F8FF0 (apps/web/AGENTS.md, because indigo
             * vanishes on near-black) and a pale blue button reads soft where
             * this wants to be the most present thing on the screen. Inverted
             * ink is a near-black slab on paper and a white one on dark, which
             * is maximum contrast in both directions.
             *
             * This is the one place in the product a primary fill is not the
             * accent. It is a signed-out screen with a single action and no
             * other brand colour competing, so the fill is carrying hierarchy
             * rather than identity. */}
            <button
              onClick={signInWithGoogle}
              disabled={googleBusy}
              className="mt-7 inline-flex h-[50px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-ink text-[14.5px] font-medium text-canvas shadow-[var(--shadow-card)] transition hover:opacity-90 disabled:opacity-60"
            >
              {googleBusy ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                // On its own white disc. Google's mark is four fixed brand
                // colours that need a light ground, and in light mode the
                // button under it is near-black. In dark mode the button is
                // already white, so the disc is simply invisible: one element
                // that is correct in both beats branching on the theme.
                <span className="grid h-[22px] w-[22px] place-items-center rounded-full bg-white">
                  <GoogleMark />
                </span>
              )}
              {googleBusy ? "Opening Google..." : "Continue with Google"}
            </button>

            {emailOpen ? (
              <form onSubmit={onSubmit} className="mt-3 space-y-3">
                <label htmlFor="email" className="sr-only">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  autoComplete="email"
                  className="h-[46px] w-full rounded-[14px] border border-line bg-field px-4 text-center text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
                {mode === "password" && (
                  <>
                    <label htmlFor="password" className="sr-only">
                      Password
                    </label>
                    <input
                      id="password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      autoComplete="current-password"
                      className="h-[46px] w-full rounded-[14px] border border-line bg-field px-4 text-center text-[14px] outline-none transition placeholder:text-ink-faint focus:border-accent focus:ring-4 focus:ring-accent-soft"
                    />
                  </>
                )}
                <button
                  type="submit"
                  disabled={state.kind === "sending"}
                  className="inline-flex h-[46px] w-full items-center justify-center gap-2 rounded-[14px] border border-line bg-card text-[13.5px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-60"
                >
                  {state.kind === "sending" && <Loader2 size={14} className="animate-spin" />}
                  {state.kind === "sending"
                    ? mode === "password"
                      ? "Signing in..."
                      : "Sending..."
                    : mode === "password"
                      ? "Sign in"
                      : "Send a sign-in link"}
                </button>
                {/* Sits inside the form so it reads as a property of this
                    choice rather than a fourth option on the page. Switching
                    clears the password: carrying a typed credential across a
                    mode change is how a stale value ends up submitted against
                    an address the person has since corrected. */}
                <button
                  type="button"
                  onClick={() => {
                    setMode(mode === "password" ? "link" : "password");
                    setPassword("");
                    setState({ kind: "idle" });
                  }}
                  className="mx-auto block text-[12.5px] text-ink-faint transition hover:text-ink"
                >
                  {mode === "password" ? "Email me a link instead" : "Use a password instead"}
                </button>
              </form>
            ) : (
              <button
                onClick={() => setEmailOpen(true)}
                className="mt-3.5 text-[13px] text-ink-faint transition hover:text-ink"
              >
                Use email instead
              </button>
            )}

            {state.kind === "error" && (
              <p className="mt-4 rounded-xl border border-bad-line bg-bad-soft px-4 py-3 text-left text-[13px] leading-relaxed text-bad">
                {state.message}
              </p>
            )}
          </>
        )}

        {/* The quiet floor of the page: what a person needs if the button above
            is not for them, and nothing else.

            One line, because it was two, and two lines of small grey text under
            a single button is a paragraph the eye has to process on a screen
            whose whole point is that there is nothing to process. The Canvas
            password line moved to its own quieter line rather than being cut:
            it is the first objection anyone has and dropping it to save a row
            would be trading the wrong thing for tidiness. */}
        {/* The one sentence a stranger reads before deciding whether this is
            for them. While the door is shut it has to say so and offer the
            waitlist; once it is open, saying "invite-only" to somebody who
            just arrived from a video is a conversion rate of zero. */}
        <p className="mt-8 text-[12.5px] leading-relaxed text-ink-quiet">
          {open ? (
            <>Free for one class. No card needed.</>
          ) : (
            <>
              Invite-only right now.{" "}
              <Link
                href="/waitlist"
                className="text-ink-faint underline-offset-4 transition hover:text-ink hover:underline"
              >
                Request access
              </Link>
            </>
          )}
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-quiet">
          Syla never receives your Canvas password.
        </p>
      </div>
    </div>
  );
}
