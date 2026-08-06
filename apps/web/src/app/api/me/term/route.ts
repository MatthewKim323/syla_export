import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const TermInput = z.object({
  termId: z.string().uuid(),
  endsOn: z.iso.date(),
});

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const parsed = TermInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_term" }, { status: 400 });

  const end = new Date(`${parsed.data.endsOn}T23:59:59.999Z`);
  const latest = new Date();
  latest.setUTCDate(latest.getUTCDate() + 400);
  if (end <= new Date() || end > latest) {
    return NextResponse.json({ error: "invalid_term_end" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("academic_terms")
    .update({ ends_on: parsed.data.endsOn, confirmed_at: new Date().toISOString() })
    .eq("id", parsed.data.termId)
    .eq("status", "current")
    .select("id");
  if (error || !data?.length) {
    return NextResponse.json({ error: "term_update_failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

