import Link from "next/link";
import { Wordmark } from "@/components/ui";
import { Shell } from "./Frame";
import type { SignupCta } from "@/lib/signups";

/**
 * The footer.
 *
 * Three columns, not Linear's six. They have six because they have six
 * products; padding a footer with routes that do not exist is the most obvious
 * tell that a company is smaller than its website, and every link below goes
 * somewhere real.
 *
 * The affiliation disclaimer lives here rather than only on the privacy policy,
 * which is where it was. The landing page is where the claim about ChatGPT and
 * The assistant connection is actually made, so it is where the disclaimer belongs.
 */

const columns = (cta: SignupCta): { title: string; links: { label: string; href: string }[] }[] => [
  {
    title: "Product",
    links: [
      { label: "How it works", href: "#how" },
      { label: "What it costs", href: "#pricing" },
      // Follows the door: "Request access" while signups are closed, sign-in
      // when they are open. A footer that sends people to wait for an invite
      // nobody needs is the quiet version of a dead link.
      ...(cta.href === "/login" ? [] : [{ label: cta.label, href: cta.href }]),
      { label: "Sign in", href: "/login" },
    ],
  },
  {
    title: "Trust",
    links: [
      { label: "Help", href: "/help" },
      { label: "Privacy policy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Refund policy", href: "/refunds" },
      { label: "What assistants can see", href: "/privacy#what-assistants-can-see" },
      { label: "Academic integrity", href: "#integrity" },
    ],
  },
  {
    title: "Contact",
    links: [{ label: "founder@usesyla.app", href: "mailto:founder@usesyla.app" }],
  },
];

export function Footer({ cta }: { cta: SignupCta }) {
  const COLUMNS = columns(cta);
  return (
    <footer className="border-t border-[var(--color-line-soft)] pb-14 pt-16">
      <Shell>
        <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Wordmark height={24} />
            <p className="mt-4 max-w-[26ch] text-[13px] leading-relaxed text-ink-faint">
              The academic context layer for AI.
            </p>
          </div>

          {COLUMNS.map((col) => (
            <div key={col.title}>
              <p className="label-fig mb-4">{col.title}</p>
              <ul className="space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-[13.5px] text-ink-soft transition hover:text-ink"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-[var(--color-line-soft)] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12.5px] text-ink-quiet">
            Syla is not affiliated with, endorsed by, or sponsored by Instructure, Canvas, or
            OpenAI.
          </p>
          <p className="shrink-0 font-mono text-[11px] uppercase tracking-[0.1em] text-ink-quiet">
            Syla · 2026
          </p>
        </div>
      </Shell>
    </footer>
  );
}
