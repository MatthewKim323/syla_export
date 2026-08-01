import Link from "next/link";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { getCourses, timeAgo } from "@/lib/queries";
import { NoCoursesYet } from "@/components/EmptyState";

export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const courses = await getCourses();

  return (
    <div className="mx-auto max-w-4xl px-8 py-12">
      <div className="label-mono mb-3">Courses</div>
      <h1 className="text-[40px] font-medium leading-tight tracking-[-0.02em] text-ink">
        Classroom Brains
      </h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        Every course keeps its own persistent context. Retrieval is scoped to one course unless you
        deliberately ask across the semester.
      </p>

      <div className="mt-7">
        {courses.length === 0 ? (
          <NoCoursesYet />
        ) : (
          <div className="card divide-y divide-[var(--color-line-soft)] p-1">
            {courses.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-4 px-4 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/courses/${c.id}`}
                      className="text-[14px] font-semibold tracking-[-0.01em] text-ink hover:text-accent"
                    >
                      {c.code ?? c.name}
                    </Link>
                    {c.canvasUrl && (
                      <a
                        href={c.canvasUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-ink-faint transition hover:text-accent"
                        aria-label="Open in Canvas"
                      >
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[13px] text-ink-soft">{c.name}</p>
                  <p className="mt-0.5 text-[12.5px] text-ink-faint">
                    {[
                      c.professor,
                      `${c.artifactCount} materials`,
                      `${c.chunkCount.toLocaleString()} chunks`,
                      `synced ${timeAgo(c.lastSyncedAt)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Link
                  href={`/courses/${c.id}`}
                  className="shrink-0 text-ink-faint transition hover:text-accent"
                >
                  <ArrowUpRight size={16} />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
