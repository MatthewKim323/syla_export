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
      <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent-ink">
        <Plug size={19} />
      </div>
      <h2 className="mt-4 text-[17px] font-medium tracking-[-0.01em] text-ink">
        No classes connected yet
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-[14px] leading-relaxed text-ink-soft">
        Install the Syla extension and sign in with it. Syla reads your courses through the Canvas
        session you already have, then builds a Brain for each one.
      </p>
      <Link
        href="/connect"
        className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
      >
        <Plug size={13} /> Connect a class
      </Link>
    </div>
  );
}
