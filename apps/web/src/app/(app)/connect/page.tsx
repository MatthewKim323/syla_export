import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  MessageSquare,
  Plug,
  Puzzle,
} from "lucide-react";
import { loadOnboarding, type OnboardingStep } from "@/lib/onboarding";
import { PairingCode } from "@/components/PairingCode";
import { AcademicProfileForm } from "@/components/AcademicProfileForm";
import { getAccount } from "@/lib/queries";
import { getCurrentTerm } from "@/lib/queries";
import { TermConfirmationForm } from "@/components/TermConfirmationForm";

export const dynamic = "force-dynamic";

/**
 * Getting a student from an account to a class their assistant can read.
 *
 * Every step knows whether it is done, and knows it from rows that only exist
 * because the thing happened: a device, a course, an OAuth grant, an activity
 * record. The version this replaced was fixed steps with no state at all, so
 * closing the tab lost your place and a second machine told you to redo work
 * the account had already finished.
 *
 * Completed steps collapse to a line of evidence rather than vanishing. A
 * student who cannot see what Syla thinks it has cannot tell a finished step
 * from a skipped one.
 */

const EXTENSION_URL = process.env.NEXT_PUBLIC_EXTENSION_URL;

function Step({
  n,
  title,
  icon: Icon,
  state,
  children,
}: {
  n: number;
  title: string;
  icon: React.ComponentType<{ size?: number }>;
  state: OnboardingStep;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-7">
      <div className="flex items-center gap-2.5">
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${
            state.done ? "bg-accent-soft text-accent-ink" : "bg-accent text-on-accent"
          }`}
        >
          {state.done ? <Check size={13} strokeWidth={2.6} /> : n}
        </span>
        <h2
          className={`flex items-center gap-2 text-[16px] font-medium tracking-[-0.01em] ${
            state.done ? "text-ink-soft" : "text-ink"
          }`}
        >
          <Icon size={15} />
          {title}
        </h2>
      </div>

      <div className="mt-2.5 pl-[34px]">
        {state.done ? (
          // The evidence, not the instructions. Re-reading how to install an
          // extension you have already installed is noise.
          <p className="text-[13px] text-ink-faint">{state.detail}</p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

export default async function ConnectPage() {
  const [steps, account, currentTerm] = await Promise.all([
    loadOnboarding(),
    getAccount(),
    getCurrentTerm(),
  ]);

  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-xl px-6 pb-24 pt-12">
        <Link
          href="/home"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
        >
          <ArrowLeft size={14} /> Back
        </Link>

        <div className="label-mono mb-2.5 mt-6">Set up</div>
        <h1 className="display text-[32px] leading-[1.15] text-ink">
          {steps.complete ? "You are connected" : "Connect your classes"}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
          {steps.complete
            ? "Canvas and ChatGPT are connected."
            : "Set up your school, Canvas, and ChatGPT."}
        </p>

        <Step n={1} title="Set your school calendar" icon={BookOpen} state={steps.profile}>
          <AcademicProfileForm
            institution={account?.institution ?? ""}
            institutionUnitId={account?.institutionUnitId ?? null}
            calendar={account?.academicCalendar ?? null}
          />
        </Step>

        <Step n={2} title="Add and sign in to the extension" icon={Puzzle} state={steps.extension}>
          {EXTENSION_URL ? (
            <a
              href={EXTENSION_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              <Puzzle size={13} /> Add Syla to Chrome
            </a>
          ) : (
            <div className="card px-5 py-4">
              <p className="text-[13.5px] leading-relaxed text-ink-soft">
                Syla is in a private beta and the Chrome listing is still in review. We will email
                you an install link at your account address as soon as it is live.
              </p>
              <details className="group mt-3">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-soft transition hover:text-ink">
                  <ChevronDown size={13} className="transition group-open:rotate-180" />I have the
                  extension folder already
                </summary>
                <ol className="mt-3 space-y-1.5 pl-1 text-[13px] leading-relaxed text-ink-faint">
                  <li>1. Open chrome://extensions and turn on Developer mode</li>
                  <li>2. Click Load unpacked and select the extension folder</li>
                  <li>3. Pin Syla so the icon stays in your toolbar</li>
                </ol>
              </details>
            </div>
          )}
          <p className="mt-3 text-[14px] text-ink-soft">
            Open Syla from the Chrome toolbar and sign in.
          </p>
          <PairingCode />
        </Step>

        <Step n={3} title="Pick your classes" icon={BookOpen} state={steps.classes}>
          <p className="text-[14px] leading-relaxed text-ink-soft">
            Open Canvas, choose this term&apos;s classes, then sync.
          </p>
        </Step>

        <Step n={4} title="Confirm your current term" icon={BookOpen} state={steps.term}>
          {currentTerm ? (
            <>
              <p className="mb-3 text-[14px] leading-relaxed text-ink-soft">
                Detected <strong className="text-ink">{currentTerm.label}</strong>. Confirm its last day.
              </p>
              <TermConfirmationForm
                termId={currentTerm.id}
                initialEnd={currentTerm.endsOn ?? ""}
              />
            </>
          ) : (
            <p className="text-[14px] leading-relaxed text-ink-soft">
              Sync a current Canvas class first. Syla will detect the term from that class.
            </p>
          )}
        </Step>

        <Step n={5} title="Connect ChatGPT" icon={Plug} state={steps.assistant}>
          <p className="text-[14px] leading-relaxed text-ink-soft">
            Add the URL from{" "}
            <Link href="/connections" className="text-accent-ink hover:text-accent">
              Connections
            </Link>{" "}
            as a custom connector in ChatGPT.
          </p>
        </Step>

        <Step n={6} title="Ask your first question" icon={MessageSquare} state={steps.firstAnswer}>
          <p className="text-[14px] leading-relaxed text-ink-soft">
            Ask what is due this week or explain something from a recent lecture.
          </p>
        </Step>

        {/* docs/PLAN.md §8 makes this the measurement that decides whether the
            wedge is right: past five minutes the extension requirement costs
            more than the context layer is worth. Derived from timestamps that
            already exist, so it cannot drift from what happened. */}
        {steps.minutesToFirstAnswer !== null && (
          <div className="mt-9 rounded-2xl border border-line bg-sidebar px-5 py-4">
            <p className="text-[13px] leading-relaxed text-ink-soft">
              Install to first answer took{" "}
              <strong className="text-ink">
                {steps.minutesToFirstAnswer}{" "}
                {steps.minutesToFirstAnswer === 1 ? "minute" : "minutes"}
              </strong>
              .
            </p>
          </div>
        )}

      </main>
    </div>
  );
}
