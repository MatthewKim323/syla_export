/**
 * The Syla pill, floating on ChatGPT.
 *
 * Collapsed to a small mark by default, expanding into a card. A permanent bar
 * competes with the application it sits on: ChatGPT owns the top of the window,
 * anything parked there is in the way, and it is the first thing to break when
 * they move their header. A pill in a corner is the conventional place for a
 * helper and is never contested.
 *
 * Styled to their palette rather than Syla's. On someone else's page a brand
 * colour reads as an advert; matching the host reads as infrastructure. The one
 * exception is the mark, which is ours and is the only thing here that should
 * look like us.
 *
 * It sits bottom-left. Bottom-right put it directly over ChatGPT's send and
 * microphone buttons, and a helper that blocks the host application's primary
 * action is worse than no helper. A fixed corner rather than docking to their
 * composer, because anything that reads their DOM breaks the week they change
 * it.
 *
 * The card is a picker, not a readout. Choosing which class an answer comes
 * from is the only reason this exists; sync freshness and the next deadline are
 * dashboard facts and were taking up two thirds of a floating card to say
 * things nobody opened it to learn.
 *
 * Motion is hand-written rather than a library, because the extension ships raw
 * files with no build step and a reviewer can read every line. Everything
 * animates transform and opacity only, so it never lays out mid-frame, and the
 * whole vocabulary is one spring curve at three durations.
 *
 * No device token is ever read here. This shares a page with an application we
 * do not control; every call goes through the service worker.
 */

