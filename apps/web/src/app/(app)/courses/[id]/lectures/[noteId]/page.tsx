import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { courseColor } from "@syla/core";
import { getAccount, getLectureNote } from "@/lib/queries";
import { NoteReader } from "@/components/note/NoteReader";
import { NoteLayers } from "@/components/note/NoteLayers";
import { NoteOutline } from "@/components/note/NoteOutline";
import { SlideViewerProvider } from "@/components/note/SlideViewer";

export const dynamic = "force-dynamic";

export default async function LecturePage({
  params,
}: {
  params: Promise<{ id: string; noteId: string }>;
}) {
  const { id, noteId } = await params;
  const [note, account] = await Promise.all([getLectureNote(noteId), getAccount()]);
  if (!note || note.courseId !== id) notFound();

  const prefs = account?.notePrefs ?? { voice: "plain" as const, formal: false, depth: "full" as const };
  const dot = courseColor(note.courseId).dot;

  return (
    <SlideViewerProvider>
    <div className="mx-auto grid max-w-[74rem] grid-cols-1 gap-10 px-8 py-10 xl:grid-cols-[minmax(0,1fr)_210px]">
      <main className="min-w-0 max-w-[44rem]">
        <Link
          href={`/courses/${note.courseId}`}
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-soft transition hover:text-ink"
        >
          <ArrowLeft size={14} /> {note.courseCode ?? note.courseName}
        </Link>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} aria-hidden />
            {note.courseCode ?? note.courseName}
          </span>
          {note.doc.lectureNumber && (
            <span className="rounded-full border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-ink-soft">
              Lecture {note.doc.lectureNumber}
            </span>
          )}
          {note.lectureDate && (
            <span className="rounded-full border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-ink-soft">
              {new Date(note.lectureDate).toLocaleDateString(undefined, {
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </span>
          )}
          {note.professor && (
            <span className="rounded-full border border-line bg-card px-2.5 py-1 text-[12px] font-medium text-ink-soft">
              {note.professor}
            </span>
          )}
        </div>

        {/* Serif, like every other title. This is the surface docs/NOTES.md
            sets a Granola bar for, and a study note that opens in interface
            type reads as a dashboard rather than as something written. */}
        <h1 className="display mt-4 text-[34px] leading-[1.15] text-ink">{note.doc.title}</h1>

        {/* Provenance is not decoration. A student reading AI-written notes
            about their own exam needs to know what they were made from, and it
            is the same discipline the retrieval citations follow. */}
        <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-line-soft pt-3 text-[11.5px] text-ink-faint">
          <span>Written from {note.deckPages ?? "?"} slides</span>
          <span>&middot;</span>
          <span>{note.deckTitle}</span>
          {note.deckUrl && (
            <>
              <span>&middot;</span>
              <a
                href={note.deckUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-accent-ink hover:text-accent"
              >
                Open the deck <ExternalLink size={10} />
              </a>
            </>
          )}
        </p>

        {note.status === "degraded" && (
          // Said plainly rather than hidden. A note that cited a slide which is
          // not in the deck had those citations stripped, and a student
          // checking a claim deserves to know why some are missing.
          <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-900">
            Some slide references in this note did not match the deck and were
            removed. Everything else is unchanged.
          </p>
        )}

        <div className="mt-8">
          <NoteLayers initialFormal={prefs.formal} initialCram={prefs.depth === "cram"}>
            <NoteReader
              note={note.doc}
              deckUrl={note.deckUrl}
              deckId={note.deckId}
              deckTitle={note.deckTitle}
            />
          </NoteLayers>
        </div>

        <div className="mt-11 flex flex-wrap gap-2.5 border-t border-line pt-6">
          <button
            disabled
            className="cursor-not-allowed rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-white opacity-50"
            title="Not built yet"
          >
            Quiz me
          </button>
          <button
            disabled
            className="cursor-not-allowed rounded-full border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink opacity-50"
            title="Not built yet"
          >
            Flashcards
          </button>
          <button
            disabled
            className="cursor-not-allowed rounded-full border border-line bg-card px-4 py-2 text-[13px] font-medium text-ink opacity-50"
            title="Not built yet"
          >
            Cheat sheet
          </button>
        </div>
      </main>

      <NoteOutline note={note.doc} />
    </div>
    </SlideViewerProvider>
  );
}
