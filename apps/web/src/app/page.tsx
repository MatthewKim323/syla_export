import Link from "next/link";
import { ArrowRight, Check, FileText, Lock, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

/**
 * The landing page.
 *
 * One job: make a student understand, before they scroll, that this is not
 * another chatbot. Everything else on this page is in service of that, because
 * "AI for students" is a category so crowded that being mistaken for the rest
 * of it is the default outcome rather than a risk.
 *
 * The argument runs in one line and the page never leaves it: you already use
 * ChatGPT, it does not know what class you are in, Syla is the part that does.
 * The product surface below the hero is a real answer with a real citation,
 * because the citation is the whole difference and describing it is weaker than
 * showing it.
 *
 * Public. The proxy exempts `/` specifically: a landing page that redirects a
 * stranger to a sign-in form has failed at the only thing it was for.
 */

export const metadata = {
  title: "Syla — your classes, inside ChatGPT",
  description:
    "Connect your Canvas courses once. ChatGPT and Claude answer from your actual lecture slides, with the file and page they came from.",
};

export const dynamic = "force-dynamic";

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="label-mono mb-5">{children}</p>;
}

/**
 * The screenshot that is not a screenshot.
 *
 * A real exchange, rendered rather than captured, so it stays sharp, stays
 * legible on a phone, and cannot go stale against a redesign of ChatGPT. The
 * citation row is the point of the whole component: an answer without it is
 * indistinguishable from what a student already gets for free.
 */
