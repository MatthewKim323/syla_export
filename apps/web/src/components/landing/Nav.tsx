import Link from "next/link";
import { Wordmark } from "@/components/ui";
import { NavScroll } from "./NavScroll";

/**
 * The landing page's header.
 *
 * A pill that is always a pill. At the top of the page it has no background,
 * so it reads as loose type floating over the hero; once the page moves it
 * fades in a fill, a hairline and a shadow, and the shape that was always there
 * becomes visible. See `.navbar-pill` in globals.css for why nothing about the
 * geometry animates.
 *
 * Layout is logo, links, action, with the links optically centred by giving the
 * two outer groups equal flex rather than absolutely positioning the middle.
 * Absolute centring looks identical until the logo or the button changes width,
 * and then it silently overlaps.
 *
 * The mark is the drawn lockup, not a letter in a rounded square. Three
 * different logo treatments were in use across the public surfaces, which is
 * the kind of drift a stranger reads as an unfinished product before they have
 * read a word of copy.
 */

const LINKS: { label: string; href: string }[] = [
  { label: "How it works", href: "#how" },
  { label: "Lecture notes", href: "#notes" },
  { label: "Pricing", href: "#pricing" },
  { label: "Privacy", href: "/privacy" },
];

export function Nav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 pt-2">
      <NavScroll />
      <div className="mx-auto w-full max-w-[76rem] px-6 sm:px-8">
        <nav
          data-navbar-pill
          data-scrolled="false"
          className="navbar-pill flex h-14 items-center gap-2"
        >
          <div className="flex flex-1 items-center">
            <Link href="/" aria-label="Syla" className="flex items-center pl-1">
              <Wordmark height={24} />
            </Link>
          </div>

          <div className="hidden items-center md:flex">
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full px-3 py-1.5 text-[14px] text-ink-soft transition hover:bg-[color:var(--row-hover)] hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-1 items-center justify-end">
            <Link
              href={signedIn ? "/home" : "/login"}
              className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              {signedIn ? "Open Syla" : "Sign in"}
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}
