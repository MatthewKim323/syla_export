import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { AcademicCalendar } from "@syla/core";
import type { InstitutionSearchResult } from "@/lib/institutions";
import { consume } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const SearchInput = z.string().trim().min(2).max(80);

type InstitutionRow = {
  unit_id: number;
  name: string;
  city: string;
  state: string;
  website: string | null;
  calendar_code: number | null;
  calendar_label: string | null;
  calendar: AcademicCalendar | null;
};

/** Authenticated autocomplete over the locally imported IPEDS snapshot. */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  // Metered per account: a person types their school once or twice.
  const gate = await consume("institutions", user.id);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: gate.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds) } }
    );
  }

  const parsed = SearchInput.safeParse(request.nextUrl.searchParams.get("q"));
  if (!parsed.success) return NextResponse.json({ results: [] });

  const { data, error } = await createAdminClient().rpc("search_institutions", {
    p_query: parsed.data,
    p_limit: 8,
  });
  if (error) {
    console.error("institution search failed", error.message);
    return NextResponse.json({ error: "institution_search_failed" }, { status: 500 });
  }

  const results: InstitutionSearchResult[] = ((data ?? []) as InstitutionRow[]).map((row) => ({
    unitId: row.unit_id,
    name: row.name,
    city: row.city,
    state: row.state,
    website: row.website,
    calendarCode: row.calendar_code,
    calendarLabel: row.calendar_label,
    calendar: row.calendar,
  }));

  return NextResponse.json(
    { results },
    { headers: { "Cache-Control": "private, max-age=30" } }
  );
}
