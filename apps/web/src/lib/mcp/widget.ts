import "server-only";

/**
 * The Syla card that renders inside a ChatGPT conversation.
 *
 * ChatGPT loads this as an MCP resource and runs it in a sandboxed iframe. A tool points at it through
 * `_meta["openai/outputTemplate"]`, and the tool's output is delivered to the
 * frame rather than fetched by it.
 *
 * Deliberately dependency-free: a single inline module, no framework, no build
 * step, no external requests. Nested frames are blocked and any outbound domain
 * would have to be declared in `_meta.ui`, so the safest component is one that
 * needs neither. It also means this cannot break because a CDN changed.
 *
 * The palette is duplicated from apps/web/src/app/globals.css. There is no way
 * to share a stylesheet into a sandboxed frame, so these must be kept in sync
 * by hand.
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

const COMPONENT = String.raw`
const $ = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; };

function render(payload) {
  const root = document.getElementById("root");
  root.innerHTML = "";

  const results = payload?.results ?? [];
  const card = $("div", "syla");

  const head = $("div", "head");
  const mark = $("span", "mark", "S");
  head.append(mark, $("span", "brand", "Syla"));
  head.append($("span", "count", results.length ? results.length + " source" + (results.length === 1 ? "" : "s") : ""));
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

// The output can arrive before or after this module runs, so handle both and
// stay subscribed. A component that only reads once renders blank whenever the
// host is a little slower than the frame.
function pull() {
  const o = window.openai;
  const data = o?.toolOutput ?? o?.toolResponse ?? o?.output ?? null;
  if (data) render(data.structuredContent ?? data);
}

window.addEventListener("message", (e) => {
  const m = e.data;
  if (!m || typeof m !== "object") return;
  if (m.method === "ui/notifications/tool-result" || m.type === "openai:tool_result") {
    const p = m.params ?? m.payload ?? m.data;
    if (p) render(p.structuredContent ?? p);
  }
});

document.addEventListener("DOMContentLoaded", pull);
pull();
`;

const STYLES = String.raw`
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  background: transparent;
  color: #0d1421;
}
.syla {
  border: 1px solid rgba(13, 30, 62, 0.1);
  border-radius: 16px;
  background: #fff;
  padding: 14px 16px;
  box-shadow: 0 1px 2px rgba(13, 30, 62, 0.04), 0 16px 38px -28px rgba(13, 30, 62, 0.24);
}
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.mark {
  width: 20px; height: 20px; border-radius: 6px;
  background: #2563eb; color: #fff;
  display: grid; place-items: center;
  font-size: 11px; font-weight: 700;
}
.brand { font-size: 13px; font-weight: 600; letter-spacing: -0.01em; }
.count {
  margin-left: auto;
  font-size: 10.5px; font-weight: 500; letter-spacing: 0.07em;
  text-transform: uppercase; color: #5f6c82;
}
.list { display: flex; flex-direction: column; gap: 10px; }
.item { padding-left: 10px; border-left: 2px solid #dbe8fe; }
.title {
  display: block;
  font-size: 13.5px; font-weight: 500; line-height: 1.35;
  color: #0d1421; text-decoration: none;
}
a.title:hover { color: #2563eb; text-decoration: underline; }
.snippet {
  margin-top: 3px;
  font-size: 12px; line-height: 1.5; color: #47546b;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden;
}
.empty { font-size: 13px; line-height: 1.5; color: #47546b; }

@media (prefers-color-scheme: dark) {
  body { color: #e9eef7; }
  .syla { background: #171a1f; border-color: rgba(255, 255, 255, 0.1); }
  .title { color: #e9eef7; }
  .snippet { color: #a8b3c5; }
  .item { border-left-color: #2563eb; }
  .empty { color: #a8b3c5; }
}
`;

export const WIDGET_HTML = `<style>${STYLES}</style><div id="root"></div><script type="module">${COMPONENT}</script>`;
