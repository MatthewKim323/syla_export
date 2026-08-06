import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await createAdminClient()
    .from("users")
    .select("id", { count: "exact", head: true });

  if (error) {
    console.error("[health] database check failed", { code: error.code });
    return NextResponse.json({ status: "degraded" }, { status: 503 });
  }

  return NextResponse.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
