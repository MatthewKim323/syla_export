"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  Activity,
  BookOpen,
  ChevronLeft,
  LayoutGrid,
  LogOut,
  Loader2,
  Menu,
  Plug,
  Settings,
} from "lucide-react";
import type { Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/client";
import { CourseTree } from "@/components/CourseTree";
import { Wordmark } from "@/components/ui";
import type { RailTerm } from "@/lib/queries";

const NAV = [
  { href: "/", label: "Semester", icon: LayoutGrid, exact: true },
  { href: "/courses", label: "Courses", icon: BookOpen },
  // Where the counts went when the semester page stopped opening with them.
  { href: "/health", label: "Health", icon: Activity },
  { href: "/connections", label: "Connections", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

const SIDEBAR_WIDTH = 252;
const SIDEBAR_COLLAPSED_WIDTH = 60;
const NAV_LABEL_WIDTH = 132;

const EASE = [0.2, 0.9, 0.18, 1] as const;
const SIDEBAR_TRANSITION = { type: "tween" as const, duration: 0.5, ease: EASE };
const HIGHLIGHT_TRANSITION = {
  type: "tween" as const,
  duration: 0.34,
  ease: [0.22, 1, 0.36, 1] as const,
};

const REVEAL = {
  opacity: { duration: 0.2, delay: 0.3, ease: EASE },
  x: { duration: 0.3, delay: 0.24, ease: EASE },
  filter: { duration: 0.26, delay: 0.26, ease: EASE },
  width: SIDEBAR_TRANSITION,
};
const HIDE = {
  opacity: { duration: 0.12, ease: EASE },
  x: { duration: 0.2, ease: EASE },
  filter: { duration: 0.16, ease: EASE },
  width: { duration: 0.3, ease: EASE },
};

/**
 * Reports its Link's pending state to the sidebar.
 *
 * `useLinkStatus` only works inside a Link descendant, so this renders nothing
 * and exists purely to lift the signal out. It self-clears when the navigation
 * commits or gets interrupted, which hand-rolled click state does not: a
 * navigation the user abandons by clicking elsewhere would otherwise leave the
 * highlight stranded on a tab they never landed on.
 *
 * Pending stays false when the route was already prefetched. That is correct.
 * The transition commits in a frame or two and pathname keeps up on its own.
 */
function NavPending({
  href,
  onChange,
}: {
  href: string;
  onChange: (href: string, pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    onChange(href, pending);
  }, [href, pending, onChange]);
  return null;
}

export function Sidebar({
  email,
  tier,
  terms,
}: {
  email: string;
  tier: Tier;
  terms: RailTerm[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  // Separate from `collapsed`, which is the desktop icon-rail state. Sharing
  // one flag would mean collapsing on a laptop hid the rail on a phone.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const contentTransition = collapsed ? HIDE : REVEAL;

  // Navigating closes the sheet. Without this, tapping a class on a phone
  // leaves the rail sitting over the page it just opened.
  //
  // Adjusted during render rather than in an effect. React's own guidance for
  // "reset state when a prop changes" is exactly this shape: an effect would
  // paint the new route with the sheet still over it and then close it a frame
  // later, which is a visible flash rather than a clean transition.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (sheetOpen) setSheetOpen(false);
  }

  // Stable, or NavPending's effect would re-fire every render and loop.
  const handlePending = useCallback((href: string, pending: boolean) => {
    setPendingHref((prev) => (pending ? href : prev === href ? null : prev));
  }, []);

  // The tab the URL says we are on. Course detail pages live under /courses,
  // so a prefix match keeps Courses lit while reading one.
  const settled =
    NAV.find((i) => (i.exact ? pathname === i.href : pathname.startsWith(i.href)))?.href ?? null;

  // Move the highlight the moment a tab is clicked rather than when the server
  // answers. On a slow connection the old behaviour left the highlight on the
  // previous tab for the whole round trip, so the click read as ignored.
  const activeHref = pendingHref ?? settled;

  async function signOut() {
    setSigningOut(true);
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Below lg the rail is off-canvas, so something has to open it. A fixed
          button rather than a bar: a full-width header would cost 56px of
          vertical space on the screen that has the least of it. */}
      <button
        onClick={() => setSheetOpen(true)}
        aria-label="Open navigation"
        className="glass-strong fixed left-3 top-3 z-30 grid h-10 w-10 place-items-center rounded-[14px] text-ink-soft lg:hidden"
      >
        <Menu size={18} strokeWidth={1.9} />
      </button>

      {/* The scrim only exists on small screens, where the rail floats over the
          content rather than sitting beside it. */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-40 bg-scrim lg:hidden"
          onClick={() => setSheetOpen(false)}
          role="presentation"
        />
      )}

      <motion.aside
        initial={false}
        animate={{ width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH }}
        transition={SIDEBAR_TRANSITION}
        className={`z-40 flex h-screen shrink-0 flex-col overflow-hidden border-r border-line bg-sidebar max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:transition-transform max-lg:duration-300 ${
          sheetOpen ? "max-lg:translate-x-0" : "max-lg:-translate-x-full"
        }`}
        style={{ willChange: "width" }}
      >
      <motion.div
        initial={false}
        animate={{ paddingLeft: collapsed ? 10 : 16, paddingRight: collapsed ? 10 : 16 }}
        transition={SIDEBAR_TRANSITION}
        className="flex h-[64px] items-center justify-between"
      >
        <motion.div
          initial={false}
          animate={{
            width: collapsed ? 0 : 72,
            opacity: collapsed ? 0 : 1,
            x: collapsed ? -10 : 0,
            filter: collapsed ? "blur(7px)" : "blur(0px)",
          }}
          transition={contentTransition}
          className="min-w-0 overflow-hidden"
          aria-hidden={collapsed}
          style={{ pointerEvents: collapsed ? "none" : "auto" }}
        >
          <Link href="/" className="flex items-center" aria-label="Syla home">
            {/* The drawn lockup, not the mark beside typed text. The wordmark
                is set art with its own spacing and weight, and pairing the mark
                with an interface font approximates it badly. Two cuts, swapped
                on the system theme: the light-ground drawing is dark ink and
                would disappear on the dark rail. */}
            <Wordmark height={22} />
          </Link>
        </motion.div>

        <button
          onClick={() => setCollapsed((v) => !v)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] text-ink-faint transition hover:bg-black/5 hover:text-ink-soft"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <motion.span
            initial={false}
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={SIDEBAR_TRANSITION}
            className="grid place-items-center"
          >
            <ChevronLeft size={18} strokeWidth={1.9} />
          </motion.span>
        </button>
      </motion.div>


      {/* The semester, which is what the rail is actually for. Hidden rather
          than squeezed when collapsed: a 60px rail cannot show a course tree,
          and a truncated one is worse than none. */}
      <motion.div
        initial={false}
        animate={{ opacity: collapsed ? 0 : 1, x: collapsed ? -10 : 0 }}
        transition={contentTransition}
        className="flex min-h-0 flex-1 flex-col overflow-hidden pt-3"
        aria-hidden={collapsed}
        style={{ pointerEvents: collapsed ? "none" : "auto" }}
      >
        {!collapsed && <CourseTree terms={terms} />}
      </motion.div>

      <LayoutGroup id="sidebar-nav">
        <motion.nav
          initial={false}
          animate={{
            paddingLeft: collapsed ? 9 : 12,
            paddingRight: collapsed ? 9 : 12,
            paddingTop: collapsed ? 14 : 16,
          }}
          transition={SIDEBAR_TRANSITION}
          className="space-y-0.5 border-t border-line"
          onMouseLeave={() => setHovered(null)}
        >
          {NAV.map((item) => {
            const active = activeHref === item.href;
            const isHovered = hovered === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                prefetch
                onMouseEnter={() => {
                  router.prefetch(item.href);
                  setHovered(item.href);
                }}
                onFocus={() => setHovered(item.href)}
                onBlur={() => setHovered(null)}
                className={`relative flex h-[32px] items-center overflow-hidden rounded-[11px] text-[12.5px] font-medium transition-[background-color,color,padding] duration-300 ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                } ${active ? "font-semibold text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                {/* Hover is a tint; active is weight and colour.
                    A filled white pill made the rail compete with the content
                    it is meant to lead to, and the point of a sidebar is to
                    recede. The active row is now simply the one set in ink. */}
                {isHovered && !active && (
                  <motion.span
                    layoutId="nav-hover-highlight"
                    className="absolute inset-0 rounded-[11px] bg-[color:var(--row-hover)]"
                    transition={HIGHLIGHT_TRANSITION}
                  />
                )}
                <item.icon className="relative z-10 shrink-0" size={15} strokeWidth={1.85} />
                <motion.span
                  initial={false}
                  animate={{
                    width: collapsed ? 0 : NAV_LABEL_WIDTH,
                    opacity: collapsed ? 0 : 1,
                    x: collapsed ? -8 : 0,
                    filter: collapsed ? "blur(5px)" : "blur(0px)",
                  }}
                  transition={contentTransition}
                  className="relative z-10 inline-block overflow-hidden whitespace-nowrap"
                  aria-hidden={collapsed}
                >
                  {item.label}
                </motion.span>
                <NavPending href={item.href} onChange={handlePending} />
              </Link>
            );
          })}
        </motion.nav>
      </LayoutGroup>

      {/* Account */}
      <motion.div
        initial={false}
        animate={{ paddingLeft: collapsed ? 9 : 12, paddingRight: collapsed ? 9 : 12 }}
        transition={SIDEBAR_TRANSITION}
        className="border-t border-line py-3"
      >
        <motion.div
          initial={false}
          animate={{
            // The row is one line of 13px text plus its bottom padding, which
            // is 30, not 52. The old value left twenty-two pixels of nothing
            // between the email and Sign out.
            height: collapsed ? 0 : 30,
            opacity: collapsed ? 0 : 1,
            filter: collapsed ? "blur(6px)" : "blur(0px)",
          }}
          transition={contentTransition}
          className="overflow-hidden"
          aria-hidden={collapsed}
          style={{ pointerEvents: collapsed ? "none" : "auto" }}
        >
          <div className="flex h-[30px] items-center justify-between gap-2 px-2.5">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink">{email}</span>
            <span
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ${
                tier === "pro" ? "bg-accent text-on-accent" : "bg-accent-soft text-accent-ink"
              }`}
            >
              {tier === "pro" ? "Pro" : "Free"}
            </span>
          </div>
        </motion.div>

        <button
          onClick={signOut}
          disabled={signingOut}
          title="Sign out"
          className={`mt-1.5 flex h-[36px] w-full items-center rounded-[14px] text-[13px] font-medium text-ink-soft transition hover:bg-[color:var(--row-hover)] hover:text-ink disabled:cursor-default disabled:text-ink-faint ${
            collapsed ? "justify-center px-0" : "gap-3 px-3.5"
          }`}
        >
          {/* Signing out is a network round trip followed by a redirect. Without
              a state change the button looked inert for the whole thing and
              invited a second click. */}
          {signingOut ? (
            <Loader2 size={16} strokeWidth={1.85} className="shrink-0 animate-spin" />
          ) : (
            <LogOut size={16} strokeWidth={1.85} className="shrink-0" />
          )}
          <motion.span
            initial={false}
            animate={{
              width: collapsed ? 0 : NAV_LABEL_WIDTH,
              opacity: collapsed ? 0 : 1,
              x: collapsed ? -8 : 0,
            }}
            transition={contentTransition}
            className="inline-block overflow-hidden whitespace-nowrap text-left"
            aria-hidden={collapsed}
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </motion.span>
        </button>
      </motion.div>
      </motion.aside>
    </>
  );
}
