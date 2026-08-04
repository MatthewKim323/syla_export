import Link from "next/link";
import { ArrowLeft, BookOpen, MousePointerClick, Puzzle } from "lucide-react";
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
 * its JavaScript chunk loads. Nearly all of it is fixed copy and renders for
 * real; only the install card, whose contents depend on whether an install URL
 * is configured, is ghosted.
 *
 * Keep the steps here in step with page.tsx. A shell that describes an older
 * version of the page is a worse lie than a grey box.
 */

const STEPS = [
  { n: 1, title: "Add the extension to Chrome", icon: Puzzle },
  { n: 2, title: "Sign in from the extension", icon: MousePointerClick },
  { n: 3, title: "Pick your classes", icon: BookOpen },
];

export default function Loading() {
  return (
    <LoadingShell>
      <div className="aurora min-h-dvh">
        <main className="mx-auto max-w-xl px-6 pb-24 pt-12">
          <Link
            href="/home"
            className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
          >
            <ArrowLeft size={14} /> Back
          </Link>

          <div className="label-mono mb-3 mt-6">Set up</div>
          <h1 className="text-[32px] font-medium leading-tight tracking-[-0.02em]">
            Connect your classes
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">
            Syla reads Canvas through the session you already have, in your own browser. That is why
            it needs an extension, why it works at any school, and why it never asks for your Canvas
            password.
          </p>

          {STEPS.map((s) => (
            <section key={s.n} className="mt-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-[12px] font-semibold text-on-accent">
                  {s.n}
                </span>
                <h2 className="flex items-center gap-2 text-[17px] font-medium tracking-[-0.01em] text-ink">
                  <s.icon size={15} />
                  {s.title}
                </h2>
              </div>
              <div className="mt-3 pl-[34px]">
                <Skeleton className="h-[14px] w-full" />
                <Skeleton className="mt-2 h-[14px] w-4/5" />
              </div>
            </section>
          ))}
        </main>
      </div>
    </LoadingShell>
  );
}