(() => {
  if (window.__sylaPanelMounted) return;
  window.__sylaPanelMounted = true;

  const ask = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (reply) => {
          // Reloading the extension orphans this script while the page keeps
          // running. Resolving null lets the pill hide rather than throw on
          // every poll.
          if (chrome.runtime.lastError) return resolve(null);
          resolve(reply ?? null);
        });
      } catch {
        resolve(null);
      }
    });

  // Packaged assets have to be addressed through the extension origin. Wrapped
  // because a reloaded extension orphans this script, and an exception here
  // would take the whole panel down rather than one image.
  const asset = (name) => {
    try {
      return chrome.runtime.getURL(`icons/${name}`);
    } catch {
      return "";
    }
  };
  const MARK_LIGHT = asset("icon32.png");
  const MARK_DARK = asset("icon32-dark.png");

  const host = document.createElement("div");
  host.id = "syla-host";
  const root = host.attachShadow({ mode: "closed" });

  root.innerHTML = (`
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }

      .wrap {
        /* ChatGPT's own palette, both themes. Matching the host is what makes
           this read as part of the page rather than pasted onto it. */
        --bg: #ffffff;
        --bg-hover: rgba(0, 0, 0, 0.04);
        --line: rgba(0, 0, 0, 0.1);
        --text: #0d0d0d;
        --muted: #5d5d5d;
        --faint: #8f8f8f;
        --shadow: 0 2px 6px rgba(0,0,0,.04), 0 16px 40px -14px rgba(0,0,0,.18);
        --accent: #061a3b;

        /* One curve, three speeds. A single easing across every transition is
           what makes separate elements feel like one object moving. */
        --spring: cubic-bezier(0.22, 1, 0.36, 1);
        --fast: 140ms;
        --base: 220ms;

        position: fixed;
        z-index: 2147483000;
        font: 400 13px/1.45 ui-sans-serif, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif;
        color: var(--text);
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .wrap.dark {
        --bg: #303030;
        --bg-hover: rgba(255, 255, 255, 0.07);
        --line: rgba(255, 255, 255, 0.12);
        --text: #ececec;
        --muted: #b4b4b4;
        --faint: #8f8f8f;
        --shadow: 0 2px 6px rgba(0,0,0,.3), 0 16px 40px -14px rgba(0,0,0,.6);
        /* Navy disappears against a dark ground, so dark mode keeps the lifted
           tone the brand rules reserve for exactly this widget. */
        --accent: #86a9e8;
      }

      /* Corner decides both where it sits and which way the card opens. */
      .wrap.bottom-right { right: 20px; bottom: 20px; align-items: flex-end; }
      .wrap.bottom-left  { left: 20px;  bottom: 20px; align-items: flex-start; }
      .wrap.top-right    { right: 20px; top: 68px;    align-items: flex-end; flex-direction: column-reverse; }

      .wrap.hidden { display: none; }

      button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; padding: 0; }

      /* --- collapsed ------------------------------------------------------ */
      .pill {
        display: flex; align-items: center; gap: 8px;
        height: 36px; padding: 0 12px 0 8px;
        background: var(--bg); border: 1px solid var(--line);
        border-radius: 999px; box-shadow: var(--shadow);
        transition: transform var(--fast) var(--spring), background var(--fast) ease;
        will-change: transform;
      }
      .pill:hover { background: var(--bg-hover); transform: translateY(-1px); }
      .pill:active { transform: translateY(0) scale(0.985); }
      /* The real mark, at its own scale, with no tile behind it. A logo set in
         a filled square reads as an app icon pasted onto the page rather than
         as the product's own mark. Two cuts because the drawn cube is near
         black and disappears on ChatGPT's dark theme. */
      .mark { width: 18px; height: 18px; flex: 0 0 auto; display: block; }
      .mark-light { display: block; }
      .mark-dark { display: none; }
      .wrap.dark .mark-light { display: none; }
      .wrap.dark .mark-dark { display: block; }
      .pill-label { font-weight: 500; white-space: nowrap; max-width: 190px;
                    overflow: hidden; text-overflow: ellipsis; }
      .dot { width: 6px; height: 6px; border-radius: 50%; background: #10a37f; flex: 0 0 auto; }
      .dot.stale { background: #d97706; }

      /* --- expanded ------------------------------------------------------- */
      .card {
        width: 296px; padding: 12px;
        background: var(--bg); border: 1px solid var(--line);
        border-radius: 16px; box-shadow: var(--shadow);
        transform-origin: bottom right;
        opacity: 0; transform: translateY(8px) scale(0.97);
        transition: opacity var(--base) var(--spring), transform var(--base) var(--spring);
        pointer-events: none;
        will-change: transform, opacity;
      }
      .wrap.bottom-left .card { transform-origin: bottom left; }
      .wrap.top-right .card { transform-origin: top right; transform: translateY(-8px) scale(0.97); }
      .card.open { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }

      /* Rows rise in sequence rather than all at once, which is what stops an
         expand from reading as a popup appearing. */
      .card .stagger { opacity: 0; transform: translateY(6px);
                       transition: opacity var(--base) var(--spring), transform var(--base) var(--spring); }
      .card.open .stagger { opacity: 1; transform: none; }
      .card.open .stagger:nth-child(1) { transition-delay: 20ms; }
      .card.open .stagger:nth-child(2) { transition-delay: 45ms; }
      .card.open .stagger:nth-child(3) { transition-delay: 70ms; }
      .card.open .stagger:nth-child(4) { transition-delay: 95ms; }
      .card.open .stagger:nth-child(5) { transition-delay: 115ms; }

      .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
      .title { font-weight: 600; letter-spacing: -0.01em; flex: 1; }
      .icon-btn {
        width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center;
        color: var(--muted); font-size: 14px; line-height: 1;
        transition: background var(--fast) ease, color var(--fast) ease, transform var(--fast) var(--spring);
      }
      .icon-btn:hover { background: var(--bg-hover); color: var(--text); }
      .icon-btn:active { transform: scale(0.92); }
      .icon-btn svg { width: 15px; height: 15px; display: block; }

      .row {
        width: 100%; display: flex; align-items: center; justify-content: space-between;
        gap: 10px; padding: 9px 10px; border-radius: 10px; text-align: left;
        transition: background var(--fast) ease;
      }
      button.row:hover { background: var(--bg-hover); }
      .k { color: var(--muted); flex: 0 0 auto; }

      /* The class list is the card, not a row that hides it. Picking which
         class an answer comes from is the only reason this panel exists, and
         putting it one click behind a collapsed row made the card a settings
         table with the setting hidden. */
      .picker-head { padding: 2px 10px 6px; }
      .picker { max-height: 208px; overflow-y: auto; }
      .v { font-weight: 500; text-align: right; min-width: 0;
           overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .v.set { color: var(--accent); }
      .chev { color: var(--faint); font-size: 10px; margin-left: 3px; }

      /* Menus grow from nothing rather than appearing, so opening one reads as
         the row unfolding instead of a second surface arriving. */
      .menu {
        display: grid; grid-template-rows: 0fr;
        transition: grid-template-rows var(--base) var(--spring);
      }
      .menu.open { grid-template-rows: 1fr; }
      .menu > div { overflow: hidden; min-height: 0; }
      .menu-inner { max-height: 190px; overflow-y: auto; padding: 2px 0; }

      .opt {
        width: 100%; display: flex; align-items: center; justify-content: space-between;
        gap: 8px; padding: 8px 10px; border-radius: 9px; text-align: left;
        transition: background var(--fast) ease;
      }
      .opt:hover { background: var(--bg-hover); }
      .opt.on { background: var(--bg-hover); }
      .opt.on .opt-title { font-weight: 600; }
      .opt .sub { color: var(--faint); font-size: 11.5px; }
      .opt-main { min-width: 0; }
      .opt-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tick { color: var(--accent); flex: 0 0 auto; }

      .sep { height: 1px; background: var(--line); margin: 8px 0 6px; }

      /* Amber, matching the toolbar badge, so the thing that pulled them here
         and the thing they find are visibly the same thing. */
      .new-dot {
        display: inline-block; width: 6px; height: 6px; border-radius: 999px;
        background: #b45309; margin-left: 5px; vertical-align: 1px;
      }
      .change { display: block; padding: 7px 10px; border-radius: 9px; text-align: left;
                transition: background var(--fast) ease; }
      .change:hover { background: var(--bg-hover); }
      .change .ch-head { display: block; overflow: hidden; text-overflow: ellipsis;
                         white-space: nowrap; }
      .change .ch-sub { display: block; color: var(--faint); font-size: 11.5px;
                        margin-top: 1px; overflow: hidden; text-overflow: ellipsis;
                        white-space: nowrap; }

      /* Sync is context, not a fact worth its own row. */
      .foot { display: flex; align-items: center; justify-content: space-between;
              gap: 8px; padding: 0 2px; color: var(--faint); font-size: 11.5px; }

      /* --- settings ------------------------------------------------------- */
      .seg { display: flex; gap: 5px; padding: 6px 10px 2px; }
      .seg button {
        flex: 1; padding: 6px 4px; border-radius: 8px; font-size: 11.5px;
        border: 1px solid var(--line); color: var(--muted);
        transition: background var(--fast) ease, color var(--fast) ease;
      }
      .seg button:hover { background: var(--bg-hover); }
      .seg button.on { background: var(--accent); border-color: var(--accent); color: #fff; }
      .danger { color: #ef4444; }

      /* A switch rather than a link that says "turn off". The old control gave
         no sense of state and no sense that it was reversible: it read as a
         one-way exit, and it behaved like one. */
      .switch {
        width: 34px; height: 20px; border-radius: 999px; flex: 0 0 auto;
        background: var(--line); position: relative; padding: 0;
        transition: background var(--base) var(--spring);
      }
      .switch.on { background: var(--accent); }
      .switch .knob {
        position: absolute; top: 2px; left: 2px; width: 16px; height: 16px;
        border-radius: 999px; background: #fff;
        box-shadow: 0 1px 2px rgba(0,0,0,.28);
        transition: transform var(--base) var(--spring);
      }
      .switch.on .knob { transform: translateX(14px); }
      /* Off is a state worth seeing for the moment before the panel goes. */
      .switch:not(.on) { background: #ef4444; }

      .farewell {
        display: flex; align-items: flex-start; gap: 8px;
        padding: 8px 10px; border-radius: 10px; background: var(--bg-hover);
      }
      .fw-text { color: var(--muted); font-size: 11.5px; line-height: 1.45; }
      .fw-text b { color: var(--text); font-weight: 600; }
      .fw-undo {
        flex: 0 0 auto; padding: 4px 9px; border-radius: 8px; font-size: 11.5px;
        font-weight: 600; color: #fff; background: var(--accent);
        transition: opacity var(--fast) ease;
      }
      .fw-undo:hover { opacity: .85; }

      @media (prefers-reduced-motion: reduce) {
        .card, .card .stagger, .menu, .pill, .icon-btn { transition: none; }
        .pill:hover { transform: none; }
      }
    </style>

    <div class="wrap hidden bottom-left" id="wrap">
      <div class="card" id="card">
        <div class="head stagger">
          <img class="mark mark-light" alt="" src="__L__"><img class="mark mark-dark" alt="" src="__D__">
          <span class="title">Syla</span>
          <button class="icon-btn" id="settings-btn" title="Settings" aria-label="Settings">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"
                 stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"></circle>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.36.4.66.73.85"></path>
            </svg>
          </button>
          <button class="icon-btn" id="collapse" title="Collapse" aria-label="Collapse">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round"><path d="M5 12h14"></path></svg>
          </button>
        </div>

        <!-- main -->
        <div id="main">
          <div class="stagger">
            <div class="picker-head k">Answer from</div>
            <div class="picker" id="course-list"></div>
          </div>

          <div class="stagger">
            <button class="row" id="work-row">
              <span class="k">Working on</span>
              <span class="v" id="work-value">Nothing<span class="chev">&#9662;</span></span>
            </button>
            <div class="menu" id="work-menu"><div><div class="menu-inner" id="work-list"></div></div></div>
          </div>

          <div class="stagger" id="changes-block" hidden>
            <button class="row" id="changes-row">
              <span class="k">Changed<span class="new-dot" id="changes-dot"></span></span>
              <span class="v" id="changes-value"><span class="chev">&#9662;</span></span>
            </button>
            <div class="menu" id="changes-menu"><div><div class="menu-inner" id="changes-list"></div></div></div>
          </div>

          <div class="sep stagger"></div>
          <div class="foot stagger">
            <span id="scope-note">Answers use every class</span>
            <span id="sync-value"></span>
          </div>
        </div>

        <!-- settings -->
        <div id="settings" hidden>
          <div class="k" style="padding: 2px 10px 0">Corner</div>
          <div class="seg" id="positions">
            <button data-v="bottom-right">Bottom R</button>
            <button data-v="bottom-left">Bottom L</button>
            <button data-v="top-right">Top R</button>
          </div>

          <div class="k" style="padding: 10px 10px 0">Pill shows</div>
          <div class="seg" id="collapsed-modes">
            <button data-v="course">Class</button>
            <button data-v="deadline">Due</button>
            <button data-v="mark">Just Syla</button>
          </div>

          <div class="sep"></div>
          <div class="row" id="show-row">
            <span class="k">Show Syla here</span>
            <button class="switch on" id="show-switch" role="switch" aria-checked="true"
                    aria-label="Show Syla on this page"><span class="knob"></span></button>
          </div>
          <div class="farewell" id="farewell" hidden>
            <div class="fw-text">
              Hidden. Bring it back from the <b>Syla icon</b> in your Chrome toolbar,
              then tick <b>Show Syla in ChatGPT</b>.
            </div>
            <button class="fw-undo" id="undo">Undo</button>
          </div>
        </div>
      </div>

      <button class="pill" id="pill">
        <img class="mark mark-light" alt="" src="__L__"><img class="mark mark-dark" alt="" src="__D__">
        <span class="pill-label" id="pill-label">Syla</span>
        <span class="dot" id="dot"></span>
      </button>
    </div>
  `)
    .split("__L__").join(MARK_LIGHT)
    .split("__D__").join(MARK_DARK);

  document.documentElement.appendChild(host);

  const $ = (id) => root.getElementById(id);
  const el = {
    wrap: $("wrap"), card: $("card"), pill: $("pill"), pillLabel: $("pill-label"), dot: $("dot"),
    collapse: $("collapse"), settingsBtn: $("settings-btn"),
    main: $("main"), settings: $("settings"),
    courseList: $("course-list"),
    workRow: $("work-row"), workValue: $("work-value"),
    workMenu: $("work-menu"), workList: $("work-list"),
    scopeNote: $("scope-note"), syncValue: $("sync-value"),
    changesBlock: $("changes-block"), changesRow: $("changes-row"),
    changesValue: $("changes-value"), changesDot: $("changes-dot"),
    changesMenu: $("changes-menu"), changesList: $("changes-list"),
    positions: $("positions"), collapsedModes: $("collapsed-modes"),
    showRow: $("show-row"), showSwitch: $("show-switch"),
    farewell: $("farewell"), undo: $("undo"),
  };

  let state = null;
  let open = false;
  let showingSettings = false;
  /**
   * Whether this student has opened the change list since it last refreshed.
   *
   * Tracked in the page as well as on the server so the dot clears the instant
   * they look, instead of on the next poll. The server remains the authority:
   * this only ever hides a dot early, never shows one that should be gone.
   */
  let acknowledged = false;

  /**
   * Follow ChatGPT's theme, not the operating system's.
   *
   * They ship their own toggle, so a student on dark ChatGPT with a light OS
   * would otherwise get a white card glowing in the corner.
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

  /**
   * The course code a student would actually say out loud.
   *
   * Canvas's `course_code` is whatever the registrar put in it, and at a real
   * school that is "PSTAT 126 (section 200) - B - M26". Rendered whole it made
   * the collapsed pill roughly five hundred pixels wide and pushed "Turn off"
   * onto its own line inside the card.
   *
   * A department code followed by a course number is the part that identifies
   * the class; everything after it is section, instructor, and term, which the
   * student already knows because they are the one enrolled. When nothing
   * matches, the text is cut at the first separator rather than mangled, so an
   * unusual code degrades to something shorter instead of something wrong.
   */
  const shortCode = (raw) => {
    if (!raw) return "";
    const code = String(raw).trim();
    const m = code.match(/^([A-Za-z]{2,8})\s*[- ]?\s*(\d{1,3}[A-Za-z]{0,2})\b/);
    if (m) return `${m[1].toUpperCase()} ${m[2].toUpperCase()}`;
    const cut = code.split(/\s+[-–—]\s+|\s*[(:]/)[0].trim();
    return cut.length > 2 && cut.length < code.length ? cut : code;
  };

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
    if (!iso) return "";
    const days = Math.round((new Date(iso).getTime() - Date.now()) / 86400000);
    if (days === 0) return "today";
    if (days === 1) return "tomorrow";
    if (days === -1) return "yesterday";
    if (days > 0 && days < 7) return new Date(iso).toLocaleDateString(undefined, { weekday: "short" });
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const prefs = () => state?.prefs ?? {};

  function render() {
    if (!state?.signedIn || state.enabled === false) {
      el.wrap.classList.add("hidden");
      return;
    }
    el.wrap.classList.remove("hidden");

    // Only set when the student has chosen one, so the stylesheet's own default
    // wins and dark mode keeps its lifted tone instead of being overridden with
    // a navy nobody can see.
    // The accent is Syla's, not a preference. A stored value from the version
    // that offered swatches is deliberately ignored rather than migrated, so
    // nobody is left on the pre-navy blue by accident.
    el.wrap.style.removeProperty("--accent");
    const position = prefs().position || "bottom-right";
    el.wrap.classList.remove("bottom-right", "bottom-left", "top-right");
    el.wrap.classList.add(position);

    const course = state.courses.find((c) => c.id === state.activeCourseId);
    const work = state.assignments.find((a) => a.id === state.activeAssignmentId);

    renderCourses();
    el.workValue.innerHTML = `${work ? work.title : "Nothing"}<span class="chev">&#9662;</span>`;
    el.workValue.classList.toggle("set", Boolean(work));

    // The collapsed pill says one thing, and the student picks which.
    const mode = prefs().collapsed || "course";
    if (mode === "mark") {
      el.pillLabel.textContent = "Syla";
    } else if (mode === "deadline") {
      el.pillLabel.textContent = state.nextDeadline
        ? `${state.nextDeadline.title} · ${dueIn(state.nextDeadline.dueAt)}`
        : "Nothing due";
    } else {
      el.pillLabel.textContent = course ? shortCode(course.code) : "Every class";
    }

    el.scopeNote.textContent = work
      ? `Answers centre on ${work.title}`
      : course
        ? `Answers use ${shortCode(course.code)}`
        : "Answers use every class";

    const synced = relative(state.lastSyncedAt);
    el.syncValue.textContent = synced ? `Synced ${synced}` : "";

    // Amber past a day rather than a permanently reassuring green: "this may be
    // out of date" is the more useful thing to signal.
    const staleHours = state.lastSyncedAt
      ? (Date.now() - new Date(state.lastSyncedAt).getTime()) / 3600000
      : Infinity;
    el.dot.className = staleHours > 24 ? "dot stale" : "dot";
    el.dot.title = staleHours > 24 ? "Course material may be out of date" : "Syla is active";

    // The whole row disappears when there is nothing, rather than sitting there
    // saying "no changes". A panel this small cannot afford a line that is
    // usually empty, and an absent row reads as calm where "0 updates" reads as
    // a thing to check.
    const changes = state.changes ?? [];
    el.changesBlock.hidden = changes.length === 0;
    if (changes.length) {
      const n = state.unseenChanges ?? changes.length;
      el.changesValue.innerHTML = `${n} ${n === 1 ? "update" : "updates"}<span class="chev">&#9662;</span>`;
      el.changesDot.style.display = acknowledged ? "none" : "";
    }

    renderSettings();
  }

  function renderSettings() {
    for (const [group, key, fallback] of [
      [el.positions, "position", "bottom-left"],
      [el.collapsedModes, "collapsed", "course"],
    ]) {
      const current = prefs()[key] || fallback;
      for (const b of group.querySelectorAll("button")) {
        b.classList.toggle("on", b.dataset.v === current);
      }
    }
  }

  async function savePrefs(patch) {
    // Optimistic: preferences are display-only, so waiting on a round trip to
    // recolour a swatch would make the whole panel feel slow.
    state.prefs = { ...prefs(), ...patch };
    render();
    await ask({ type: "syla:updatePanel", body: { prefs: patch } });
  }

  for (const [group, key] of [
    [el.positions, "position"],
    [el.collapsedModes, "collapsed"],
  ]) {
    group.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = e.target.closest("button");
      if (b?.dataset.v) savePrefs({ [key]: b.dataset.v });
    });
  }

  function setOpen(next) {
    open = next;
    el.card.classList.toggle("open", open);
    if (!open) {
      closeMenus();
      showSettings(false);
    }
  }

  function showSettings(next) {
    showingSettings = next;
    el.main.hidden = next;
    el.settings.hidden = !next;
    if (next) closeMenus();
  }

  function closeMenus() {
    el.workMenu.classList.remove("open");
    el.changesMenu.classList.remove("open");
  }

  el.pill.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(!open);
  });
  el.collapse.addEventListener("click", (e) => {
    e.stopPropagation();
    if (showingSettings) return showSettings(false);
    setOpen(false);
  });
  el.settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    showSettings(!showingSettings);
  });

  // --- what changed ---------------------------------------------------------
  el.changesRow.addEventListener("click", (e) => {
    e.stopPropagation();
    const wasOpen = el.changesMenu.classList.contains("open");
    closeMenus();
    if (wasOpen) return;

    el.changesList.innerHTML = "";
    for (const c of state?.changes ?? []) {
      // An anchor when Canvas has somewhere to send them, a plain div when it
      // does not. A link that goes nowhere is worse than text.
      const node = document.createElement(c.url ? "a" : "div");
      node.className = "change";
      if (c.url) {
        node.href = c.url;
        node.target = "_blank";
        node.rel = "noreferrer noopener";
      }
      const where = c.course ? `${escape(c.course)} · ` : "";
      node.innerHTML =
        `<span class="ch-head">${escape(c.headline)}</span>` +
        `<span class="ch-sub">${where}${escape(c.detail || relative(c.at) || "")}</span>`;
      el.changesList.appendChild(node);
    }

    el.changesMenu.classList.add("open");

    // Opening the list is the acknowledgement. Nothing to dismiss, and no
    // second action needed to make the badge stop: reading them was the point.
    if (!acknowledged) {
      acknowledged = true;
      el.changesDot.style.display = "none";
      void ask({ type: "syla:seenChanges" });
    }
  });

  // --- class ----------------------------------------------------------------
  /**
   * Drawn on every render rather than built inside a click handler.
   *
   * The list is the card, so it has to be correct the moment the card opens and
   * stay correct after a pick, which a handler that populates on click cannot
   * do without re-running itself.
   */
  function renderCourses() {
    el.courseList.innerHTML = "";
    for (const c of [...(state?.courses ?? []), { id: null, code: "Every class" }]) {
      const b = document.createElement("button");
      const selected = (c.id ?? null) === (state.activeCourseId ?? null);
      b.className = `opt${selected ? " on" : ""}`;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", selected ? "true" : "false");
      b.innerHTML = `<span class="opt-main opt-title">${escape(shortCode(c.code))}</span>${
        selected ? '<span class="tick">&#10003;</span>' : ""
      }`;
      b.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        state.activeCourseId = c.id ?? null;
        // Picking a class clears the assignment: a piece of work in the class
        // you just left is not a scope anybody asked for.
        state.activeAssignmentId = null;
        render();
        await ask({ type: "syla:updatePanel", body: { courseId: c.id ?? null } });
      });
      el.courseList.appendChild(b);
    }
  }

  // --- working on -----------------------------------------------------------
  el.workRow.addEventListener("click", (e) => {
    e.stopPropagation();
    const wasOpen = el.workMenu.classList.contains("open");
    closeMenus();
    if (wasOpen) return;

    el.workList.innerHTML = "";

    const none = document.createElement("button");
    none.className = "opt";
    none.innerHTML = `<span class="opt-main opt-title">Nothing in particular</span>${
      state.activeAssignmentId ? "" : '<span class="tick">&#10003;</span>'
    }`;
    none.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closeMenus();
      state.activeAssignmentId = null;
      render();
      await ask({ type: "syla:updatePanel", body: { assignmentId: null } });
    });
    el.workList.appendChild(none);

    for (const a of state?.assignments ?? []) {
      const b = document.createElement("button");
      b.className = "opt";
      const selected = a.id === state.activeAssignmentId;
      b.innerHTML =
        `<span class="opt-main"><span class="opt-title">${escape(a.title)}</span>` +
        `<span class="sub">${escape(a.course ?? "")} · ${dueIn(a.dueAt)}</span></span>` +
        (selected ? '<span class="tick">&#10003;</span>' : "");
      b.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closeMenus();
        state.activeAssignmentId = a.id;
        state.activeCourseId = a.courseId;
        render();
        await ask({ type: "syla:updatePanel", body: { assignmentId: a.id } });
        // Written into the composer, never sent. The student presses enter, so
        // a mis-click costs a keystroke rather than a message.
        prefillComposer(`Help me with ${a.title}${a.course ? ` for ${a.course}` : ""}.`);
        setOpen(false);
      });
      el.workList.appendChild(b);
    }
    el.workMenu.classList.add("open");
  });

  function escape(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );
  }

  /**
   * Put a starter message in ChatGPT's composer.
   *
   * The one place this touches their DOM, and the only genuinely fragile part
   * of the panel: their editor is a React-controlled contenteditable, so the
   * text has to be inserted through a real edit event or React overwrites it on
   * the next render. execCommand is deprecated and is still the only insertion
   * every browser reports to a framework correctly.
   *
   * Failing is fine. The assignment is already set server-side, so the worst
   * case is that the student types their own question, which they were going
   * to do anyway.
   */
  function prefillComposer(text) {
    const box =
      document.querySelector("#prompt-textarea") ||
      document.querySelector('div[contenteditable="true"]') ||
      document.querySelector("textarea");
    if (!box) return;

    try {
      box.focus();
      if (box.tagName === "TEXTAREA") {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype,
          "value"
        )?.set;
        setter?.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      const range = document.createRange();
      range.selectNodeContents(box);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand("insertText", false, text);
    } catch {
      // Their editor changed. The context is set regardless.
    }
  }

  /**
   * Turning it off is a setting, not a dismissal.
   *
   * It persists across tabs and restarts, and deliberately does not revoke the
   * host permission: coming back should be one click in the popup rather than
   * another Chrome permission prompt.
   */
  /**
   * Turning the panel off, reversibly.
   *
   * The old control hid the panel the instant it was clicked and persisted the
   * choice, which meant the only way back was a checkbox in the toolbar popup
   * that nothing had ever mentioned. That is not a setting, it is a trapdoor.
   *
   * Three changes, and the ordering of them is the point. The switch shows
   * state and turns red before anything disappears, so the click is visibly a
   * toggle rather than an exit. The panel then says exactly where to find it
   * again, at the only moment the student is guaranteed to be looking. And it
   * stays on screen long enough to undo, because the most common reason to want
   * it back is having pressed it by accident.
   */
  const HOLD_MS = 4200;
  let leaving = null;

  el.showSwitch.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (leaving) return;

    el.showSwitch.classList.remove("on");
    el.showSwitch.setAttribute("aria-checked", "false");
    el.showRow.hidden = true;
    el.farewell.hidden = false;

    // Persisted immediately rather than after the delay. If the tab is closed
    // mid-countdown the student still gets what they asked for, and undo is a
    // second write rather than a cancelled first one.
    await ask({ type: "syla:setPanelEnabled", enabled: false });

    leaving = setTimeout(() => {
      leaving = null;
      setOpen(false);
      el.wrap.classList.add("hidden");
    }, HOLD_MS);
  });

  el.undo.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (leaving) {
      clearTimeout(leaving);
      leaving = null;
    }
    el.showSwitch.classList.add("on");
    el.showSwitch.setAttribute("aria-checked", "true");
    el.showRow.hidden = false;
    el.farewell.hidden = true;
    await ask({ type: "syla:setPanelEnabled", enabled: true });
  });

  document.addEventListener("click", () => {
    if (open) setOpen(false);
  });
  el.card.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) setOpen(false);
  });

  async function refresh() {
    const next = await ask({ type: "syla:panelState" });
    if (!next) {
      // Extension reloaded, or signed out. Disappear rather than show stale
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
