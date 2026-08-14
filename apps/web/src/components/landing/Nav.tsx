import Link from "next/link";
import { Wordmark } from "@/components/ui";
import { NavScroll } from "./NavScroll";
import type { SignupCta } from "@/lib/signups";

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
 *
 * ── The action is Request access, not Sign in ───────────────────────────────
 *
 * Sign in had the only filled pill, and "Request access" existed twice: in the
 * hero and in the closing beat, 6,600px apart. Everything between them, which
 * is the entire argument, offered no way to act on it.
 *
 * On a private-beta page the person who already has an account is the smaller
 * audience and the one who least needs a button, so the emphasis was backwards.
 * Requesting access is the primary action; signing in is a text link beside it.
 * Once a visitor is signed in there is nothing to request, so the pill becomes
 * Open Syla and the text link drops away.
 *
 * ── Mobile ─────────────────────────────────────────────────────────────────
 *
 * The links used to be `hidden md:flex` with nothing in their place, so a phone
 * got a logo and one button on a page 11,065px long: no way to reach pricing
 * short of scrolling past the whole argument.
 *
 * They move to a second row rather than into a drawer. Three links do not earn
 * a sheet, and `SURFACE.md` §6 reserves glass for the command palette and the
 * mobile rail, both of which are in the product. Privacy leaves the row because
 * it is already in the footer and it is the least likely of the three to be
 * wanted mid-scroll.
 */

const LINKS: { label: string; href: string }[] = [
  { label: "How it works", href: "#how" },
  { label: "Pricing", href: "#pricing" },
  { label: "Privacy", href: "/privacy" },
];

/** Privacy lives in the footer too, so the phone row carries the other two. */
const MOBILE_LINKS = LINKS.filter((l) => l.label !== "Privacy");

export function Nav({ signedIn, cta }: { signedIn: boolean; cta: SignupCta }) {
  return (
    <header className="fixed inset-x-0 top-0 z-50 pt-2">
      <NavScroll />
      <div className="mx-auto w-full max-w-[76rem] px-6 sm:px-8">
        <nav data-navbar-pill data-scrolled="false" className="navbar-pill">
          <div className="flex h-14 items-center gap-2">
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

            <div className="flex flex-1 items-center justify-end gap-4">
              {!signedIn && (
                <Link
                  href="/login"
                  className="hidden text-[14px] text-ink-soft transition hover:text-ink sm:inline"
                >
                  Sign in
                </Link>
              )}
              <Link
                href={signedIn ? "/home" : cta.href}
                className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-[14px] font-medium text-on-accent transition hover:bg-accent-ink"
              >
                {signedIn ? "Open Syla" : cta.label}
              </Link>
            </div>
          </div>

          {/* The phone's navigation. A second row inside the same pill, so the
              chrome stays one object rather than becoming a bar and a menu. */}
          <div className="flex items-center gap-1 border-t border-[var(--color-line-soft)] px-1 pb-1.5 pt-1.5 md:hidden">
            {MOBILE_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full px-2.5 py-1 text-[13px] text-ink-soft transition hover:bg-[color:var(--row-hover)] hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
            {!signedIn && (
              <Link
                href="/login"
                className="ml-auto rounded-full px-2.5 py-1 text-[13px] text-ink-soft transition hover:text-ink sm:hidden"
              >
                Sign in
              </Link>
            )}
          </div>
        </nav>
      </div>
    </header>
  );
}
