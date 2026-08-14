"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  CreditCard,
  ChevronRight,
  Loader2,
  LogOut,
  MonitorCog,
  Moon,
  Plug,
  Settings,
  ShieldCheck,
  Sparkles,
  LifeBuoy,
  Sun,
} from "lucide-react";
import type { Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/client";
import { THEME_KEY, type ThemeChoice, applyTheme, readTheme } from "@/lib/theme";

/**
 * The account row, and everything behind it.
 *
 * Sign out used to be a permanent button in the rail, which spends thirty-six
 * pixels of the most valuable column in the product on the one action a student
 * takes least. It lives in here now with the rest of the account, and the row
 * itself becomes the trigger.
 *
 * Opens upward, because it is anchored to the bottom of the rail.
 *
 * Rendered through a portal into <body>, not inline. The rail is
 * `overflow-hidden` so its width can animate, and a popover inside that gets
 * clipped at the rail's edge — which is exactly what happened: the menu is
 * wider than the rail's content column and lost its right edge. Fixed
 * positioning off the trigger's own rect is the only way for it to be both
 * anchored to the row and free of the clip.
 */
export function AccountMenu({
  email,
  tier,
  collapsed,
  planLabel,
}: {
  email: string;
  tier: Tier;
  collapsed: boolean;
  planLabel?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [showThemes, setShowThemes] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>("system");
  const [signingOut, setSigningOut] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{ left: number; bottom: number } | null>(null);
  // The menu is portalled out of `wrap`, so closing on an outside click has to
  // know about both elements. Without this the handler treats every click on a
  // menu item as an outside click, closes on mousedown, and unmounts the link
  // before the click can land on it — which is exactly how the items went dead.
  const menu = useRef<HTMLDivElement>(null);

  // Read when the menu opens rather than synced from an effect on mount.
  // Touching localStorage during render makes the server and client disagree on
  // the first paint; reading it here is both correct and later, since the value
  // is only ever shown inside the open menu.
  function measure() {
    const r = wrap.current?.getBoundingClientRect();
    if (r) setAnchor({ left: r.left, bottom: window.innerHeight - r.top + 8 });
  }

  function toggle() {
    setOpen((wasOpen) => !wasOpen);
    if (!open) {
      setTheme(readTheme());
      measure();
    }
  }

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (wrap.current?.contains(target) || menu.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    // Re-measured on resize because the anchor is a viewport coordinate, and a
    // window that changes size moves the rail out from under it.
    const onResize = () => measure();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // Collapsing the rail while the menu is open would leave it floating beside a
  // 60px strip with nothing to anchor to. Adjusted during render rather than in
  // an effect, so the menu never paints once against the collapsed rail before
  // closing a frame later.
  const [wasCollapsed, setWasCollapsed] = useState(collapsed);
  if (collapsed !== wasCollapsed) {
    setWasCollapsed(collapsed);
    if (collapsed && open) setOpen(false);
  }

  function chooseTheme(next: ThemeChoice) {
    setTheme(next);
    applyTheme(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private browsing. The choice still applies for this session.
    }
  }

  async function signOut() {
    setSigningOut(true);
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const initials = email.slice(0, 2).toUpperCase();

  return (
    <div ref={wrap} className="relative">
      {open && anchor && createPortal(
        <div
          role="menu"
          ref={menu}
          style={{ left: anchor.left, bottom: anchor.bottom }}
          className="syla-unfurl fixed z-50 w-[252px] overflow-hidden rounded-[14px] border border-line bg-card p-1.5 shadow-[var(--shadow-lift)]"
        >
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-[13px] font-medium text-ink">{email}</p>
            <p className="mt-0.5 text-[12px] text-ink-faint">
              {planLabel ?? (tier === "free" ? "Free" : "Syla Pro")}
            </p>
          </div>

          {tier === "free" && (
            <Link
              href="/settings/plan"
              onClick={() => setOpen(false)}
              className="mb-1 flex h-[34px] w-full items-center justify-center gap-1.5 rounded-[10px] bg-accent text-[13px] font-medium text-on-accent transition hover:bg-accent-ink"
            >
              <Sparkles size={13} /> Choose a plan
            </Link>
          )}

          <div className="my-1 h-px bg-line-soft" />

          <MenuLink href="/settings" icon={Settings} onNavigate={() => setOpen(false)}>
            Settings
          </MenuLink>
          {tier !== "free" && (
            <MenuLink href="/settings/plan" icon={CreditCard} onNavigate={() => setOpen(false)}>
              Manage plan
            </MenuLink>
          )}
          <MenuLink href="/connections" icon={Plug} onNavigate={() => setOpen(false)}>
            Connections
          </MenuLink>
          <MenuLink href="/settings/data" icon={ShieldCheck} onNavigate={() => setOpen(false)}>
            Privacy & data
          </MenuLink>
          {/* Support that arrives pre-addressed. The mail opens with the page
              the student was on and when, which is most of what an
              investigation needs and none of what a student should have to
              think to include. */}
          <a
            href={`mailto:founder@usesyla.app?subject=${encodeURIComponent("Something went wrong in Syla")}&body=${encodeURIComponent(
              `What happened:\n\n\n(Keep the lines below; they help find it fast.)\nPage: ${typeof location !== "undefined" ? location.href : ""}\nTime: ${new Date().toISOString()}`
            )}`}
            onClick={() => setOpen(false)}
            className="row flex h-[32px] w-full items-center gap-2.5 px-2.5 text-[13px] text-ink-soft transition hover:text-ink"
          >
            <LifeBuoy size={14} className="text-ink-faint" />
            Report a problem
          </a>

          {/* Appearance defaults to following the operating system, and says so
              rather than showing a switch already flipped one way. The override
              exists because a student reading at 1am may want dark on a machine
              that is set to light. */}
          <button
            onClick={() => setShowThemes((v) => !v)}
            className="row flex h-[32px] w-full items-center gap-2.5 px-2.5 text-[13px] text-ink-soft transition hover:text-ink"
            aria-expanded={showThemes}
          >
            <MonitorCog size={14} className="shrink-0 text-ink-faint" />
            <span className="flex-1 text-left">Appearance</span>
            <span className="text-[12px] capitalize text-ink-faint">{theme}</span>
            <ChevronRight
              size={12}
              className={`shrink-0 text-ink-faint transition-transform ${showThemes ? "rotate-90" : ""}`}
            />
          </button>

          {showThemes && (
            <div className="mb-1 ml-6 border-l border-line-soft pl-1.5">
              {(
                [
                  ["system", "System", MonitorCog],
                  ["light", "Light", Sun],
                  ["dark", "Dark", Moon],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  onClick={() => chooseTheme(value)}
                  className="row flex h-[30px] w-full items-center gap-2.5 px-2.5 text-[12.5px] text-ink-soft transition hover:text-ink"
                >
                  <Icon size={13} className="shrink-0 text-ink-faint" />
                  <span className="flex-1 text-left">{label}</span>
                  {theme === value && <Check size={13} className="shrink-0 text-accent" />}
                </button>
              ))}
            </div>
          )}

          <div className="my-1 h-px bg-line-soft" />

          <button
            onClick={signOut}
            disabled={signingOut}
            className="row flex h-[32px] w-full items-center gap-2.5 px-2.5 text-[13px] text-ink-soft transition hover:text-ink disabled:text-ink-faint"
          >
            {signingOut ? (
              <Loader2 size={14} className="shrink-0 animate-spin" />
            ) : (
              <LogOut size={14} className="shrink-0 text-ink-faint" />
            )}
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>,
        document.body
      )}

      <button
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={email}
        className={`row flex h-[40px] w-full items-center text-left transition ${
          collapsed ? "justify-center px-0" : "gap-2.5 px-2"
        }`}
      >
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-accent-soft text-[10.5px] font-semibold text-accent-ink">
          {initials}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-ink">{email}</span>
              <span className="block text-[11.5px] text-ink-faint">
                {planLabel ?? (tier === "free" ? "Free" : "Syla Pro")}
              </span>
            </span>
            <span className="shrink-0 text-[15px] leading-none text-ink-faint">···</span>
          </>
        )}
      </button>
    </div>
  );
}

function MenuLink({
  href,
  icon: Icon,
  onNavigate,
  children,
}: {
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="row flex h-[32px] w-full items-center gap-2.5 px-2.5 text-[13px] text-ink-soft transition hover:text-ink"
    >
      <Icon size={14} className="shrink-0 text-ink-faint" />
      {children}
    </Link>
  );
}
