import "server-only";

/**
 * The Syla card that renders inside a ChatGPT conversation.
 *
 * ChatGPT loads this as an MCP resource and runs it in a sandboxed iframe. A
 * tool points at it through `_meta["openai/outputTemplate"]`, and the host
 * delivers the tool's output to the frame rather than the frame fetching it.
 *
 * Deliberately dependency-free: a single inline module, no framework, no build
 * step, no external requests. Nested frames are blocked and any outbound domain
 * would have to be declared in `_meta.ui`, so the safest component is one that
 * needs neither. It also cannot break because a CDN changed.
 */

/*
 * ChatGPT renders a widget only when the resource is served as
 * `text/html+skybridge` under the `ui://widget/` scheme. The MCP Apps standard
 * MIME `text/html;profile=mcp-app` is accepted as a compatibility alias for
 * structured-content references, but it does not make ChatGPT draw anything,
 * and it fails silently: the resource resolves, the tool metadata validates,
 * and no card appears with no error anywhere to say why.
 */
export const WIDGET_URI = "ui://widget/syla-search.html";
export const WIDGET_MIME = "text/html+skybridge";

/*
 * The app icon, inlined inside the component. The widget may not fetch from
 * any outbound domain, so the mark travels inside the resource as a 2KB data
 * URI — the same icon-32 the toolbar and the store listing show, instead of a
 * letter S in a tinted square standing in for a logo that exists.
 */
const COMPONENT = String.raw`
const MARK_SRC = "data:image/png;base64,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";

const SET_GLOBALS = "openai:set_globals";

const $ = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };

/**
 * Follow the host's theme rather than the operating system's.
 *
 * prefers-color-scheme reports the OS setting, which is wrong whenever someone
 * runs ChatGPT in a theme that differs from their system: the card would sit
 * bright white inside a dark conversation. window.openai.theme is the host's
 * actual choice, so it wins, and the media query stays only as the fallback for
 * before the bridge reports in.
 */
function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

function applyLayout(globals) {
  // The host tells us how much room we have. Respecting it avoids an inner
  // scrollbar fighting the conversation's own.
  const max = globals?.maxHeight;
  if (typeof max === "number" && max > 0) {
    document.documentElement.style.setProperty("--syla-max-h", max + "px");
  }
  const safe = globals?.safeArea?.insets;
  if (safe) {
    document.documentElement.style.setProperty("--syla-pad-x", (safe.left || 0) + "px");
  }
}

function render(payload) {
  const root = document.getElementById("root");
  if (!root) return;
  root.innerHTML = "";

  const results = payload?.results ?? [];
  const card = $("div", "syla");

  const head = $("div", "head");
  const mark = $("img", "mark");
  mark.src = MARK_SRC;
  mark.alt = "";
  mark.width = 20;
  mark.height = 20;
  head.append(mark, $("span", "brand", "Syla"));
  if (results.length) {
    head.append($("span", "count", results.length + " source" + (results.length === 1 ? "" : "s")));
  }
  card.append(head);

  if (!results.length) {
    card.append($("div", "empty", "Nothing in your connected courses matched that. Syla only searches what it has indexed."));
    root.append(card);
    return;
  }

  const list = $("div", "list");
  for (const r of results) {
    const item = $("div", "item");
    const title = r.url ? $("a", "title", r.title) : $("div", "title", r.title);
    if (r.url) { title.href = r.url; title.target = "_blank"; title.rel = "noreferrer"; }
    item.append(title);
    if (r.snippet) item.append($("div", "snippet", r.snippet.slice(0, 240)));
    list.append(item);
  }
  card.append(list);
  root.append(card);
}

function pull() {
  const o = window.openai;
  if (!o) return;
  applyTheme(o.theme);
  applyLayout(o);
  const data = o.toolOutput ?? o.toolResponse ?? null;
  if (data) render(data.structuredContent ?? data);
}

// Globals arrive here, including the first delivery of toolOutput and every
// later theme change. Staying subscribed is what makes the card follow the
// conversation when someone flips ChatGPT to dark mid-thread.
window.addEventListener(SET_GLOBALS, (event) => {
  const globals = event?.detail?.globals;
  if (!globals) return;
  applyTheme(globals.theme);
  applyLayout(globals);
  const data = globals.toolOutput;
  if (data) render(data.structuredContent ?? data);
}, { passive: true });

// Output may already be present before this module runs, so read once as well
// as subscribing. A component that only listens renders blank whenever the host
// set globals before the frame booted.
document.addEventListener("DOMContentLoaded", pull);
pull();
`;

