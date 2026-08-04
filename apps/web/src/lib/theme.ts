/**
 * The theme override.
 *
 * Syla follows the operating system by default, which is the right default and
 * the one docs/SURFACE.md §5 settles. This is the escape hatch: a student
 * reading at one in the morning may want dark on a machine set to light, and a
 * product that refuses is being principled at their expense.
 *
 * Implemented as a `data-theme` attribute on the root element, which globals.css
 * already honours — the hooks were written when the token layer landed, so this
 * is a button rather than a refactor.
 *
 * Not "server-only": the same constants are read by the inline script that runs
 * before first paint and by the menu that sets them.
 */

export type ThemeChoice = "system" | "light" | "dark";

export const THEME_KEY = "syla.theme";

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  // Removing the attribute is what hands control back to the media query.
  // Setting it to "system" would be a value globals.css does not match, so the
  // page would fall through to the light defaults and look broken at night.
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

export function readTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

/**
 * Runs before the first paint, from a blocking inline script.
 *
 * Without it a student who chose dark gets one white frame on every navigation
 * that reloads the document, which is worse than not offering the choice.
 * Deliberately tiny and deliberately silent: it runs before React, before the
 * stylesheet finishes, and an exception here would be an exception on every
 * page load.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
