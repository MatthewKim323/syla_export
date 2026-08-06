import Link from "next/link";
import { Plug } from "lucide-react";

/**
 * Shown until a real course exists.
 *
 * Deliberately not a skeleton or sample data. A dashboard that renders invented
 * courses to a signed-in student reads as a mockup and undermines every number
 * we show them later.
 */
export function NoCoursesYet() {
  return (
    <div className="card p-8 text-center">
      <div className="mx-auto grid h-10 w-10 place-items-center rounded-lg bg-accent-soft text-accent-ink">
        <Plug size={19} />
      </div>
      <h2 className="mt-4 text-[17px] font-medium tracking-[-0.01em] text-ink">
        No classes connected yet
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-ink-soft">
        Connect Canvas to add this term&apos;s classes.
      </p>
      <Link
        href="/connect"
        className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
      >
        <Plug size={13} /> Connect a class
      </Link>
    </div>
  );
}