const STYLES = String.raw`
:root {
  --syla-bg: #ffffff;
  --syla-line: rgba(13, 30, 62, 0.1);
  --syla-ink: #0d1421;
  --syla-soft: #47546b;
  --syla-mute: #5f6c82;
  --syla-accent: #5b5bd6;
  --syla-rail: #ededfa;
  --syla-shadow: 0 1px 2px rgba(13, 30, 62, 0.04), 0 16px 38px -28px rgba(13, 30, 62, 0.24);
  --syla-max-h: none;
  --syla-pad-x: 0px;
}

/* Fallback only: correct until the host reports its own theme. */
@media (prefers-color-scheme: dark) {
  :root {
    --syla-bg: #1f2126;
    --syla-line: rgba(255, 255, 255, 0.11);
    --syla-ink: #ececf1;
    --syla-soft: #a9b1c0;
    --syla-mute: #8b93a3;
    --syla-accent: #8f8ff0;
    --syla-rail: #232340;
    --syla-shadow: none;
  }
}

/* The host's choice, which overrides the OS in both directions. */
:root[data-theme="light"] {
  --syla-bg: #ffffff;
  --syla-line: rgba(13, 30, 62, 0.1);
  --syla-ink: #0d1421;
  --syla-soft: #47546b;
  --syla-mute: #5f6c82;
  --syla-accent: #5b5bd6;
  --syla-rail: #ededfa;
  --syla-shadow: 0 1px 2px rgba(13, 30, 62, 0.04), 0 16px 38px -28px rgba(13, 30, 62, 0.24);
}
:root[data-theme="dark"] {
  --syla-bg: #1f2126;
  --syla-line: rgba(255, 255, 255, 0.11);
  --syla-ink: #ececf1;
  --syla-soft: #a9b1c0;
  --syla-mute: #8b93a3;
  --syla-accent: #8f8ff0;
  --syla-rail: #232340;
  --syla-shadow: none;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 0 var(--syla-pad-x);
  /* Inherit ChatGPT's own type stack so the card reads as part of the product. */
  font-family: ui-sans-serif, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  background: transparent;
  color: var(--syla-ink);
  -webkit-font-smoothing: antialiased;
}

.syla {
  border: 1px solid var(--syla-line);
  border-radius: 16px;
  background: var(--syla-bg);
  box-shadow: var(--syla-shadow);
  padding: 14px 16px;
  max-height: var(--syla-max-h);
  overflow: auto;
}
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.mark { width: 20px; height: 20px; border-radius: 6px; display: block; }
.brand { font-size: 13px; font-weight: 600; letter-spacing: -0.01em; }
.count {
  margin-left: auto;
  font-size: 10.5px; font-weight: 500; letter-spacing: 0.07em;
  text-transform: uppercase; color: var(--syla-mute);
}
.list { display: flex; flex-direction: column; gap: 10px; }
.item { padding-left: 10px; border-left: 2px solid var(--syla-rail); }
.title {
  display: block;
  font-size: 13.5px; font-weight: 500; line-height: 1.35;
  color: var(--syla-ink); text-decoration: none;
}
a.title:hover { color: var(--syla-accent); text-decoration: underline; }
.snippet {
  margin-top: 3px;
  font-size: 12px; line-height: 1.5; color: var(--syla-soft);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden;
}
.empty { font-size: 13px; line-height: 1.5; color: var(--syla-soft); }
`;

export const WIDGET_HTML = `<style>${STYLES}</style><div id="root"></div><script type="module">${COMPONENT}</script>`;
