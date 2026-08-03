/**
 * What students actually cost.
 *
 * The $8 price was modelled from one corpus. This reads what was really spent,
 * so the model can be checked against reality before there are enough students
 * for being wrong to matter.
 *
 *   pnpm costs              last 30 days
 *   pnpm costs --days=7
 */
import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { costsByUser } from "../src/lib/usage.ts";
import { PRO_PRICE_CENTS, formatPrice } from "@syla/core";

const arg = process.argv.slice(2).find((a) => a.startsWith("--days="));
const days = arg ? Number(arg.split("=")[1]) : 30;

const admin = createAdminClient();
const rows = await costsByUser(admin, { sinceDays: days });

if (!rows.length) {
  console.log(
    `No recorded spend in the last ${days} days.\n\n` +
      `Costs are recorded from the moment this shipped, so an existing corpus\n` +
      `that was already indexed shows nothing. Sync a course to see rows.`
  );
  process.exit(0);
}

const usd = (n: number) => `$${n.toFixed(4)}`;
console.log(`Spend per student, last ${days} days\n`);
console.log("EMAIL                                TIER    TOTAL      EMBED      CONTEXT    RERANK");
for (const r of rows) {
  console.log(
    `${(r.email || r.userId).slice(0, 34).padEnd(36)} ${(r.tier || "?").padEnd(6)} ` +
      `${usd(r.totalUsd).padStart(9)} ${usd(r.byOperation.embed ?? 0).padStart(10)} ` +
      `${usd(r.byOperation.contextualize ?? 0).padStart(10)} ${usd(r.byOperation.rerank ?? 0).padStart(9)}`
  );
}

const total = rows.reduce((n, r) => n + r.totalUsd, 0);
const paying = rows.filter((r) => r.tier === "pro" || r.tier === "plus");
const price = PRO_PRICE_CENTS / 100;

console.log(`\n${"─".repeat(78)}`);
console.log(`  students with spend   ${rows.length}   (${paying.length} paying)`);
console.log(`  total                 ${usd(total)}`);
console.log(`  mean per student      ${usd(total / rows.length)}`);
console.log(`  worst student         ${usd(rows[0].totalUsd)}  ${rows[0].email}`);

if (paying.length) {
  const payingCost = paying.reduce((n, r) => n + r.totalUsd, 0) / paying.length;
  const margin = price - payingCost;
  console.log(
    `\n  at ${formatPrice(PRO_PRICE_CENTS)}/mo, a paying student costs ${usd(payingCost)} ` +
      `and leaves ${usd(margin)} (${((margin / price) * 100).toFixed(1)}% margin)`
  );
  // The number that actually decides the price: free users never pay it back,
  // so their cost is carried entirely by the ones who convert.
  const free = rows.filter((r) => r.tier === "free");
  if (free.length) {
    const freeCost = free.reduce((n, r) => n + r.totalUsd, 0) / free.length;
    console.log(
      `  each free student costs ${usd(freeCost)}, so one conversion carries ` +
        `${Math.floor(margin / Math.max(freeCost, 1e-9))} of them`
    );
  }
}
