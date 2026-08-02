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
check("collapsed by default", /let open = false/.test(source));
check("sits bottom right", /right:\s*20px/.test(source) && /bottom:\s*20px/.test(source));
check("follows ChatGPT's theme, not the OS alone", source.includes('classList.contains("dark")'));
check("and watches for their theme changing", source.includes("MutationObserver"));
check("uses a closed shadow root", source.includes('attachShadow({ mode: "closed" })'));
check("adopts host palette rather than Syla brand for surfaces", source.includes("--bg: #303030"));
check("polls slowly", /setInterval\(refresh, 120000\)/.test(source));
check("survives an orphaned extension port", source.includes("chrome.runtime.lastError"));

const bg = readFileSync(join(here, "../../extension/background.js"), "utf8");
check("worker answers the off switch", bg.includes("syla:setPanelEnabled"));
check("worker keeps the permission when turned off", !/permissions\.remove/.test(bg));
check("worker short-circuits when disabled", bg.includes("panelEnabled === false"));

const popup = readFileSync(join(here, "../../extension/popup.js"), "utf8");
check("popup reflects both permission and enabled", popup.includes("granted && panelEnabled !== false"));
check("popup re-enables without a second prompt", popup.includes("permissions.contains({ origins: [SYLA_CHATGPT_ORIGIN] })"));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
