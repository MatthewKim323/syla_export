"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { motion } from "motion/react";
import {
  AlertTriangle,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LayoutGrid,
  Menu,
  MessageSquare,
  Siren,
} from "lucide-react";
import { assignCourseColors, COURSE_COLORS, type Tier } from "@syla/core";
import { AccountMenu } from "@/components/AccountMenu";
import { Wordmark } from "@/components/ui";
import type { AppShell, ShellCourse } from "@/lib/queries";

const WIDTH = 252;
const COLLAPSED_WIDTH = 60;
const EASE = [0.2, 0.9, 0.18, 1] as const;
const TRANSITION = { type: "tween" as const, duration: 0.38, ease: EASE };

function Count({ value }: { value: number }) {
  if (value < 1) return null;
  return (
    <span className="ml-auto grid min-w-5 shrink-0 place-items-center rounded-full bg-accent-soft px-1.5 text-[10.5px] font-semibold tabular-nums text-accent-ink">
      {value > 99 ? "99+" : value}
    </span>
  );
}

function CourseLink({
  course,
  color,
  active,
}: {
  course: ShellCourse;
  color: string;
  active: boolean;
}) {
  return (
    <Link
      href={`/courses/${course.id}`}
      title={course.name}
      className={`flex h-8 items-center gap-2 rounded-md px-2 text-[12.5px] transition ${
        active
          ? "bg-[color:var(--row-hover)] font-semibold text-ink"
          : "text-ink-soft hover:bg-[color:var(--row-hover)] hover:text-ink"
      }`}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">{course.code ?? course.name}</span>
      {course.needsRepair ? (
        <AlertTriangle size={13} className="shrink-0 text-warn" aria-label="Sync needs attention" />
      ) : (
        <Count value={course.unreadChanges} />
      )}
    </Link>
  );
}

