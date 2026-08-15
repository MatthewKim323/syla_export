import { NextResponse, type NextRequest } from "next/server";
import {
  IngestPayload,
  courseSyncAllowed,
  inferAcademicCalendar,
  isDelimitedDataset,
  limitsFor,
  maxFileBytes,
  shouldExtractContent,
  type Tier,
} from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { authenticateDevice, DEVICE_CORS } from "@/lib/device-auth";
import { consume } from "@/lib/rate-limit";
import { creationChanges, diffRecord, htmlToText, recordChanges, type Change } from "@/lib/ingest";
import { cleanSourcePrefs } from "@/lib/source-prefs";
import { fail, refuse } from "@/lib/errors";
import { recordStep } from "@/lib/funnel";

/**
 * Receive one course's worth of Canvas data from the extension.
 *
 * Authenticated by device token, which means this runs on the service-role
 * client with RLS bypassed. Every single query below therefore filters by
 * userId explicitly. That is not defensive style, it is the only thing standing
 * between two students' data.
 */

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: DEVICE_CORS });
}

export async function POST(request: NextRequest) {
  const identity = await authenticateDevice(request);
  if (!identity) {
    return NextResponse.json({ error: "invalid_device" }, { status: 401, headers: DEVICE_CORS });
  }
  const { userId, deviceId } = identity;
  const admin = createAdminClient();

  const gate = await consume("ingest", deviceId);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: gate.retryAfterSeconds },
      { status: 429, headers: { ...DEVICE_CORS, "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  // --- entitlement -------------------------------------------------------
  // Tier is read live rather than trusted from the token, so a downgrade takes
  // effect on the next sync instead of the next pairing.
  const [{ data: user }, { data: sourceRow }] = await Promise.all([
    admin
      .from("users")
      .select("tier, academic_calendar, academic_calendar_confirmed_at")
      .eq("id", userId)
      .single(),
    admin.from("users").select("source_prefs").eq("id", userId).maybeSingle(),
  ]);
  if (!cleanSourcePrefs(sourceRow?.source_prefs).canvas.enabled) {
    return NextResponse.json(
      { error: "source_paused", source: "canvas" },
      { status: 409, headers: DEVICE_CORS }
    );
  }
  const tier = (user?.tier ?? "free") as Tier;
  const limits = limitsFor(tier);

  const parsed = IngestPayload.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // The issues describe the payload the caller just sent, not our internals,
    // and the extension needs them to be fixable. Deliberate, via publicFields.
    return refuse("invalid_payload", 400, {
      headers: DEVICE_CORS,
      publicFields: { issues: parsed.error.issues.slice(0, 5) },
    });
  }
  const payload = parsed.data;

  // Canvas already sends a durable enrollment-term id and, at many schools,
  // the exact dates. Keep that identity instead of asking the rail to parse a
  // label like "Summer 2026" forever.
  let academicTermId: string | null = null;
  if (payload.course.term) {
    const today = new Date();
    const starts = payload.course.termStartsAt ? new Date(payload.course.termStartsAt) : null;
    const ends = payload.course.termEndsAt ? new Date(payload.course.termEndsAt) : null;
    const termStatus =
      ends && !Number.isNaN(ends.getTime()) && ends < today
        ? "archived"
        : starts && !Number.isNaN(starts.getTime()) && starts > today
          ? "upcoming"
          : "current";

    let termQuery = admin
      .from("academic_terms")
      .select("id")
      .eq("user_id", userId)
      .eq("source", "canvas");
    termQuery = payload.course.termSourceId
      ? termQuery.eq("source_term_id", payload.course.termSourceId)
      : termQuery.eq("label", payload.course.term);
    let { data: existingTerm } = await termQuery.maybeSingle();
    if (!existingTerm && payload.course.termSourceId) {
      const fallback = await admin
        .from("academic_terms")
        .select("id")
        .eq("user_id", userId)
        .eq("source", "canvas")
        .eq("label", payload.course.term)
        .maybeSingle();
      existingTerm = fallback.data;
    }

    if (termStatus === "current") {
      let archive = admin
        .from("academic_terms")
        .update({ status: "archived" })
        .eq("user_id", userId)
        .eq("status", "current");
      if (existingTerm?.id) archive = archive.neq("id", existingTerm.id);
      const { error } = await archive;
      if (error) throw new Error(`could not archive prior term: ${error.message}`);
    }

    const termRow = {
      user_id: userId,
      label: payload.course.term,
      source: "canvas",
      source_term_id: payload.course.termSourceId,
      calendar: user?.academic_calendar ?? null,
      starts_on: payload.course.termStartsAt?.slice(0, 10) ?? null,
      ends_on: payload.course.termEndsAt?.slice(0, 10) ?? null,
      status: termStatus,
    };
    const result = existingTerm
      ? await admin
          .from("academic_terms")
          .update(termRow)
          .eq("id", existingTerm.id)
          .eq("user_id", userId)
          .select("id")
          .single()
      : await admin.from("academic_terms").insert(termRow).select("id").single();
    if (result.error || !result.data) {
      throw new Error(`academic term upsert failed: ${result.error?.message ?? "missing row"}`);
    }
    academicTermId = result.data.id as string;
  }

  // Known Canvas hosts can prefill the profile, but only onboarding confirms
  // it. Checkout rejects an unconfirmed academic calendar.
  const inferredCalendar = inferAcademicCalendar(payload.canvasBaseUrl);
  const profilePatch: Record<string, unknown> = { canvas_base_url: payload.canvasBaseUrl };
  if (!user?.academic_calendar && inferredCalendar) {
    profilePatch.academic_calendar = inferredCalendar;
    profilePatch.academic_calendar_source = "canvas";
  }
  await admin.from("users").update(profilePatch).eq("id", userId);

  const { data: existingCourse } = await admin
    .from("courses")
    .select("id, last_synced_at")
    .eq("user_id", userId)
    .eq("canvas_course_id", payload.course.canvasCourseId)
    .maybeSingle();

  /*
   * The cadence a plan actually buys.
   *
   * `minSyncIntervalMinutes` lived only in `apps/extension/background.js`,
   * which is code a student can open and edit, so Pro's hourly sync and free's
   * twice-daily one were a suggestion rather than a difference. Enforced here
   * it is a fact about the service.
   *
   * Scheduled syncs only. A student pressing the button is not a background
   * sync and must never be told to come back in twelve hours: that would not
   * read as a plan limit, it would read as a broken button, and the honest
   * bounds on a manual sync are the rate limiter and the spend ceiling.
   *
   * 409 rather than 429, and it names when the next one is due. This is not
   * "you are going too fast", it is "there is nothing to do yet", and the
   * extension can go back to sleep with an exact time rather than a backoff.
   */
  if (payload.trigger === "scheduled" && existingCourse?.last_synced_at) {
    const floorMs = limits.minSyncIntervalMinutes * 60_000;
    const elapsed = Date.now() - new Date(existingCourse.last_synced_at as string).getTime();
    if (elapsed < floorMs) {
      const nextDueAt = new Date(
        new Date(existingCourse.last_synced_at as string).getTime() + floorMs
      ).toISOString();
      return refuse("sync_not_due", 409, {
        headers: DEVICE_CORS,
        publicFields: {
          tier,
          minSyncIntervalMinutes: limits.minSyncIntervalMinutes,
          nextDueAt,
        },
      });
    }
  }

  if (!existingCourse) {
    const { count } = await admin
      .from("courses")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);

    // Over the limit, the course is refused rather than silently half-synced.
    // The dashboard shows it as paused; nothing already stored is deleted.
    if (!courseSyncAllowed(tier, count ?? 0)) {
      return NextResponse.json(
        { error: "course_limit_reached", limit: limits.activeCourses, tier },
        { status: 402, headers: DEVICE_CORS }
      );
    }
  }

  // --- sync run ----------------------------------------------------------
  const { data: run } = await admin
    .from("sync_runs")
    .insert({ user_id: userId, device_id: deviceId, status: "running" })
    .select("id")
    .single();

  const changes: Change[] = [];
  const counts = { assignments: 0, announcements: 0, artifacts: 0, pages: 0 };

  try {
    // --- course ----------------------------------------------------------
    const { data: course, error: courseError } = await admin
      .from("courses")
      .upsert(
        {
          user_id: userId,
          canvas_course_id: payload.course.canvasCourseId,
          code: payload.course.code,
          name: payload.course.name,
          professor: payload.course.professor,
          term: payload.course.term,
          academic_term_id: academicTermId,
          canvas_url: payload.course.canvasUrl,
          brain_status: "syncing",
          last_synced_at: new Date().toISOString(),
        },
        { onConflict: "user_id,canvas_course_id" }
      )
      .select("id")
      .single();

    if (courseError || !course) throw new Error(courseError?.message ?? "course upsert failed");
    const courseId = course.id;

    // Importing a semester is not news. On a course's first sync every
    // assignment, announcement, and file is "new", and announcing three hundred
    // of them at once teaches a student that this feature is noise before it
    // has ever been useful. The right question is not "is this table empty" but
    // "were we already watching this course".
    const watching = Boolean(existingCourse);

    if (run) await admin.from("sync_runs").update({ course_id: courseId }).eq("id", run.id);

    // --- assignments -----------------------------------------------------
    if (payload.assignments.length) {
      // `id` is selected because changes.entity_id is a uuid referencing our
      // row, not the Canvas id.
      const { data: before } = await admin
        .from("assignments")
        .select("id, canvas_id, title, due_at, lock_at, points_possible, workflow_state, score, grade, rubric_json")
        .eq("user_id", userId)
        .eq("course_id", courseId);

      const priorByCanvasId = new Map((before ?? []).map((r) => [r.canvas_id, r]));

      const rows = payload.assignments.map((a) => ({
        user_id: userId,
        course_id: courseId,
        canvas_id: a.canvasId,
        title: a.title,
        description_html: a.descriptionHtml,
        due_at: a.dueAt,
        unlock_at: a.unlockAt,
        lock_at: a.lockAt,
        points_possible: a.pointsPossible,
        submission_types: a.submissionTypes,
        html_url: a.htmlUrl,
        workflow_state: a.workflowState,
        submitted_at: a.submittedAt,
        score: a.score,
        grade: a.grade,
        rubric_json: a.rubric ?? null,
        updated_at_source: a.updatedAtSource,
        synced_at: new Date().toISOString(),
      }));

      for (const row of rows) {
        const prior = priorByCanvasId.get(row.canvas_id) ?? null;
        changes.push(
          ...diffRecord("assignment", prior?.id ?? row.canvas_id, prior, row, [
            "title",
            "due_at",
            "lock_at",
            "points_possible",
            "workflow_state",
            "score",
            "grade",
            "rubric_json",
          ])
        );
      }

      const { data: saved, error } = await admin
        .from("assignments")
        .upsert(rows, { onConflict: "course_id,canvas_id" })
        .select("id, canvas_id");
      if (error) throw new Error(`assignments: ${error.message}`);
      counts.assignments = rows.length;

      // After the upsert, because changes.entity_id is our uuid and a row that
      // did not exist has no uuid until it does.
      if (watching) {
        changes.push(
          ...creationChanges("assignment", saved ?? [], new Set(priorByCanvasId.keys()))
        );
      }
    }

    // --- announcements ---------------------------------------------------
    if (payload.announcements.length) {
      const rows = payload.announcements.map((n) => ({
        user_id: userId,
        course_id: courseId,
        canvas_id: n.canvasId,
        title: n.title,
        body_html: n.bodyHtml,
        author: n.author,
        posted_at: n.postedAt,
        html_url: n.htmlUrl,
        synced_at: new Date().toISOString(),
      }));

      const { data: knownAnnouncements } = await admin
        .from("announcements")
        .select("canvas_id")
        .eq("user_id", userId)
        .eq("course_id", courseId);
      const knownAnnouncementIds = new Set((knownAnnouncements ?? []).map((r) => r.canvas_id));

      const { data: savedAnnouncements, error } = await admin
        .from("announcements")
        .upsert(rows, { onConflict: "course_id,canvas_id" })
        .select("id, canvas_id");
      if (error) throw new Error(`announcements: ${error.message}`);
      counts.announcements = rows.length;

      // Announcements were never diffed or recorded, so the one thing an
      // instructor does specifically to tell everyone something was the one
      // thing "what changed" could not report.
      if (watching) {
        changes.push(
          ...creationChanges("announcement", savedAnnouncements ?? [], knownAnnouncementIds)
        );
      }

      // Announcements are also retrievable material, not just a feed. Storing
      // them as artifacts means "the professor said X on the 14th" is findable
      // by the same search that finds lecture slides.
      const artifacts = payload.announcements.map((n) => ({
        user_id: userId,
        course_id: courseId,
        canvas_id: `announcement:${n.canvasId}`,
        kind: "announcement" as const,
        title: n.title,
        source_url: n.htmlUrl,
        raw_content: htmlToText(n.bodyHtml),
        parse_status: "parsed" as const,
        effective_date: n.postedAt,
        effective_date_source: "announcement.posted_at",
      }));
      await admin.from("artifacts").upsert(artifacts, { onConflict: "course_id,canvas_id" });
      counts.artifacts += artifacts.length;
    }

    // --- pages -----------------------------------------------------------
    if (payload.pages.length) {
      const rows = payload.pages.map((p) => ({
        user_id: userId,
        course_id: courseId,
        canvas_id: `page:${p.canvasId}`,
        kind: "page" as const,
        title: p.title,
        source_url: p.htmlUrl,
        raw_content: htmlToText(p.bodyHtml),
        // Text-native: nothing to download, nothing to parse.
        parse_status: (p.bodyHtml ? "parsed" : "pending") as "parsed" | "pending",
        updated_at_source: p.updatedAtSource,
        effective_date: p.updatedAtSource,
        effective_date_source: "page.updated_at",
      }));

      const { error } = await admin
        .from("artifacts")
        .upsert(rows, { onConflict: "course_id,canvas_id" });
      if (error) throw new Error(`pages: ${error.message}`);
      counts.pages = rows.length;
      counts.artifacts += rows.length;
    }

    // --- files -----------------------------------------------------------
    // Rows are created now with parse_status 'pending'; the bytes are fetched
    // and hashed in a second pass so a slow download cannot stall the sync.
    const needFiles: {
      artifactId: string;
      canvasId: string;
      title: string;
      sourceUrl: string | null;
    }[] = [];
    /** Datasets to describe rather than ingest. Same shape, different endpoint. */
    const needHeads: {
      artifactId: string;
      canvasId: string;
      title: string;
      sourceUrl: string | null;
    }[] = [];
    if (payload.files.length) {
      const capacity = limits.maxArtifactsPerCourse - counts.artifacts;
      const accepted = payload.files.slice(0, Math.max(capacity, 0));

      if (accepted.length) {
        // Preserve the state of files we have already fetched and parsed.
        // Canvas re-lists every file on every sync, and blindly upserting
        // parse_status would flip a parsed artifact back to 'pending' forever:
        // it keeps its content_hash so it is never re-downloaded, but the
        // dashboard reports it as unindexed and the counts never settle.
        const { data: existing } = await admin
          .from("artifacts")
          .select("canvas_id, parse_status, content_hash")
          .eq("user_id", userId)
          .eq("course_id", courseId)
          .in("canvas_id", accepted.map((f) => f.canvasId));

        const settled = new Map(
          (existing ?? [])
            .filter((r) => r.content_hash)
            .map((r) => [r.canvas_id as string, r.parse_status as string])
        );

        const rows = accepted.map((f) => {
          // Datasets and archives are catalogued but never downloaded. The row
          // still exists so an assistant can tell a student the file is there;
          // it just never enters the extraction and embedding pipeline.
          // Tier-aware, so we do not list a file as needed and then reject its
          // bytes at upload. The extension would have paid for the download.
          const extractable = shouldExtractContent(f.mime, f.byteSize, maxFileBytes(tier), f.title);
          return {
            user_id: userId,
            course_id: courseId,
            canvas_id: f.canvasId,
            kind: f.kind,
            title: f.title,
            source_url: f.sourceUrl,
            mime: f.mime,
            byte_size: f.byteSize,
            parse_status: (settled.get(f.canvasId) ??
              (extractable ? "pending" : "skipped")) as "pending" | "skipped" | "parsed" | "failed",
            updated_at_source: f.updatedAtSource,
            effective_date: f.updatedAtSource,
            effective_date_source: "file.updated_at",
          };
        });

        const { data: savedFiles, error } = await admin
          .from("artifacts")
          .upsert(rows, { onConflict: "course_id,canvas_id" })
          .select("id, canvas_id");
        if (error) throw new Error(`files: ${error.message}`);
        counts.artifacts += rows.length;

        // New slides and readings. Lower significance than an assignment on
        // purpose: worth knowing this week, never worth an interruption.
        if (watching) {
          changes.push(
            ...creationChanges(
              "artifact",
              savedFiles ?? [],
              new Set((existing ?? []).map((r) => r.canvas_id as string))
            )
          );
        }

        // Hand back our artifact ids, not Canvas ids: the extension downloads
        // the bytes and posts them straight to /api/artifacts/upload, which
        // addresses artifacts by our own primary key.
        const { data: unfetched } = await admin
          .from("artifacts")
          .select("id, canvas_id, title, source_url")
          .eq("user_id", userId)
          .eq("course_id", courseId)
          .is("content_hash", null)
          .eq("parse_status", "pending")
          .in("canvas_id", accepted.map((f) => f.canvasId));

        needFiles.push(
          ...(unfetched ?? []).map((r) => ({
            artifactId: r.id as string,
            canvasId: r.canvas_id as string,
            title: r.title as string,
            sourceUrl: r.source_url as string | null,
          }))
        );
      }

      // Datasets are excluded from extraction on purpose and were therefore
      // invisible. Their shape is not: the extension reads the first few tens
      // of kilobytes of each and /api/artifacts/profile turns that into a
      // description of the columns. Requested only once per file, because
      // `raw_content` being null is what marks one as unprofiled.
      {
        const { data: unprofiled } = await admin
          .from("artifacts")
          .select("id, canvas_id, title, source_url, mime")
          .eq("user_id", userId)
          .eq("course_id", courseId)
          .eq("parse_status", "skipped")
          .is("raw_content", null)
          .in("canvas_id", accepted.map((f) => f.canvasId));

        needHeads.push(
          ...(unprofiled ?? [])
            .filter((r) => isDelimitedDataset(r.mime as string | null, r.title as string))
            .map((r) => ({
              artifactId: r.id as string,
              canvasId: r.canvas_id as string,
              title: r.title as string,
              sourceUrl: r.source_url as string | null,
            }))
        );
      }

      if (accepted.length < payload.files.length) {
        payload.warnings.push(
          `${payload.files.length - accepted.length} files skipped: ${tier} plan indexes ` +
            `${limits.maxArtifactsPerCourse} per course`
        );
      }
    }

    // Material has landed for a course. The step after installing and before
    // ever seeing the product work, and the one where a broken Canvas parser
    // shows up as a cliff in the funnel rather than as silence.
    void recordStep("course_synced", { userId, props: { artifacts: counts.artifacts } });

    const changesDetected = await recordChanges(admin, userId, courseId, changes);

    await admin
      .from("courses")
      .update({ brain_status: counts.artifacts > 0 ? "ready" : "attention" })
      .eq("id", courseId)
      .eq("user_id", userId);

    if (run) {
      // "Partial" must mean data was lost, not that anything was said.
      //
      // Every warning used to make a run partial, and the most common warning
      // is not a problem: many institutions restrict the Files tab while
      // leaving Modules readable, so Syla reaches the files another way and
      // says so. Two of three real courses emit that note on every sync, which
      // meant every sync a student ever ran reported "partial" while being
      // completely fine. A status that is always yellow tells them nothing, and
      // trains them to ignore it on the day it turns yellow for a real reason.
      const INFORMATIONAL = [/files reached through modules/i];
      const lostData = payload.warnings.filter(
        (w) => !INFORMATIONAL.some((p) => p.test(w))
      );

      await admin
        .from("sync_runs")
        .update({
          status: lostData.length ? "partial" : "success",
          counts_json: counts,
          // Stored verbatim. The status says a run was partial; only this says
          // which endpoint was blocked, which list was truncated, or which
          // course came back empty, and without it "partial" is unactionable.
          warnings: payload.warnings.length ? payload.warnings : null,
          files_via: payload.warnings.some((w) => w.includes("modules")) ? "modules" : "files",
          finished_at: new Date().toISOString(),
        })
        .eq("id", run.id);
    }

    return NextResponse.json(
      {
        courseId,
        syncRunId: run?.id ?? null,
        needFiles,
        needHeads,
        changesDetected,
        counts,
        warnings: payload.warnings,
      },
      { headers: DEVICE_CORS }
    );
  } catch (e) {
    const message = (e as Error).message;
    if (run) {
      await admin
        .from("sync_runs")
        .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
        .eq("id", run.id);
    }

    /*
     * Move the course out of "syncing" too.
     *
     * The upsert above sets `brain_status` to "syncing" on the way in, and only
     * the success path ever set it to anything else. A sync that threw left the
     * course claiming to be mid-import forever: the dashboard shows a spinner,
     * the student waits, and nothing is coming. That reads as Syla being slow
     * rather than Syla having failed, which is the worse of the two to be
     * wrong about, because a student waits for slow and acts on failed.
     *
     * `error`, not `attention`. The status vocabulary gives them different
     * sentences and only one of them is true here: attention says "Needs
     * sources, check the extension could reach the Files or Modules tab", which
     * sends someone to look at Canvas permissions when the actual problem was
     * on our side. `error` says the sync did not finish and points at Health,
     * which is where the reason is.
     *
     * Best-effort by design. This runs while already handling a failure, and a
     * second error here must not replace the real one in the response.
     */
    await admin
      .from("courses")
      .update({ brain_status: "error" })
      .eq("user_id", userId)
      .eq("canvas_course_id", payload.course.canvasCourseId)
      .then(() => undefined, () => undefined);

    return fail("ingest_failed", 500, e, { headers: DEVICE_CORS, userId });
  }
}