function AnswerSurface() {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--color-line-soft)] px-5 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-line)]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-line)]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-line)]" />
        <span className="label-mono ml-2">chatgpt.com</span>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <span className="text-[11px] font-medium text-accent-ink">Syla · ECON 10A</span>
        </span>
      </div>

      <div className="space-y-5 px-5 py-6 sm:px-7 sm:py-8">
        <div className="flex justify-end">
          <p className="max-w-[80%] rounded-2xl bg-surface-2 px-4 py-2.5 text-[14.5px] leading-relaxed text-ink">
            wait what did he say about the substitution effect
          </p>
        </div>

        <div className="space-y-3">
          <p className="text-[14.5px] leading-relaxed text-ink">
            Your lecture defines it as the change in consumption from a price change{" "}
            <span className="italic">holding utility constant</span> — you slide along the same
            indifference curve to the new price ratio. It&apos;s separated from the income effect,
            which is the shift to a different curve.
          </p>
          <p className="text-[14.5px] leading-relaxed text-ink-soft">
            Your professor works the Giffen case on the next slide, where the income effect is
            large enough to reverse the sign.
          </p>

          <div className="flex flex-wrap gap-2 pt-1">
            {[
              ["9. Substitution and Income Effects.pdf", "p13"],
              ["9. Substitution and Income Effects.pdf", "p8"],
            ].map(([file, page], i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1.5"
              >
                <FileText size={11} className="shrink-0 text-accent" />
                <span className="text-[12px] text-ink-soft">{file}</span>
                <span className="label-mono">{page}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="label-mono mb-3">{n}</div>
      <h3 className="text-[19px] font-medium tracking-[-0.01em] text-ink">{title}</h3>
      <p className="mt-2 text-[14.5px] leading-relaxed text-ink-soft">{children}</p>
    </div>
  );
}

export default async function LandingPage() {
  // Only to decide what the nav button says. A returning student should not be
  // asked to sign in to a thing they are already signed in to.
  let signedIn = false;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    signedIn = !!user;
  } catch {
    // The landing page renders for strangers. A failure to check a session
    // they do not have must not take the page down.
  }

  return (
    <div className="aurora min-h-dvh">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Syla">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <span className="text-[15px] font-semibold">S</span>
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em] text-ink">Syla</span>
        </Link>
        <nav className="flex items-center gap-5">
          <Link
            href="/privacy"
            className="text-[13.5px] text-ink-soft transition hover:text-ink"
          >
            Privacy
          </Link>
          <Link
            href={signedIn ? "/home" : "/login"}
            className="rounded-full bg-accent px-4 py-2 text-[13.5px] font-medium text-on-accent transition hover:bg-accent-ink"
          >
            {signedIn ? "Open Syla" : "Sign in"}
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-28">
        {/* --- hero ------------------------------------------------------- */}
        <section className="pt-14 sm:pt-20">
          <div className="mx-auto max-w-[46rem] text-center">
            <Eyebrow>For students who already use ChatGPT</Eyebrow>
            <h1 className="display text-[clamp(2.35rem,5.4vw,3.9rem)] leading-[1.04] text-ink">
              Your classes, inside the AI you already use.
            </h1>
            <p className="mx-auto mt-6 max-w-[34rem] text-[17px] leading-relaxed text-ink-soft">
              Connect Canvas once. ChatGPT and Claude start answering from your actual lecture
              slides, readings, and deadlines, and tell you which file and page they got it from.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <Link
                href="/waitlist"
                className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink"
              >
                Request access <ArrowRight size={14} />
              </Link>
              <Link
                href="/login"
                className="text-[13.5px] text-accent-ink transition hover:text-accent"
              >
                Already have an account
              </Link>
            </div>
            {/* Said in the hero rather than in a FAQ, because it is the first
                objection and the one that stops people signing up. */}
            <p className="mx-auto mt-5 max-w-[30rem] text-[13px] leading-relaxed text-ink-faint">
              Syla never sees your Canvas password. It reads through the session already open in
              your own browser, only for the classes you pick.
            </p>
          </div>

          <div className="mt-14 sm:mt-20">
            <AnswerSurface />
          </div>
        </section>

        {/* --- the distinction -------------------------------------------- */}
        <section className="mt-28">
          <div className="mx-auto max-w-[42rem] text-center">
            <Eyebrow>What this is not</Eyebrow>
            <h2 className="display text-[clamp(1.7rem,3.4vw,2.4rem)] leading-tight text-ink">
              Syla is not another chatbot.
            </h2>
            <p className="mt-5 text-[15.5px] leading-relaxed text-ink-soft">
              You do not need a second assistant, and you would not use one. You need the one you
              already talk to every day to stop guessing about your semester. Syla is the layer
              underneath it: the part that knows what your professor actually posted.
            </p>
          </div>
        </section>

        {/* --- how ---------------------------------------------------------- */}
        <section className="mt-24 grid gap-10 sm:grid-cols-3">
          <Step n="01" title="Connect Canvas once">
            A browser extension reads your courses using the Canvas session you already have. You
            pick which classes. Nothing is submitted, posted, or changed.
          </Step>
          <Step n="02" title="It stays current on its own">
            Syla re-checks every few hours. When a deadline moves or a new problem set appears, it
            notices, and tells you rather than waiting to be asked.
          </Step>
          <Step n="03" title="Ask in ChatGPT or Claude">
            No new app to open. Your assistant gains access to the material, and every answer
            names the file and page it came from.
          </Step>
        </section>

        {/* --- proof -------------------------------------------------------- */}
        <section className="mt-28">
          <div className="mx-auto mb-10 max-w-[42rem] text-center">
            <Eyebrow>Why the citation matters</Eyebrow>
            <h2 className="display text-[clamp(1.7rem,3.4vw,2.4rem)] leading-tight text-ink">
              A confident wrong answer is worse than no answer.
            </h2>
            <p className="mt-5 text-[15.5px] leading-relaxed text-ink-soft">
              General models are fluent about your subject and know nothing about your course. They
              will invent a due date, a grading policy, or a definition your professor never used,
              and sound certain doing it. Syla answers from the documents themselves, and when your
              materials do not cover something, it says so instead of filling the gap.
            </p>
          </div>

          <div className="card divide-y divide-[var(--color-line-soft)] p-1">
            {[
              [
                RefreshCw,
                "It knows when something changed",
                "A midterm moved a week earlier is the kind of thing you find out too late. Syla compares every sync against the last one.",
              ],
              [
                FileText,
                "It knows what it does not have",
                "If your professor never posted the study guide, Syla tells you that rather than describing one.",
              ],
              [
                Lock,
                "It stays yours",
                "No selling, no advertising, nothing shown to your school or your instructor. Delete a class, or everything, whenever you want.",
              ],
            ].map(([Icon, title, body], i) => {
              const I = Icon as React.ComponentType<{ size?: number; className?: string }>;
              return (
                <div key={i} className="flex items-start gap-4 px-5 py-5">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <I size={15} />
                  </span>
                  <div>
                    <div className="text-[15px] font-medium text-ink">{title as string}</div>
                    <p className="mt-1 text-[14px] leading-relaxed text-ink-soft">
                      {body as string}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* --- close -------------------------------------------------------- */}
        <section className="mt-28">
          <div className="mx-auto max-w-[38rem] text-center">
            <h2 className="display text-[clamp(1.7rem,3.4vw,2.4rem)] leading-tight text-ink">
              Set it up once, at the start of a term.
            </h2>
            <p className="mt-4 text-[15.5px] leading-relaxed text-ink-soft">
              Then stop explaining your semester to a model that has never seen it.
            </p>
            <Link
              href="/waitlist"
              className="mt-8 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              Request access <ArrowRight size={14} />
            </Link>
            <p className="mt-4 inline-flex items-center gap-1.5 text-[13px] text-ink-faint">
              <Check size={12} /> Free while Syla is in early access
            </p>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 border-t border-[var(--color-line-soft)] px-6 py-8">
        <span className="text-[13px] text-ink-faint">Syla</span>
        <div className="flex items-center gap-5">
          <Link href="/privacy" className="text-[13px] text-ink-faint transition hover:text-ink">
            Privacy
          </Link>
          <Link href="/login" className="text-[13px] text-ink-faint transition hover:text-ink">
            Sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
