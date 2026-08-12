import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AcademicCalendar } from "@syla/core";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { refuse } from "@/lib/errors";
import { recordStep } from "@/lib/funnel";

const ProfileInput = z.object({
  institution: z.string().trim().min(2).max(120),
  institutionUnitId: z.number().int().positive().nullable(),
  academicCalendar: AcademicCalendar,
});

/** Confirm the school profile that drives term naming and pass selection. */
export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const parsed = ProfileInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return refuse("invalid_profile", 400, {
      publicFields: { issues: parsed.error.issues.slice(0, 3) },
    });
  }

  const directoryInstitution = parsed.data.institutionUnitId
    ? await createAdminClient()
        .from("institutions")
        .select("unit_id, name, calendar")
        .eq("unit_id", parsed.data.institutionUnitId)
        .maybeSingle()
    : null;
  if (directoryInstitution?.error) {
    return NextResponse.json({ error: "institution_lookup_failed" }, { status: 500 });
  }
  if (parsed.data.institutionUnitId && !directoryInstitution?.data) {
    return NextResponse.json({ error: "invalid_institution" }, { status: 400 });
  }

  const institution = directoryInstitution?.data?.name ?? parsed.data.institution;
  const directoryCalendar = directoryInstitution?.data?.calendar ?? null;

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("users")
    .update({
      institution,
      institution_unit_id: directoryInstitution?.data?.unit_id ?? null,
      institution_confirmed_at: now,
      academic_calendar: parsed.data.academicCalendar,
      academic_calendar_source:
        directoryCalendar === parsed.data.academicCalendar ? "institution_directory" : "student",
      academic_calendar_confirmed_at: now,
    })
    .eq("auth_user_id", user.id);
  if (error) {
    return NextResponse.json({ error: "profile_update_failed" }, { status: 500 });
  }
  await supabase
    .from("academic_terms")
    .update({ calendar: parsed.data.academicCalendar })
    .eq("status", "current");

  /*
   * Resolved rather than assumed. This route updates by `auth_user_id`, which
   * is the Supabase auth id, while every foreign key in the funnel references
   * `users.id`. They are different uuids that never collide, which is exactly
   * the confusion that made device revocation silently 404 for every student
   * until it was found in an audit.
   */
  const { data: row } = await supabase
    .from("users")
    .select("id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  void recordStep("school_confirmed", { userId: (row?.id as string) ?? null });

  return NextResponse.json({ ok: true });
}
