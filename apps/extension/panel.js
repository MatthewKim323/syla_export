/**
 * The Syla pill, bottom right of ChatGPT.
 *
 * Collapsed to a small mark by default and expanded on click. A permanent bar
 * competes with the application it sits on: ChatGPT's own header owns the top
 * of the window, and anything parked there is both in the way and first to
 * break when they move something. A pill in the corner is the conventional
 * place for a helper, is never contested, and stays quiet while the student is
 * using ChatGPT for anything other than coursework.
 *
 * Styled to their palette rather than Syla's. On someone else's page, brand
 * colour reads as an advert; matching the host reads as infrastructure. The one
 * piece of Syla blue is the mark itself, which is enough to say who is doing
 * the work.
 *
 * Everything lives in a closed shadow root: their CSS cannot reach in, and
 * nothing here leaks out onto their layout.
 *
 * No device token is ever read here. This shares a page with an application we
 * do not control, so every call goes through the service worker.
 */

(() => {
  if (window.__sylaPanelMounted) return;
  window.__sylaPanelMounted = true;

  const ask = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (reply) => {
          // Reloading the extension orphans this script and the page keeps
          // running against a dead port. Resolving null lets the pill hide
          // rather than throw on every poll.
          if (chrome.runtime.lastError) return resolve(null);
          resolve(reply ?? null);
        });
      } catch {
        resolve(null);
      }
    });

  const host = document.createElement("div");
  host.id = "syla-host";
  const root = host.attachShadow({ mode: "closed" });

  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }

      /* ChatGPT's own palette, both themes. Matching the host is what makes
         this read as part of the page rather than pasted onto it. */
      .wrap {
        --bg: #ffffff;
        --bg-hover: #f5f5f5;
        --line: rgba(0, 0, 0, 0.1);
        --text: #0d0d0d;
        --muted: #5d5d5d;
        --shadow: 0 2px 6px rgba(0,0,0,.04), 0 12px 32px -12px rgba(0,0,0,.16);
        --accent: #2563eb;

        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483000;
        font: 400 13px/1.45 ui-sans-serif, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
        color: var(--text);
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 8px;
      }
      .wrap.dark {
        --bg: #303030;
        --bg-hover: #3a3a3a;
        --line: rgba(255, 255, 255, 0.12);
        --text: #ececec;
        --muted: #b4b4b4;
        --shadow: 0 2px 6px rgba(0,0,0,.3), 0 12px 32px -12px rgba(0,0,0,.6);
      }
      .wrap.hidden { display: none; }

      button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; padding: 0; }

      /* --- collapsed ------------------------------------------------------ */
      .pill {
        display: flex; align-items: center; gap: 8px;
        height: 36px; padding: 0 12px 0 8px;
        background: var(--bg); border: 1px solid var(--line);
        border-radius: 999px; box-shadow: var(--shadow);
        transition: background 120ms ease, transform 120ms ease;
      }
      .pill:hover { background: var(--bg-hover); transform: translateY(-1px); }
      .mark {
        width: 22px; height: 22px; border-radius: 7px; flex: 0 0 auto;
        background: var(--accent); color: #fff;
        display: grid; place-items: center;
        font-size: 12px; font-weight: 700; letter-spacing: -0.02em;
      }
      .pill-label { font-weight: 500; white-space: nowrap; }
      .dot { width: 6px; height: 6px; border-radius: 50%; background: #10a37f; flex: 0 0 auto; }
      .dot.stale { background: #d97706; }

      /* --- expanded ------------------------------------------------------- */
      .card {
        width: 288px; padding: 12px;
        background: var(--bg); border: 1px solid var(--line);
        border-radius: 16px; box-shadow: var(--shadow);
        display: none;
      }
      .card.open { display: block; }
      .head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
      .title { font-weight: 600; letter-spacing: -0.01em; flex: 1; }
      .icon-btn {
        width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center;
        color: var(--muted); font-size: 15px; line-height: 1;
      }
      .icon-btn:hover { background: var(--bg-hover); color: var(--text); }

      .row {
        width: 100%; display: flex; align-items: center; justify-content: space-between;
        gap: 8px; padding: 8px 10px; border-radius: 10px; text-align: left;
      }
      .row:hover { background: var(--bg-hover); }
      .row .k { color: var(--muted); }
      .row .v { font-weight: 500; text-align: right; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .chev { color: var(--muted); font-size: 11px; }

      .sep { height: 1px; background: var(--line); margin: 8px 0; }

      .courses { max-height: 188px; overflow-y: auto; margin: 2px 0; }
      .opt { width: 100%; display: flex; align-items: center; justify-content: space-between;
             gap: 8px; padding: 8px 10px; border-radius: 10px; text-align: left; }
      .opt:hover { background: var(--bg-hover); }
      .tick { color: #10a37f; }

      .foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 2px; }
      .quiet { color: var(--muted); font-size: 12px; }
      .link { color: var(--muted); font-size: 12px; text-decoration: underline; text-underline-offset: 2px; }
      .link:hover { color: var(--text); }

      @media (prefers-reduced-motion: reduce) {
        .pill { transition: none; }
        .pill:hover { transform: none; }
      }
    </style>

    <div class="wrap hidden" id="wrap">
      <div class="card" id="card">
        <div class="head">
          <span class="mark">S</span>
          <span class="title">Syla</span>
          <button class="icon-btn" id="collapse" title="Collapse">&minus;</button>
        </div>

        <button class="row" id="course-row">
          <span class="k">Class</span>
          <span class="v" id="course-value">All classes <span class="chev">&#9662;</span></span>
        </button>
        <div class="courses" id="courses" hidden></div>

        <div class="row" id="next-row">
          <span class="k">Next due</span>
          <span class="v" id="next-value">&mdash;</span>
        </div>

        <div class="row">
          <span class="k">Synced</span>
          <span class="v" id="sync-value">&mdash;</span>
        </div>

        <div class="sep"></div>
        <div class="foot">
          <span class="quiet" id="scope-note">Answers use your selected class</span>
          <button class="link" id="turn-off">Turn off</button>
        </div>
      </div>

      <button class="pill" id="pill">
        <span class="mark">S</span>
        <span class="pill-label" id="pill-label">Syla</span>
        <span class="dot" id="dot"></span>
      </button>
    </div>
  `;

  document.documentElement.appendChild(host);

  const el = {
    wrap: root.getElementById("wrap"),
    card: root.getElementById("card"),
    pill: root.getElementById("pill"),
    pillLabel: root.getElementById("pill-label"),
    dot: root.getElementById("dot"),
    collapse: root.getElementById("collapse"),
    courseRow: root.getElementById("course-row"),
    courseValue: root.getElementById("course-value"),
    courses: root.getElementById("courses"),
    nextValue: root.getElementById("next-value"),
    syncValue: root.getElementById("sync-value"),
    scopeNote: root.getElementById("scope-note"),
    turnOff: root.getElementById("turn-off"),
  };

  let state = null;
  let open = false;

  /**
   * Follow ChatGPT's theme, not the operating system's.
   *
   * They ship their own light and dark toggle, so a student on dark ChatGPT
   * with a light OS would otherwise get a white card glowing in the corner.
   * Their root carries the class; the OS preference is only the fallback.
   */
  function syncTheme() {
    const html = document.documentElement;
    const dark =
      html.classList.contains("dark") ||
      html.dataset.theme === "dark" ||
      (!html.classList.contains("light") &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    el.wrap.classList.toggle("dark", dark);
  }
  syncTheme();
  new MutationObserver(syncTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "style"],
  });

  const relative = (iso) => {
    if (!iso) return null;
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 2) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
  };

  const dueIn = (iso) => {
    const days = Math.round((new Date(iso).getTime() - Date.now()) / 86400000);
    if (days <= 0) return "today";
    if (days === 1) return "tomorrow";
    if (days < 7) return new Date(iso).toLocaleDateString(undefined, { weekday: "short" });
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  function render() {
    if (!state?.signedIn || state.enabled === false) {
      el.wrap.classList.add("hidden");
      return;
    }
    el.wrap.classList.remove("hidden");

    const active = state.courses.find((c) => c.id === state.activeCourseId);
    el.courseValue.innerHTML = `${active ? active.code : "All classes"} <span class="chev">&#9662;</span>`;
    // The collapsed pill carries the one fact worth knowing at a glance.
    el.pillLabel.textContent = active ? active.code : "Syla";

    el.nextValue.textContent = state.nextDeadline
      ? `${state.nextDeadline.title} · ${dueIn(state.nextDeadline.dueAt)}`
      : "Nothing due";
    el.syncValue.textContent = relative(state.lastSyncedAt) ?? "Never";

    el.scopeNote.textContent = active
      ? `Answers use ${active.code}`
      : "Answers use every class";

    // Amber past a day rather than a permanently reassuring green: "this may be
    // out of date" is the more useful thing to signal.
    const staleHours = state.lastSyncedAt
      ? (Date.now() - new Date(state.lastSyncedAt).getTime()) / 3600000
      : Infinity;
    el.dot.className = staleHours > 24 ? "dot stale" : "dot";
    el.dot.title = staleHours > 24 ? "Course material may be out of date" : "Syla is active";
  }

  function setOpen(next) {
    open = next;
    el.card.classList.toggle("open", open);
    if (!open) el.courses.hidden = true;
  }

  el.pill.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(!open);
  });
  el.collapse.addEventListener("click", () => setOpen(false));

  el.courseRow.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!el.courses.hidden) {
      el.courses.hidden = true;
      return;
    }
    el.courses.innerHTML = "";
    for (const c of [{ id: null, code: "All classes" }, ...(state?.courses ?? [])]) {
      const b = document.createElement("button");
      b.className = "opt";
      const selected = (c.id ?? null) === (state.activeCourseId ?? null);
      b.innerHTML = `<span>${c.code}</span>${selected ? '<span class="tick">&#10003;</span>' : ""}`;
      b.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        el.courses.hidden = true;
        // Optimistic. A dropdown that waits on a round trip feels broken.
        state.activeCourseId = c.id ?? null;
        render();
        await ask({ type: "syla:setActiveCourse", courseId: c.id ?? null });
      });
      el.courses.appendChild(b);
    }
    el.courses.hidden = false;
  });

  /**
   * Turning it off is a setting, not a dismissal.
   *
   * It persists across tabs and restarts, and deliberately does not revoke the
   * host permission: coming back should be one click in the popup rather than
   * another Chrome permission prompt.
   */
  el.turnOff.addEventListener("click", async () => {
    setOpen(false);
    el.wrap.classList.add("hidden");
    await ask({ type: "syla:setPanelEnabled", enabled: false });
  });

  document.addEventListener("click", () => {
    if (open) setOpen(false);
  });
  root.getElementById("card").addEventListener("click", (e) => e.stopPropagation());

  async function refresh() {
    const next = await ask({ type: "syla:panelState" });
    if (!next) {
      // Extension reloaded, or signed out. Disappear rather than showing stale
      // deadlines, which is worse than showing nothing.
      state = null;
      el.wrap.classList.add("hidden");
      return;
    }
    state = next;
    render();
  }

  refresh();
  // Slow on purpose. This is glanceable, not live, and polling while a student
  // reads should cost them nothing they can notice.
  setInterval(refresh, 120000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
})();
