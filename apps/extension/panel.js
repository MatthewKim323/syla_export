/**
 * The Syla bar, floating over ChatGPT.
 *
 * A fixed-position element in a closed shadow root, appended to <body>. It
 * deliberately does not join ChatGPT's layout: anchoring into their markup
 * would look seamless and would break the next time they ship a redesign,
 * which is a failure a student notices before we do. Floating costs a little
 * visual integration and buys not being on that treadmill.
 *
 * The shadow root is what keeps this honest in both directions. Their CSS
 * cannot reach in and restyle Syla, and nothing here can leak out and disturb
 * the app it is sitting on.
 *
 * No device token lives in this file. The content script runs alongside a page
 * we do not control, so every call goes through the service worker, which is
 * the only place the credential is read.
 */

(() => {
  if (window.__sylaPanelMounted) return;
  window.__sylaPanelMounted = true;

  const ask = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (reply) => {
          // A reload of the extension orphans this script; the page keeps
          // running with a dead port. Resolving null lets the panel hide
          // itself rather than throwing on every poll.
          if (chrome.runtime.lastError) return resolve(null);
          resolve(reply ?? null);
        });
      } catch {
        resolve(null);
      }
    });

  const host = document.createElement("div");
  host.id = "syla-panel-host";
  const root = host.attachShadow({ mode: "closed" });

  root.innerHTML = `
    <style>
      :host { all: initial; }
      .bar {
        position: fixed;
        top: 12px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483000;
        display: flex;
        align-items: center;
        gap: 10px;
        max-width: min(720px, calc(100vw - 32px));
        padding: 7px 10px 7px 12px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.86);
        -webkit-backdrop-filter: blur(14px) saturate(1.4);
        backdrop-filter: blur(14px) saturate(1.4);
        border: 1px solid rgba(13, 30, 62, 0.1);
        box-shadow: 0 1px 2px rgba(13,30,62,.04), 0 18px 44px -26px rgba(13,30,62,.4);
        font: 500 13px/1.2 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
        color: #0d1421;
        opacity: 0;
        transition: opacity 160ms ease, transform 160ms ease;
        pointer-events: none;
      }
      .bar.show { opacity: 1; pointer-events: auto; }
      @media (prefers-color-scheme: dark) {
        .bar {
          background: rgba(28, 30, 34, 0.86);
          border-color: rgba(255, 255, 255, 0.12);
          color: #f2f4f8;
        }
        .sub { color: #9aa4b5; }
        .menu { background: #202226; border-color: rgba(255,255,255,.12); color: #f2f4f8; }
        .opt:hover { background: rgba(255,255,255,.06); }
        .divider { background: rgba(255,255,255,.12); }
      }
      .mark {
        width: 20px; height: 20px; border-radius: 6px; flex: 0 0 auto;
        background: #2563eb; color: #fff;
        display: grid; place-items: center; font-size: 12px; font-weight: 700;
      }
      .name { font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; }
      .dot { width: 6px; height: 6px; border-radius: 50%; background: #16a34a; flex: 0 0 auto; }
      .dot.stale { background: #d97706; }
      .sub {
        color: #5f6c82; font-weight: 400; white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis; min-width: 0;
      }
      .divider { width: 1px; height: 18px; background: rgba(13,30,62,.1); flex: 0 0 auto; }
      button {
        font: inherit; color: inherit; border: 0; background: none;
        cursor: pointer; padding: 0; display: flex; align-items: center; gap: 5px;
      }
      .course {
        padding: 4px 9px; border-radius: 999px;
        background: rgba(37, 99, 235, 0.1); color: #1d4ed8;
        white-space: nowrap; font-weight: 500;
      }
      @media (prefers-color-scheme: dark) { .course { background: rgba(96,150,255,.16); color: #9dc0ff; } }
      .close { color: #8593ab; font-size: 15px; line-height: 1; padding: 0 2px; }
      .menu {
        position: fixed; z-index: 2147483001; min-width: 208px;
        background: #fff; border: 1px solid rgba(13,30,62,.1); border-radius: 14px;
        box-shadow: 0 20px 50px -24px rgba(13,30,62,.5); padding: 6px; display: none;
        font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif; color: #0d1421;
      }
      .menu.show { display: block; }
      .label { font-size: 10.5px; letter-spacing: .07em; text-transform: uppercase;
               color: #8593ab; padding: 7px 10px 5px; }
      .opt { width: 100%; text-align: left; padding: 8px 10px; border-radius: 9px;
             justify-content: space-between; }
      .opt:hover { background: rgba(13,30,62,.05); }
      .tick { color: #16a34a; }
    </style>

    <div class="bar" part="bar">
      <span class="mark">S</span>
      <span class="name">Syla</span>
      <span class="dot" id="dot"></span>
      <span class="sub" id="sub">Loading…</span>
      <span class="divider"></span>
      <button class="course" id="course">All classes ▾</button>
      <button class="close" id="close" title="Hide until next visit">×</button>
    </div>
    <div class="menu" id="menu"></div>
  `;

  document.documentElement.appendChild(host);

  const bar = root.querySelector(".bar");
  const el = {
    dot: root.getElementById("dot"),
    sub: root.getElementById("sub"),
    course: root.getElementById("course"),
    close: root.getElementById("close"),
    menu: root.getElementById("menu"),
  };

  let state = null;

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
    if (days < 7) return new Date(iso).toLocaleDateString(undefined, { weekday: "long" });
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  function render() {
    if (!state?.signedIn) {
      bar.classList.remove("show");
      return;
    }
    bar.classList.add("show");

    const active = state.courses.find((c) => c.id === state.activeCourseId);
    el.course.textContent = `${active ? active.code : "All classes"} ▾`;

    // Two facts, in the order they change a decision: what is due, then whether
    // Syla's picture of the course is current enough to trust.
    const parts = [];
    if (state.nextDeadline) {
      parts.push(`${state.nextDeadline.title} due ${dueIn(state.nextDeadline.dueAt)}`);
    }
    const synced = relative(state.lastSyncedAt);
    if (synced) parts.push(`synced ${synced}`);
    el.sub.textContent = parts.join("  ·  ") || "No deadlines ahead";

    // Amber once the material is old enough that an answer might be out of
    // date, which matters more than showing a reassuring green.
    const staleHours = state.lastSyncedAt
      ? (Date.now() - new Date(state.lastSyncedAt).getTime()) / 3600000
      : Infinity;
    el.dot.className = staleHours > 24 ? "dot stale" : "dot";
    el.dot.title = staleHours > 24 ? "Course material may be out of date" : "Syla is active";
  }

  function closeMenu() {
    el.menu.classList.remove("show");
  }

  el.course.addEventListener("click", (e) => {
    e.stopPropagation();
    if (el.menu.classList.contains("show")) return closeMenu();
    if (!state?.courses?.length) return;

    el.menu.innerHTML = `<div class="label">Ask about</div>`;
    const options = [{ id: null, code: "All classes" }, ...state.courses];
    for (const c of options) {
      const b = document.createElement("button");
      b.className = "opt";
      b.innerHTML = `<span>${c.code}</span>${
        (c.id ?? null) === (state.activeCourseId ?? null) ? '<span class="tick">✓</span>' : ""
      }`;
      b.addEventListener("click", async () => {
        closeMenu();
        // Optimistic: the bar updates immediately and the server call follows.
        // A dropdown that waits on a round trip feels broken.
        state.activeCourseId = c.id ?? null;
        render();
        await ask({ type: "syla:setActiveCourse", courseId: c.id ?? null });
      });
      el.menu.appendChild(b);
    }

    const rect = el.course.getBoundingClientRect();
    el.menu.style.top = `${rect.bottom + 8}px`;
    el.menu.style.left = `${Math.max(12, rect.right - 208)}px`;
    el.menu.classList.add("show");
  });

  document.addEventListener("click", closeMenu);
  window.addEventListener("blur", closeMenu);

  el.close.addEventListener("click", () => {
    bar.classList.remove("show");
    closeMenu();
  });

  async function refresh() {
    const next = await ask({ type: "syla:panelState" });
    if (!next) {
      // Extension reloaded or signed out. Disappear rather than showing stale
      // deadlines, which is worse than showing nothing.
      state = null;
      bar.classList.remove("show");
      return;
    }
    state = next;
    render();
  }

  refresh();
  // Slow on purpose. The panel is glanceable, not live, and polling a page the
  // student is reading should not cost them anything noticeable.
  setInterval(refresh, 120000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
})();
