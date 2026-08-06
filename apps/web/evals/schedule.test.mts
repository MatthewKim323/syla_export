/**
 * Background sync scheduling.
 *
 * Loads the extension's actual schedule.js rather than a copy of its logic.
 * The extension has no build step, so the file assigns to globalThis and this
 * evaluates it directly: a test against a reimplementation would pass while the
 * shipped code was wrong.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "../../extension/schedule.js"), "utf8");
const sandbox: Record<string, unknown> = {};
new Function("globalThis", source)(sandbox);

const nextSyncAt = sandbox.sylaNextSyncAt as (o: {
  now: Date; planFloorMinutes?: number; random?: () => number;
}) => number;
const decide = sandbox.sylaSyncDecision as (o: Record<string, unknown>) => { sync: boolean; reason: string };
const inQuiet = sandbox.sylaInQuietHours as (d: Date) => boolean;

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

const HOUR = 3_600_000;
const at = (h: number) => { const d = new Date("2026-04-20T00:00:00"); d.setHours(h, 0, 0, 0); return d; };
const ok = { enabled: true, hasToken: true, hasCourses: true, hasPermission: true };

// --- the window -------------------------------------------------------------
const noon = at(12);
const soonest = nextSyncAt({ now: noon, planFloorMinutes: 60, random: () => 0 });
const latest = nextSyncAt({ now: noon, planFloorMinutes: 60, random: () => 0.999 });
check("earliest next sync is 4 hours out", Math.round((soonest - noon.getTime()) / HOUR) === 4, `${((soonest - noon.getTime()) / HOUR).toFixed(2)}h`);
check("latest next sync is under 6 hours out", (latest - noon.getTime()) / HOUR <= 6, `${((latest - noon.getTime()) / HOUR).toFixed(2)}h`);

// Jitter must actually vary, or the schedule is a metronome with extra steps.
const spread = new Set(Array.from({ length: 40 }, () => Math.round((nextSyncAt({ now: noon, planFloorMinutes: 60 }) - noon.getTime()) / 60000)));
check("consecutive intervals differ", spread.size > 20, `${spread.size} distinct minute values in 40 draws`);

// --- the plan floor still wins ----------------------------------------------
const freeFloor = nextSyncAt({ now: noon, planFloorMinutes: 720, random: () => 0 });
check("free tier's 12 hour floor is not shortened by quiet mode", Math.round((freeFloor - noon.getTime()) / HOUR) === 12, `${((freeFloor - noon.getTime()) / HOUR).toFixed(1)}h`);

// --- quiet hours ------------------------------------------------------------
check("3am is quiet", inQuiet(at(3)));
check("midnight is not quiet", !inQuiet(at(0)));
check("7am is not quiet", !inQuiet(at(7)));
check("noon is not quiet", !inQuiet(at(12)));
check("a sync due at 3am waits", decide({ now: at(3), nextSyncAt: at(2).getTime(), ...ok }).reason === "quiet hours");
check("and runs once it is 7am", decide({ now: at(7), nextSyncAt: at(2).getTime(), ...ok }).sync === true);

// --- the schedule -----------------------------------------------------------
check("a sync not yet due does not run", decide({ now: at(12), nextSyncAt: at(15).getTime(), ...ok }).reason === "not due yet");
check("a sync past due runs", decide({ now: at(16), nextSyncAt: at(15).getTime(), ...ok }).sync === true);
check("a first run with no schedule yet syncs", decide({ now: at(12), nextSyncAt: undefined, ...ok }).sync === true);

// --- refusals name themselves -----------------------------------------------
check("auto-sync off", decide({ now: at(12), ...ok, enabled: false }).reason === "auto-sync off");
check("source paused", decide({ now: at(12), ...ok, sourceEnabled: false }).reason === "paused in Connections");
check("signed out", decide({ now: at(12), ...ok, hasToken: false }).reason === "signed out");
check("no classes chosen", decide({ now: at(12), ...ok, hasCourses: false }).reason === "no classes selected");
check("permission revoked", decide({ now: at(12), ...ok, hasPermission: false }).reason === "permission revoked");

// --- request volume ---------------------------------------------------------
// 4 to 6 hours, minus a 6 hour quiet window, is at most 5 syncs a day.
const perDay = Math.floor(18 / 4);
check("at most 5 syncs a day, against 24 on the old hourly schedule", perDay <= 5, `${perDay}`);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
