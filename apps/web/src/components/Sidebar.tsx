"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  BookOpen,
  ChevronLeft,
  LayoutGrid,
  LogOut,
  Plug,
  Sparkles,
} from "lucide-react";
import type { Tier } from "@syla/core";
import { createClient } from "@/lib/supabase/client";

const NAV = [
  { href: "/", label: "Semester", icon: LayoutGrid, exact: true },
  { href: "/courses", label: "Courses", icon: BookOpen },
  { href: "/connections", label: "Connections", icon: Plug },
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

export function Sidebar({ email, tier }: { email: string; tier: Tier }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);

  const contentTransition = collapsed ? HIDE : REVEAL;

  async function signOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH }}
      transition={SIDEBAR_TRANSITION}
      className="flex h-screen shrink-0 flex-col overflow-hidden border-r border-line bg-sidebar"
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
            width: collapsed ? 0 : 130,
            opacity: collapsed ? 0 : 1,
            x: collapsed ? -10 : 0,
            filter: collapsed ? "blur(7px)" : "blur(0px)",
          }}
          transition={contentTransition}
          className="min-w-0 overflow-hidden"
          aria-hidden={collapsed}
          style={{ pointerEvents: collapsed ? "none" : "auto" }}
        >
          <Link href="/" className="flex items-center gap-2.5" aria-label="Syla home">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent text-white">
              <Sparkles size={15} />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.01em]">Syla</span>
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

      <LayoutGroup id="sidebar-nav">
        <motion.nav
          initial={false}
          animate={{
            paddingLeft: collapsed ? 9 : 12,
            paddingRight: collapsed ? 9 : 12,
            paddingTop: collapsed ? 14 : 16,
          }}
          transition={SIDEBAR_TRANSITION}
          className="space-y-1 border-t border-line"
          onMouseLeave={() => setHovered(null)}
        >
          {NAV.map((item) => {
            const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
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
                className={`relative flex h-[38px] items-center overflow-hidden rounded-[14px] text-[13px] font-medium transition-[background-color,color,padding] duration-300 ${
                  collapsed ? "justify-center px-0" : "gap-3 px-3.5"
                } ${active ? "text-ink" : "text-ink-soft hover:text-ink"}`}
              >
                {isHovered && !active && (
                  <motion.span
                    layoutId="nav-hover-highlight"
                    className="absolute inset-0 rounded-[14px] bg-[color:rgba(13,30,62,0.04)]"
                    transition={HIGHLIGHT_TRANSITION}
                  />
                )}
                {active && (
                  <motion.span
                    layoutId="nav-highlight"
                    className="absolute inset-0 rounded-[14px] bg-white shadow-[inset_0_0_0_1px_rgba(13,30,62,0.06)]"
                    transition={HIGHLIGHT_TRANSITION}
                  />
                )}
                <item.icon className="relative z-10 shrink-0" size={17} strokeWidth={1.85} />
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
              </Link>
            );
          })}
        </motion.nav>
      </LayoutGroup>

      <div className="flex-1" />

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
            height: collapsed ? 0 : 52,
            opacity: collapsed ? 0 : 1,
            filter: collapsed ? "blur(6px)" : "blur(0px)",
          }}
          transition={contentTransition}
          className="overflow-hidden"
          aria-hidden={collapsed}
          style={{ pointerEvents: collapsed ? "none" : "auto" }}
        >
          <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink">{email}</span>
            <span
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ${
                tier === "pro" ? "bg-accent text-white" : "bg-accent-soft text-accent-ink"
              }`}
            >
              {tier === "pro" ? "Pro" : "Free"}
            </span>
          </div>
        </motion.div>

        <button
          onClick={signOut}
          title="Sign out"
          className={`mt-1 flex h-[36px] w-full items-center rounded-[14px] text-[13px] font-medium text-ink-soft transition hover:bg-[color:rgba(13,30,62,0.04)] hover:text-ink ${
            collapsed ? "justify-center px-0" : "gap-3 px-3.5"
          }`}
        >
          <LogOut size={16} strokeWidth={1.85} className="shrink-0" />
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
            Sign out
          </motion.span>
        </button>
      </motion.div>
    </motion.aside>
  );
}
