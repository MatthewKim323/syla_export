import { createAdminClient } from "../src/lib/supabase/admin";
import { retrieve } from "../src/lib/retrieval";
import { preflightEmail } from "../preflight/account.mts";
const admin = createAdminClient();
const { data: u } = await admin.from("users").select("id").eq("email", preflightEmail()).single();
// Genuinely unscoped, the case where a 405-chunk textbook could drown a lecture deck.
for (const q of ["substitution effect","linear regression","interaction term","how do i read a residual plot"]) {
  const r = await retrieve({ userId: u!.id, query: q, courseIds: null, limit: 4 });
  console.log(`\n"${q}"  top cosine ${r.debug.topCosine}`);
  for (const p of r.passages) console.log(`   ${p.score.toFixed(3)}  ${p.citation.kind.padEnd(9)} ${p.citation.course.slice(0,14).padEnd(14)} ${p.citation.artifact.slice(0,42)}`);
}
