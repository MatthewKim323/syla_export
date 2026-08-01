import Link from "next/link";
import { ArrowLeft, Puzzle } from "lucide-react";
import { LoadingShell, Skeleton } from "@/components/Skeleton";

/**
 * Connect shell.
 *
 * This file is not optional. A loading.tsx covers its own segment and every
 * child segment that lacks one, so without this the dashboard's "Semester"
 * shell would flash here on the way to /connect: the wrong page title, the
 * wrong stat cards, all of it. A ghost of the wrong screen is worse than no
 * ghost at all.
 *
 * The page is a Client Component with no server data, so this only shows while
 * its JavaScript chunk loads. Almost all of the content is fixed copy, so
 * almost all of it renders for real.
 */
export default function Loading() {
  return (
    <LoadingShell>
      <div className="aurora min-h-dvh">
        <main className="mx-auto max-w-xl px-6 pb-24 pt-12">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
          >
            <ArrowLeft size={14} /> Back
          </Link>

          <div className="label-mono mb-3 mt-6">Step 1 of 2</div>
          <h1 className="text-[32px] font-medium leading-tight tracking-[-0.02em]">
            Connect this browser
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
            Syla reads Canvas through the session you already have, in your own browser. That is why
            it needs an extension, and why it never asks for your Canvas password.
          </p>

          <div className="card mt-7 p-6">
            <div className="flex items-center gap-2 text-ink-soft">
              <Puzzle size={15} />
              <span className="label-mono">Pairing code</span>
            </div>
            {/* Matches the 38px code display it is replaced by, so the card
                does not resize when the code arrives. */}
            <Skeleton className="mt-4 h-[38px] w-56 rounded-[10px]" />
            <Skeleton className="mt-3.5 h-[13px] w-48" />
            <Skeleton className="mt-4 h-[31px] w-28 rounded-full" />
          </div>

          <div className="label-mono mb-3 mt-9">In Chrome</div>
          <ol className="card divide-y divide-[var(--color-line-soft)] p-1">
            {[
              "Open chrome://extensions and turn on Developer mode",
              "Click Load unpacked and select the apps/extension folder",
              "Click the Syla icon and enter the code above",
              "Open a tab where you are signed in to Canvas",
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-3.5">
                <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-ink">
                  {i + 1}
                </span>
                <span className="text-[14px] leading-relaxed text-ink-soft">{step}</span>
              </li>
            ))}
          </ol>
        </main>
      </div>
    </LoadingShell>
  );
}
