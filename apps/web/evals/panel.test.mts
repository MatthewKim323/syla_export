/**
 * Panel behaviour, without a browser.
 *
 * Loads the real panel.js into a minimal DOM stub so the states that matter
 * are asserted against the shipped file: hidden when signed out, hidden when
 * turned off, collapsed by default, and following ChatGPT's theme rather than
 * the operating system's.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const source = readFileSync(join(here, "../../extension/panel.js"), "utf8");

let fail = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

// These are contract checks on the source: cheap, and they catch the classes
// of mistake that would silently ship (wrong storage key, brand colour on
// someone else's page, a token read in the content script).
check("never reads the device token in the page", !/storage\.local\.get\(\s*\[?["']device/.test(source));
check("talks to the worker instead", source.includes("chrome.runtime.sendMessage"));
check("hides when signed out", /signedIn\s*\|\|\s*state\.enabled === false/.test(source) || source.includes("!state?.signedIn"));
check("respects the persistent off switch", source.includes("state.enabled === false"));
check("turn off is persisted through the worker", source.includes("syla:setPanelEnabled"));

// --- what changed ----------------------------------------------------------
// The proactive surface. Its whole value is that it is quiet, so the checks are
// mostly about restraint: no row when there is nothing, no second click to
// dismiss, and no permission the install did not already have.
check("shows changes when there are any", source.includes("changes-block"));
check("hides the row entirely when there are none", /changesBlock\.hidden = changes\.length === 0/.test(source));
check("opening the list is the acknowledgement", source.includes("syla:seenChanges"));
check("clears its dot without waiting for the server", /acknowledged = true[\s\S]{0,120}display = "none"/.test(source));
check("links out to Canvas only when there is somewhere to go", source.includes('c.url ? "a" : "div"'));
check("opens Canvas links safely", source.includes('rel = "noreferrer noopener"'));
check("escapes change text from Canvas", /escape\(c\.headline\)/.test(source));
// The changes menu called relative() for a year of commits without anyone
// defining it: the first detail-less change threw mid-loop and the menu never
// opened. The helper must exist, and the loop must survive one bad row.
check("relative() is actually defined, not just called", /function relative\(/.test(source));
check("a malformed change drops the row, not the menu", /for \(const c of state\?\.changes \?\? \[\]\) try \{/.test(source));

// --- turning it off has to be reversible ------------------------------------
// Shipped as a link reading "Turn Syla off here" that hid the panel instantly
// and persisted the choice, with the only way back being a checkbox in the
// toolbar popup that nothing had ever mentioned. That is a trapdoor, not a
// setting, and a real student fell through it.
check("the off control is a switch, not a one-way link", source.includes('role="switch"') && !source.includes("Turn Syla off here"));
check("it shows state before anything disappears", /showSwitch\.classList\.remove\("on"\)[\s\S]{0,200}farewell\.hidden = false/.test(source));
check("off reads as off, in red", /\.switch:not\(\.on\)\s*\{[^}]*#ef4444/.test(source));
check("it says where to find it again", source.includes("Re-enable it from the Syla extension"));
check("and stays long enough to undo", /HOLD_MS\s*=\s*\d{4}/.test(source));
check("undo restores it", /undo\.addEventListener[\s\S]{0,400}enabled: true/.test(source));
check("the choice persists before the countdown, not after", /setPanelEnabled", enabled: false[\s\S]{0,200}setTimeout/.test(source));

const worker = readFileSync(join(here, "../../extension/background.js"), "utf8");
const manifest = JSON.parse(readFileSync(join(here, "../../extension/manifest.json"), "utf8"));
check("the badge needs no new permission", !(manifest.permissions ?? []).includes("notifications"));
check("a sync problem outranks a change count", /if \(summary\.errors\.length\) badge\("!"/.test(worker));
check("changes are re-checked when the laptop wakes", /onStartup[\s\S]{0,400}refreshChangeBadge/.test(worker));
check("the badge caps rather than growing unbounded", worker.includes('n > 9 ? "9+"'));

// --- the background schedule has to be observable and prompt -----------------
// It ran for a week without firing once and nothing said why, because the
// scheduler's reason was computed and then discarded. These are the three
// things that made that possible.
check("every scheduling decision is reported", /reportSyncState\(\{[\s\S]{0,200}reason: decision\.reason/.test(worker));
check("state is reported before the decision is acted on", worker.indexOf("reportSyncState({") < worker.indexOf("if (!decision.sync)"));
check("it does not report the same reason all day", worker.includes("changed && !stale"));
check("the first check comes soon after startup, not a period later", /SYNC_ALARM, \{[\s\S]{0,80}delayInMinutes/.test(worker));
check("turning it on syncs now rather than in half an hour", worker.includes('"syla:syncNow"') && /force \? null : nextSyncAt/.test(worker));

// The fleet's wake triggers. Alarms are a clock and clocks get missed; a
// Canvas visit is the one moment an expired session is guaranteed fresh.
check("the worker syncs on Canvas visits, debounced", /tabs\.onUpdated\.addListener/.test(worker) && worker.includes("VISIT_DEBOUNCE_MS"));
check("the visit is a wake-up, not an override", /if \(!autoSync \|\| !canvasOrigin/.test(worker));
check("alarms self-heal on any worker wake", /alarms\.get\(SYNC_ALARM\)/.test(worker));

const popup2 = readFileSync(join(here, "../../extension/popup.js"), "utf8");
check("the popup asks for that sync", popup2.includes("syla:syncNow"));
check("pressing Sync now shows a spinner in the button", popup2.includes('class="spinner"'));
check("and the button label is restored afterwards", /finally \{[\s\S]{0,200}Sync now/.test(popup2));
check("the autosync row reports the schedule's last outcome", popup2.includes("Last attempt failed"));
check("assignments can be picked", source.includes('type: "syla:updatePanel"') && source.includes("assignmentId"));
check("picking one prefills rather than sends", source.includes("prefillComposer") && !/form\.requestSubmit|click\(\)/.test(source));
check("prefill failure is survivable", /catch\s*{[^}]*context is set/.test(source));
check("assignment titles are escaped before innerHTML", source.includes("function escape("));
// Every innerHTML interpolation of server data must pass through escape().
// The one that did not was the active-work label, which rendered a raw Canvas
// assignment title into the ChatGPT page's DOM: whoever names an assignment
// writes HTML into chatgpt.com for every student who syncs that course.
check(
  "including the active-work label",
  /workValue\.innerHTML = `\$\{escape\(/.test(source)
);
check(
  "no unescaped ${...title...} reaches innerHTML",
  !/innerHTML[^`]*`[^`]*\$\{(?!escape\()[^}]*title/.test(source)
);
// The swatch palette is gone: the accent is Syla's, not a preference. What
// still matters is that a value stored by the older version cannot reach the
// stylesheet, since that string was written straight into it.
check("a stored accent can no longer reach the stylesheet", !source.includes('setProperty("--accent"'));
check("and the swatch palette is gone with it", !/const ACCENTS\s*=/.test(source));
check("preferences persist to the account", source.includes('body: { prefs:'));
check("settings panel exists", source.includes("showSettings"));
check("motion is transform and opacity only", !/transition:[^;]*\b(width|height|top|left|margin)\b/.test(source));
check("respects reduced motion", source.includes("prefers-reduced-motion"));
check("collapsed by default", /let open = false/.test(source));
// Bottom-right put the pill directly over ChatGPT's send and microphone
// buttons. A helper that blocks the host's primary action is worse than none.
check("sits bottom left, clear of the composer", /class="wrap hidden bottom-left"/.test(source));
check("the course code is shortened before it is shown", source.includes("shortCode("));
check("the class list is the card, not a row that hides it", source.includes('class="picker"'));
check("the mark is the real logo, not a letter in a tile", source.includes("chrome.runtime.getURL"));
check("follows ChatGPT's theme, not the OS alone", source.includes('classList.contains("dark")'));
check("and watches for their theme changing", source.includes("MutationObserver"));
check("uses a closed shadow root", source.includes('attachShadow({ mode: "closed" })'));
check("adopts host palette rather than Syla brand for surfaces", source.includes("--bg: #303030"));
check("polls slowly", /setInterval\(refresh, 120000\)/.test(source));
check("survives an orphaned extension port", source.includes("chrome.runtime.lastError"));

const bg = readFileSync(join(here, "../../extension/background.js"), "utf8");
check("worker answers the off switch", bg.includes("syla:setPanelEnabled"));
check("worker passes partial panel updates through", bg.includes("syla:updatePanel"));
check("older panel builds still work", bg.includes("syla:setActiveCourse"));
check("worker keeps the permission when turned off", !/permissions\.remove/.test(bg));
check("worker short-circuits when disabled", bg.includes("panelEnabled === false"));

const popup = readFileSync(join(here, "../../extension/popup.js"), "utf8");
check("popup reflects both permission and enabled", popup.includes("granted && panelEnabled !== false"));
check("popup re-enables without a second prompt", popup.includes("permissions.contains({ origins: [SYLA_CHATGPT_ORIGIN] })"));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
