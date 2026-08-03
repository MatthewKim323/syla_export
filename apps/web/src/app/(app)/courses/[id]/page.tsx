import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { getCourseDetail, timeAgo } from "@/lib/queries";
import { RemoveCourse } from "@/components/RemoveCourse";

export const dynamic = "force-dynamic";

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const course = await getCourseDetail(id);
  if (!course) notFound();

  return (
    <div className="mx-auto max-w-4xl px-8 py-12">
      <Link
        href="/courses"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
      >
        <ArrowLeft size={14} /> Courses
      </Link>

      <div className="label-mono mb-3 mt-6">{course.term ?? "Course"}</div>
      <h1 className="text-[36px] font-medium leading-tight tracking-[-0.02em] text-ink">
        {course.code ?? course.name}
      </h1>
      <p className="mt-2 text-[15px] text-ink-soft">
        {[course.name, course.professor].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-[13px] text-ink-faint">
        {course.artifactCount} materials · {course.chunkCount.toLocaleString()} chunks · synced{" "}
        {timeAgo(course.lastSyncedAt)}
        {course.canvasUrl && (
          <>
            {" · "}
            <a
              href={course.canvasUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-accent-ink hover:text-accent"
            >
              Canvas <ExternalLink size={11} />
            </a>
          </>
        )}
      </p>

      <div className="label-mono mb-3 mt-9">Upcoming</div>
      {course.assignments.length === 0 ? (
        <div className="card px-5 py-4 text-[13.5px] text-ink-soft">
          No assignments yet. They appear after the first sync.
        </div>
      ) : (
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {course.assignments.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="truncate text-[14px] text-ink">{a.title}</span>
              <span className="shrink-0 text-[13px] text-ink-soft">
                {a.dueAt
                  ? new Date(a.dueAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })
                  : "No due date"}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="label-mono mb-3 mt-9">Sources</div>
      {course.artifacts.length === 0 ? (
        <div className="card px-5 py-4 text-[13.5px] text-ink-soft">
          Nothing indexed yet. Course materials appear here once the extension syncs them, and this
          list is the honest answer to what Syla actually knows about this class.
        </div>
      ) : (
        <div className="card divide-y divide-[var(--color-line-soft)] p-1">
          {course.artifacts.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText size={14} className="shrink-0 text-ink-faint" />
                <span className="truncate text-[14px] text-ink">{a.title}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="label-mono">{a.kind}</span>
                {a.parseStatus !== "parsed" && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      a.parseStatus === "failed"
                        ? "bg-red-100 text-red-800"
                        : "bg-surface-2 text-ink-faint"
                    }`}
                  >
                    {a.parseStatus}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mt-10">
        <div className="rule-fade mb-5" />
        <RemoveCourse courseId={course.id} label={course.code ?? course.name} />
      </div>
    </div>
  );
}
