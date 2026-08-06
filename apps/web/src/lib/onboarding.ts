import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * How far a student actually got, derived rather than remembered.
 *
 * The page this feeds used to be four static steps that never knew whether any
 * of them was done. Closing the tab lost your place, and a student returning on
 * a second machine was told to start over on work their account had already
 * finished.
 *
 * Every signal here is a row that only exists because the thing happened. A
 * device row means the extension really did sign in; a course row means a sync
 * really did complete; an OAuth grant means an assistant really did connect;
 * an activity row means one really did ask a question. None of it can be true
 * while the student is stuck, and none of it is a flag anybody can set by
 * clicking.
 *
 * Read on the user-scoped client, so RLS is the isolation.
 */

export interface OnboardingStep {
  /** True when the underlying rows say so. */
  done: boolean;
  /** What we know, for the student to recognise. Null while the step is open. */
  detail: string | null;
}

export interface Onboarding {
  profile: OnboardingStep;
  extension: OnboardingStep;
  classes: OnboardingStep;
  term: OnboardingStep;
  assistant: OnboardingStep;
  firstAnswer: OnboardingStep;
  /**
   * Install to first grounded answer, in minutes.
   *
   * docs/PLAN.md §8 names this as the measurement that decides whether the
   * wedge is right: past five minutes, the extension requirement is costing
   * more than the context layer is worth. Derived from timestamps that already
   * exist rather than instrumented, so it costs nothing and cannot drift out of
   * step with what happened.
   */
  minutesToFirstAnswer: number | null;
  /** Every step done. The page congratulates rather than instructs. */
  complete: boolean;
}

function agoLabel(iso: string | null): string {
  if (!iso) return "";
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "yesterday" : `${days}d ago`;
}

export async function loadOnboarding(): Promise<Onboarding> {
  const supabase = await createClient();

  const [profileRow, devices, courses, termRow, grants, activity] = await Promise.all([
    supabase
      .from("users")
      .select("institution, academic_calendar, academic_calendar_confirmed_at")
      .maybeSingle(),
    supabase
      .from("devices")
      .select("label, last_seen_at, created_at")
      .order("created_at", { ascending: true }),
    supabase.from("courses").select("id, code, name"),
    supabase
      .from("academic_terms")
      .select("label, ends_on, confirmed_at")
      .eq("status", "current")
      .maybeSingle(),
    supabase
      .from("oauth_tokens")
      .select("client_id, created_at, oauth_clients(client_name)")
      .is("revoked_at", null)
      .order("created_at", { ascending: true }),
    supabase
      .from("assistant_activity")
      .select("occurred_at, tool")
      .order("occurred_at", { ascending: true })
      .limit(1),
  ]);

  const device = devices.data?.[0] ?? null;
  const courseRows = courses.data ?? [];
  const grant = grants.data?.[0] ?? null;
  const first = activity.data?.[0] ?? null;
  const termData = termRow.data;
  const profileData = profileRow.data;

  const profile: OnboardingStep = {
    done: Boolean(
      profileData?.institution &&
        profileData?.academic_calendar &&
        profileData?.academic_calendar_confirmed_at
    ),
    detail:
      profileData?.institution && profileData?.academic_calendar
        ? `${profileData.institution} · ${
            profileData.academic_calendar === "quarter" ? "Quarter system" : "Semester system"
          }`
        : null,
  };

  // Counted in the database for the reason 0011_course_stats.sql records: a
  // count taken by measuring a fetched array stops going up at a thousand.
  let materials = 0;
  if (courseRows.length) {
    const { data: stats } = await supabase
      .from("course_stats")
      .select("materials")
      .in(
        "course_id",
        courseRows.map((c) => c.id as string)
      );
    materials = (stats ?? []).reduce((n, s) => n + Number(s.materials ?? 0), 0);
  }

  const clientName = (() => {
    const c = grant?.oauth_clients as unknown;
    return (
      (Array.isArray(c)
        ? (c[0] as { client_name?: string })?.client_name
        : (c as { client_name?: string } | null)?.client_name) ?? "An assistant"
    );
  })();

  /**
   * Only claimed when the interval is plausibly one sitting.
   *
   * Two ways this number lies. An account that existed before the activity log
   * shipped measures "device created" against "first row in a table that did
   * not exist yet" — on the founding account that reads as 4,487 minutes. And a
   * student who installs, walks away, and returns on Thursday did not take
   * three days to onboard; they took four minutes across a gap.
   *
   * Either way the number stops describing onboarding, and PLAN.md §8 wants it
   * for a five-minute threshold. Past a day it is dropped rather than shown,
   * because a wrong measurement is worse than a missing one when the whole
   * point of it is to decide whether the wedge works.
   */
  const rawMinutes =
    device?.created_at && first?.occurred_at
      ? Math.round(
          (new Date(first.occurred_at as string).getTime() -
            new Date(device.created_at as string).getTime()) /
            60_000
        )
      : null;
  const PLAUSIBLE_MINUTES = 24 * 60;
  const minutesToFirstAnswer =
    rawMinutes !== null && rawMinutes >= 0 && rawMinutes <= PLAUSIBLE_MINUTES
      ? rawMinutes
      : null;

  const extension: OnboardingStep = {
    done: Boolean(device),
    detail: device
      ? `${(device.label as string | null) ?? "This browser"} · seen ${agoLabel(device.last_seen_at as string | null)}`
      : null,
  };

  const classes: OnboardingStep = {
    // A device that has never synced is not a connected class, so this is
    // deliberately not implied by the step above.
    done: courseRows.length > 0,
    detail: courseRows.length
      ? `${courseRows.length} ${courseRows.length === 1 ? "class" : "classes"} · ${materials.toLocaleString()} materials`
      : null,
  };

  const term: OnboardingStep = {
    done: Boolean(termData?.ends_on && termData?.confirmed_at),
    detail:
      termData?.label && termData?.ends_on
        ? `${termData.label} · ends ${new Date(`${termData.ends_on}T00:00:00`).toLocaleDateString()}`
        : null,
  };

  const assistant: OnboardingStep = {
    done: Boolean(grant),
    detail: grant ? `${clientName} · connected ${agoLabel(grant.created_at as string)}` : null,
  };

  const firstAnswer: OnboardingStep = {
    done: Boolean(first),
    detail: first
      ? minutesToFirstAnswer !== null
        ? `Asked ${agoLabel(first.occurred_at as string)} · ${minutesToFirstAnswer} minutes from install`
        : `Asked ${agoLabel(first.occurred_at as string)}`
      : null,
  };

  return {
    profile,
    extension,
    classes,
    term,
    assistant,
    firstAnswer,
    minutesToFirstAnswer,
    complete:
      profile.done && extension.done && classes.done && term.done && assistant.done && firstAnswer.done,
  };
}