export function Sidebar({
  email,
  tier,
  shell,
  planLabel,
  operator = false,
}: {
  email: string;
  tier: Tier;
  shell: AppShell;
  planLabel?: string | null;
  operator?: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [previousOpen, setPreviousOpen] = useState(false);

  const activeCourseId = pathname.match(/^\/courses\/([^/]+)/)?.[1] ?? null;
  const courses = shell.currentTerm?.courses ?? [];
  const colors = assignCourseColors([
    ...courses.map((course) => course.id),
    ...shell.previousTerms.flatMap((term) => term.courses.map((course) => course.id)),
  ]);

  function closeSheet() {
    setSheetOpen(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        aria-label="Open navigation"
        className="glass-strong fixed left-3 top-3 z-30 grid h-10 w-10 place-items-center rounded-md text-ink-soft lg:hidden"
      >
        <Menu size={18} />
      </button>

      {sheetOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-scrim lg:hidden"
          onClick={closeSheet}
        />
      )}

      <motion.aside
        initial={false}
        animate={{ width: collapsed ? COLLAPSED_WIDTH : WIDTH }}
        transition={TRANSITION}
        className={`z-40 flex h-screen shrink-0 flex-col overflow-hidden border-r border-line bg-sidebar max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:!w-[252px] max-lg:transition-transform ${
          sheetOpen ? "max-lg:translate-x-0" : "max-lg:-translate-x-full"
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between px-3.5">
          {!collapsed && (
            <Link href="/home" onClick={closeSheet} aria-label="Syla home">
              <Wordmark height={22} />
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`grid h-8 w-8 place-items-center rounded-md text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink ${
              collapsed ? "mx-auto" : ""
            }`}
          >
            <motion.span animate={{ rotate: collapsed ? 180 : 0 }} transition={TRANSITION}>
              <ChevronLeft size={17} />
            </motion.span>
          </button>
        </div>

        <div className={`shrink-0 ${collapsed ? "px-2" : "px-3"}`}>
          {shell.chatgptConnected ? (
            <a
              href="https://chatgpt.com/"
              target="_blank"
              rel="noreferrer"
              title="Open in ChatGPT"
              className={`flex h-9 items-center rounded-md bg-accent text-[12.5px] font-semibold text-on-accent transition hover:bg-accent-ink ${
                collapsed ? "justify-center" : "gap-2 px-3"
              }`}
            >
              <MessageSquare size={15} />
              {!collapsed && (
                <>
                  <span className="flex-1">Open in ChatGPT</span>
                  <ExternalLink size={12} />
                </>
              )}
            </a>
          ) : (
            <Link
              href="/connections#assistant-connection-url"
              onClick={closeSheet}
              title="Connect ChatGPT"
              className={`flex h-9 items-center rounded-md bg-accent text-[12.5px] font-semibold text-on-accent transition hover:bg-accent-ink ${
                collapsed ? "justify-center" : "gap-2 px-3"
              }`}
            >
              <MessageSquare size={15} />
              {!collapsed && <span>Connect ChatGPT</span>}
            </Link>
          )}
        </div>

        <nav className={`mt-3 shrink-0 space-y-0.5 ${collapsed ? "px-2" : "px-3"}`}>
          {[
            { href: "/home", label: shell.calendarLabel, icon: LayoutGrid, count: 0 },
            { href: "/changes", label: "Changes", icon: Bell, count: shell.unreadChanges },
          ].map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                onClick={closeSheet}
                className={`flex h-8 items-center rounded-md text-[12.5px] font-medium transition ${
                  collapsed ? "justify-center" : "gap-2.5 px-2"
                } ${
                  active
                    ? "bg-[color:var(--row-hover)] font-semibold text-ink"
                    : "text-ink-soft hover:bg-[color:var(--row-hover)] hover:text-ink"
                }`}
              >
                <item.icon size={15} className="shrink-0" />
                {!collapsed && (
                  <>
                    <span>{item.label}</span>
                    <Count value={item.count} />
                  </>
                )}
              </Link>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            <div className="label-mono px-2 pb-1.5">Courses</div>
            {courses.length ? (
              <div className="space-y-0.5">
                {courses.slice(0, 6).map((course) => (
                  <CourseLink
                    key={course.id}
                    course={course}
                    color={colors.get(course.id)?.dot ?? COURSE_COLORS[0].dot}
                    active={activeCourseId === course.id}
                  />
                ))}
                <Link
                  href="/courses"
                  onClick={closeSheet}
                  className="flex h-8 items-center gap-2 rounded-md px-2 text-[12px] font-medium text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink"
                >
                  <BookOpen size={13} /> View all courses
                </Link>
              </div>
            ) : (
              <Link
                href="/connect"
                onClick={closeSheet}
                className="block rounded-md px-2 py-2 text-[12.5px] leading-relaxed text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink"
              >
                Connect Canvas to add courses
              </Link>
            )}

            {shell.previousTerms.length > 0 && (
              <div className="mt-4 border-t border-line-soft pt-2">
                <button
                  type="button"
                  onClick={() => setPreviousOpen((value) => !value)}
                  aria-expanded={previousOpen}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[12px] font-medium text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink"
                >
                  <ChevronRight
                    size={13}
                    className={`transition-transform ${previousOpen ? "rotate-90" : ""}`}
                  />
                  Previous terms
                </button>
                {previousOpen && (
                  <div className="mt-1 space-y-2">
                    {shell.previousTerms.map((term) => (
                      <section key={`${term.id ?? "legacy"}-${term.label}`}>
                        <div className="label-mono px-2 py-1">{term.label}</div>
                        {term.courses.map((course) => (
                          <CourseLink
                            key={course.id}
                            course={course}
                            color={colors.get(course.id)?.dot ?? COURSE_COLORS[0].dot}
                            active={activeCourseId === course.id}
                          />
                        ))}
                      </section>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {operator && (
          <div className={`shrink-0 border-t border-line py-2 ${collapsed ? "px-2" : "px-3"}`}>
            <Link
              href="/ops"
              title="Operations"
              className={`flex h-8 items-center rounded-md text-[12.5px] text-ink-faint transition hover:bg-[color:var(--row-hover)] hover:text-ink ${
                collapsed ? "justify-center" : "gap-2.5 px-2"
              }`}
            >
              <Siren size={15} /> {!collapsed && "Operations"}
            </Link>
          </div>
        )}

        <div className="shrink-0 border-t border-line px-2 py-2">
          <AccountMenu
            email={email}
            tier={tier}
            collapsed={collapsed}
            planLabel={planLabel}
          />
        </div>
      </motion.aside>
    </>
  );
}
