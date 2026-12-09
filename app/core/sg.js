/* StateGov core: namespace, router, clock, formatting, provenance.
   Classic script (not a module) so the app also runs from file://.
   Surfaces register with SG.surface(name, {routes, render}). */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const D = (SG.data = window.__DATA__ || {});
  const P = (SG.prov = window.__PROV__ || {});
  const TZ = "America/Chicago";

  /* ---------- small DOM helpers ---------- */
  SG.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  SG.h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  SG.src = (...ids) => ids.flat().filter(Boolean).join(" ");
  /* an organization viewer reads everything and changes nothing the organization shares (core/workspace.js) */
  SG.canWrite = () => { const w = SG.workspace; try { return !w || !w.isOrg() || w.canWrite(); } catch (e) { return true; } };
  SG.canAdmin = () => { const w = SG.workspace; try { return !w || !w.isOrg() || w.canAdmin(); } catch (e) { return true; } };
  /* SG.account: the reader's own StateGov account, or null for the sample account (the demo). core/auth.js keeps it in
     sg1:auth_me after a sign-in and reloads the page, so it is known here, before any data is read or drawn.
     A signed-in reader's saved things (follows, saves, answers, setup) live under their own prefix, so they never mix
     with the sample account's on a shared device. The device's own settings (DEVICE) stay shared */
  const DEVICE = { theme: 1, auth_seen: 1, auth_me: 1, speaker_answers: 1 };
  SG.account = (() => {
    try { const a = JSON.parse(localStorage.getItem("sg1:auth_me") || "null"); return a && a.id && a.name ? a : null; } catch (e) { return null; }
  })();
  const skey = (k) => "sg1:" + (SG.account && !DEVICE[k] ? `u:${SG.account.id}:` : "") + k;
  SG.store = {
    get(k, d) { try { const v = localStorage.getItem(skey(k)); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(skey(k), JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  /* single-key shortcuts (/, j, k, w, r, x, f, m, [ ]) are on unless the reader turns them off in Settings (WCAG 2.1.4).
     SG.oneKey(e) is true for a printable key other than Space while they are off, so a handler can step aside. */
  SG.singleKeys = () => SG.store.get("single_keys", true) !== false;
  SG.oneKey = (e) => !!e && typeof e.key === "string" && e.key.length === 1 && e.key !== " " && !SG.singleKeys();

  /* SG.loadData(path, ok): load one data file (a classic script that sets a global) and resolve to ok() once it ran.
     It loads from the live data set when the pointer names the file (window.__SG_SRC__, index.html). A live file that
     will not load after a second try switches the whole page to the copy this deploy carries (SG.dropLive, live.js),
     so the page never shows one file from another build. */
  SG.loadData = (path, ok) => {
    const one = (src) => new Promise((res) => {
      const el = document.createElement("script");
      el.src = src;
      el.onload = () => res(!!ok());
      el.onerror = () => { el.remove(); res(null); };
      document.head.appendChild(el);
    });
    const live = window.__SG_SRC__ ? window.__SG_SRC__(path) : path;
    if (live === path) return one(path).then(Boolean);
    return one(live).then((r) => (r === null ? one(live) : r))
      .then((r) => (r !== null ? r : SG.dropLive ? SG.dropLive() : false));
  };

  /* ---------- event bus ---------- */
  const subs = {};
  SG.on = (ev, fn) => { (subs[ev] = subs[ev] || new Set()).add(fn); return () => subs[ev].delete(fn); };
  /* the listeners as they stood when the event fired: one that re-renders a page (dropping its listener and adding a new
     one) would otherwise be handed the same event again, forever. A listener dropped mid-event is skipped */
  SG.emit = (ev, payload) => { const s = subs[ev]; if (!s) return; [...s].forEach((fn) => { if (!s.has(fn)) return; try { fn(payload); } catch (e) { console.error(e); } }); };

  /* ---------- time ---------- */
  const fmt = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...opts });
  const fTime = fmt({ hour: "numeric", minute: "2-digit" });
  const fDay = fmt({ weekday: "short" });
  const fDate = fmt({ weekday: "short", month: "short", day: "numeric" });
  const fLong = fmt({ weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const fYmd = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
  const fParts = fmt({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const ymd = (t) => { const p = fYmd.formatToParts(new Date(t)); const g = (k) => p.find((x) => x.type === k).value; return `${g("year")}-${g("month")}-${g("day")}`; };
  SG.time = {
    ms: (iso) => (typeof iso === "number" ? iso : Date.parse(iso)),
    clock: (iso) => fTime.format(new Date(SG.time.ms(iso))),          // 9:17 AM
    day: (iso) => fDay.format(new Date(SG.time.ms(iso))),             // Tue
    date: (iso) => fDate.format(new Date(SG.time.ms(iso))),           // Tue, May 5 (the one date format, rule 49)
    dateTime: (iso) => `${SG.time.date(iso)}, ${SG.time.clock(iso)}`, // Thu, May 7, 5:30 PM (the one date-with-time format)
    long: (iso) => fLong.format(new Date(SG.time.ms(iso))),           // Fri, Nov 6, 2026
    ymd: (iso) => ymd(SG.time.ms(iso)),
    /* "8:04 AM" today, "Tue 9:21 AM" this week, "Thu, Apr 16" earlier (the one date format), relative to the clock */
    when(iso) {
      const t = SG.time.ms(iso), now = SG.clock.now();
      if (ymd(t) === ymd(now)) return SG.time.clock(t);
      if (Math.abs(now - t) < 6 * 864e5) return `${SG.time.day(t)} ${SG.time.clock(t)}`;
      return SG.time.date(t);
    },
    /* Chicago's UTC offset at an instant, in minutes (-300 CDT, -360 CST): the offset changes with daylight saving time */
    offMin(t) {
      const p = fParts.formatToParts(new Date(SG.time.ms(t))), g = (k) => +p.find((x) => x.type === k).value;
      const wall = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second"));
      return Math.round((wall - Math.floor(SG.time.ms(t) / 1000) * 1000) / 60000);
    },
    off(t) { const m = SG.time.offMin(t), a = Math.abs(m); return `${m < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`; },
    /* an instant as ISO with Chicago's own offset: "2026-11-06T14:16:07-06:00" */
    iso(t) { const x = SG.time.ms(t), m = SG.time.offMin(x); return new Date(x + m * 60000).toISOString().replace(/\.\d{3}Z$/, SG.time.off(x)); },
    /* a Chicago wall time on a date as ISO: at("2026-11-02", "00:00:00") -> "2026-11-02T00:00:00-06:00" */
    at(ymdStr, hms = "12:00:00") {
      const guess = Date.parse(`${ymdStr}T${hms}Z`);
      if (!Number.isFinite(guess)) return null;
      let t = guess - SG.time.offMin(guess) * 60000;
      t = guess - SG.time.offMin(t) * 60000;
      return `${ymdStr}T${hms}${SG.time.off(t)}`;
    },
    mmss: (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; },
  };

  /* past sessions (a reader, Nov 18: "during the 2027 session I don't care about bills from 2025"). A signed-in
     reader's Bills, search, watch lists and suggestions hold the live session's bills (data/sessions.json "live", the
     newest when more than one is) until they turn Past sessions on in Settings. A bill link still opens any session's
     bill, the bills stay on the lists they are on, and the sample account shows every session */
  SG.liveSession = () => {
    const x = window.__SESSIONS__;
    const l = x && Array.isArray(x.sessions) ? x.sessions.filter((s) => s && s.live && s.code).map((s) => s.code) : [];
    return l.sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)) || (a < b ? 1 : -1))[0] || "";
  };
  SG.pastSessions = () => SG.store.get("past_sessions", !SG.account) !== false;
  SG.hidingPast = () => !!SG.liveSession() && !SG.pastSessions();
  SG.hidesSession = (code) => SG.hidingPast() && !!code && code !== SG.liveSession();
  /* W106H: bills an operator hid on the platform (a test bill such as an engrossing check). The platform's lists already
     leave them out; the published data and this browser's own copies (lists, tracked bills) do not, so every list the
     app draws asks here. The refs come from the workspace and follows payloads (hidden_bills; SG.loadHiddenBills reads
     GET /bills/hidden on demand), and are kept on this device so a reload never shows one again before the platform
     answers. The published data drops them at build (scripts/build_present.py). A bill link still opens. */
  const HIDDEN_KEY = "sg1:hidden_bills";
  const hiddenKey = (r) => String(r || "").trim().replace(/^bill:/i, "").toUpperCase();
  let hidden = (() => { try { const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "null"); return new Set(Array.isArray(v) ? v.map(hiddenKey).filter(Boolean) : []); } catch (e) { return new Set(); } })();
  SG.isHiddenBill = (x) => {
    if (!hidden.size || !x) return false;
    const k = typeof x === "object" ? (x.key || (x.session && x.id ? `${x.session}:${x.id}` : "")) : x;
    return !!k && hidden.has(hiddenKey(k));
  };
  SG.hiddenBills = () => [...hidden];
  /* the platform's whole list replaces what this device held */
  SG.setHiddenBills = (refs) => {
    if (!Array.isArray(refs)) return;
    const next = new Set(refs.map(hiddenKey).filter((k) => /^[0-9]{4}[A-Z0-9]{0,4}:[A-Z]{1,4}[0-9]{1,5}$/.test(k)));
    if (next.size === hidden.size && [...next].every((k) => hidden.has(k))) return;
    hidden = next;
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])); } catch (e) { /* storage blocked */ }
    SG.emit("hidden-bills", { refs: [...hidden] });
  };
  let hiddenAt = 0;
  SG.loadHiddenBills = () => {
    const P = SG.platform;
    if (!P || !P.base || !P.base() || Date.now() - hiddenAt < 60000) return Promise.resolve(SG.hiddenBills());
    hiddenAt = Date.now();
    return P.get("/bills/hidden", { anonymous: true, timeout: 8000 }).then((r) => {
      if (r && r.ok && r.body && Array.isArray(r.body.refs)) SG.setHiddenBills(r.body.refs);
      return SG.hiddenBills();
    }, () => SG.hiddenBills());
  };
  /* one session vocabulary for every Session picker (W106A: Bills, Amendments, Hearings; SG.ui.sessionSelect draws it).
     code(raw): "2025R" from "2025R", "2025r", "2025 regular", "2025-regular" or "2025 Regular Session"; "2026F" from
       "2026 fiscal"; "2026S1" from "2026 extraordinary" or "2026s1"; "2026I" from "2026 interim"; "" when it names none.
     label(code): "2025 regular", "2026 fiscal", "2026 extraordinary", "2026 interim".
     order(codes): newest first: by year, then by where the session falls in its year (regular, fiscal, extraordinary,
       the interim after them).
     past(code): a session that is not the live one.
     of(ymd): the session a day belongs to (a meeting's day): the session sitting that day, else the interim after the
       last one that adjourned. Days come from data/sessions.json; a session with no recorded days falls back to the
       usual months (a regular session January to May, a fiscal session April to May). */
  SG.sessions = (() => {
    const KIND = { R: "regular", F: "fiscal", S: "extraordinary", I: "interim" };
    const RANK = { R: 1, F: 2, S: 3, I: 9 };
    const parts = (c) => { const m = /^(\d{4})(R|F|S\d*|I)$/.exec(String(c || "")); return m ? { y: Number(m[1]), k: m[2][0], n: Number(m[2].slice(1)) || 0 } : null; };
    const code = (raw) => {
      const s = String(raw == null ? "" : raw).trim();
      if (!s) return "";
      const up = s.toUpperCase().replace(/\s+/g, "");
      if (/^\d{4}(R|F|S\d*|I)$/.test(up)) return up === `${up.slice(0, 4)}S` ? `${up.slice(0, 4)}S1` : up;
      const m = /^(\d{4})[\s_-]*(first\s+|second\s+|third\s+)?(regular|fiscal|extraordinary|special|interim)\b/i.exec(s);
      if (!m) return "";
      const k = m[3].toLowerCase();
      if (k === "regular") return `${m[1]}R`;
      if (k === "fiscal") return `${m[1]}F`;
      if (k === "interim") return `${m[1]}I`;
      const nth = { first: 1, second: 2, third: 3 }[String(m[2] || "first").trim().toLowerCase()] || 1;
      return `${m[1]}S${nth}`;
    };
    const label = (c) => {
      const p = parts(c);
      if (!p) return String(c || "");
      return `${p.y} ${p.k === "S" && p.n > 1 ? ["", "", "second ", "third "][p.n] || "" : ""}${KIND[p.k]}`;
    };
    const order = (codes) => [...new Set(codes.filter(Boolean))].sort((a, b) => {
      const x = parts(a), y = parts(b);
      if (!x || !y) return x ? -1 : y ? 1 : 0;
      return y.y - x.y || RANK[y.k] - RANK[x.k] || y.n - x.n;
    });
    const past = (c) => !!c && c !== "all" && c !== SG.liveSession();
    const spans = () => {
      const xs = (window.__SESSIONS__ && window.__SESSIONS__.sessions) || [];
      return xs.map((s) => {
        const p = parts(s.code);
        if (!p) return null;
        const from = s.convened || (p.k === "R" ? `${p.y}-01-01` : p.k === "F" ? `${p.y}-04-01` : null);
        const to = s.adjourned || (s.status === "adjourned" ? (p.k === "S" ? from : `${p.y}-05-31`) : "9999-12-31");
        return from ? { code: s.code, from, to } : null;
      }).filter(Boolean).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    };
    const of = (ymd) => {
      const d = String(ymd || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
      const xs = spans();
      const sitting = xs.filter((s) => s.from <= d && d <= s.to);
      if (sitting.length) return sitting[sitting.length - 1].code;
      const before = xs.filter((s) => s.to < d);
      return `${before.length ? before[before.length - 1].to.slice(0, 4) : d.slice(0, 4)}I`;
    };
    return { code, label, order, past, of };
  })();
  /* reload quietly when a newer live data set is published (core/live.js). false is the rollback */
  SG.LIVE_RELOAD = true;

  /* ---------- clock ----------
     The wall clock. It ticks on its own every 15 seconds (the tick event surfaces redraw on) and catches up when a tab
     comes back from the background. WCAG 2.2.2: the reader can hold live updates; the clock and every live line stay
     as they are until resumed. */
  const meta = D.clock || {};
  {
    const LOADED = Date.now();
    const lc = Date.parse(meta.last_checked);
    const TICK_MS = 15000;
    let lt = LOADED, held = false;
    const step = () => { const prev = lt; lt = Date.now(); SG.clock.movedAt = typeof performance !== "undefined" && performance.now ? performance.now() : 0; SG.emit("tick", { prev, now: lt }); };
    SG.clock = {
      clock: meta,
      start: LOADED,
      lastChecked: Number.isFinite(lc) && lc < LOADED ? lc : LOADED - 864e5,
      movedAt: 0,
      now: () => lt,
      isPast: (iso) => SG.time.ms(iso) <= lt,
      tick() { if (!held) step(); },
      held: () => held,
      hold(on) { held = !!on; if (!held) step(); SG.emit(held ? "pause" : "play", { live: true }); },
      /* the data set's own label ("Live · Fri, Nov 6, 2026"): records are as of its build, so it names the day */
      label() { return /^Live\b/.test(meta.label || "") ? meta.label : `Live · ${SG.time.long(lt)}`; },
    };
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      setInterval(() => { if (!held) step(); }, TICK_MS);
      document.addEventListener("visibilitychange", () => { if (!document.hidden && !held) step(); });
    }
  }

  /* ---------- provenance ---------- */
  SG.provOf = (id) => P[id] || null;
  SG.kindOf = (ids) => {
    const ks = String(ids || "").split(/\s+/).map((i) => (P[i] || {}).kind);
    return ks.includes("generated") ? "generated" : ks.includes("demo") ? "demo" : ks[0] || null;
  };

  /* ---------- router ---------- */
  const table = [];
  const surfaces = (SG.surfaces = {});
  SG.surface = (name, def) => {
    surfaces[name] = def;
    for (const r of def.routes || []) {
      const keys = [];
      const re = new RegExp("^" + r.replace(/:([a-z_]+)/gi, (_, k) => { keys.push(k); return "([^/?]+)"; }) + "$");
      table.push({ name, re, keys, def });
    }
  };
  SG.parse = (hash) => {
    const raw = (hash || location.hash || "#/today").replace(/^#/, "") || "/today";
    const [p, q] = raw.split("?");
    const query = Object.fromEntries(new URLSearchParams(q || ""));
    for (const r of table) {
      const m = p.match(r.re);
      if (m) return { name: r.name, def: r.def, path: p, query, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  };
  SG.go = (hash) => { if (location.hash === hash) SG.render(); else location.hash = hash; };
  SG.back = (fallback = "#/today") => { if (history.length > 1 && SG._depth > 0) history.back(); else SG.go(fallback); };
  SG._depth = 0;
  const scrolls = new Map();
  /* W36B (Sim 1): a new route drops the last route's toasts before the next page draws, so "Seeded 19 provisional marks"
     never rides onto the hearing. A toast raised with { persist: true } (core/ui.js marks it data-persist) stays; one
     raised after the move (a route listener) is new */
  const clearToasts = () => {
    document.querySelectorAll(".sg-toast:not([data-persist])").forEach((el) => {
      if (el.__sgRoom) { const r = el.__sgRoom; el.__sgRoom = null; try { r.close(); } catch (e) { /* gone */ } }
      el.remove();
    });
  };
  const gateTo = (path) => {
    const F = SG.features;
    let to = typeof F.redirectFor === "function" ? F.redirectFor(path) || "#/today" : "#/today";
    if (!F.routeAllowed(to)) to = "#/today";
    try { history.replaceState(null, "", to); } catch (e) { location.replace(to); return; }
    if (SG.parse() && F.routeAllowed(SG.parse().path)) SG.render();
  };
  /* W106D: an address that moved still opens. It is replaced in place by the page that holds it now, its query riding
     along, so a bookmark, a link in a sent email and Back all keep working.
       #/person/:id   the member's profile (#/legislator/:slug takes an id, a slug or an ArkLeg number)
       #/clips        Watch's clips tab, where the reader's clips and the plan's lock both live
       #/team/clips   the same: the list of card images this browser used to keep is retired (the clips themselves stay
                      in storage untouched); every clip is an MP4 the clip service lists
       #/hearings     Watch's live and recent tab, once the Watch surface says it holds the hearings list
                      (surfaces.watch.hosts includes "hearings"); until then Hearings keeps its own page */
  const hosts = (k) => { const w = surfaces.watch; return !!(w && Array.isArray(w.hosts) && w.hosts.includes(k)); };
  const ALIASES = [
    [/^\/person\/([^/?]+)$/, (m) => `/legislator/${m[1]}`],
    [/^\/clips\/?$/, () => "/watch?tab=clips"],
    [/^\/team\/clips\/?$/, () => "/watch?tab=clips"],
    [/^\/hearings\/?$/, () => "/watch?tab=live", () => hosts("hearings")],
  ];
  SG.alias = (hash) => {
    const raw = String(hash || "").replace(/^#/, ""), i = raw.indexOf("?");
    const path = i < 0 ? raw : raw.slice(0, i), qs = i < 0 ? "" : raw.slice(i + 1);
    for (const [re, to, when] of ALIASES) {
      const m = re.exec(path);
      if (!m || (when && !when())) continue;
      const t = to(m);
      return `#${t}${qs ? (t.includes("?") ? "&" : "?") + qs : ""}`;
    }
    return null;
  };
  SG.render = () => {
    const root = document.getElementById("view");
    const sc = document.querySelector("[data-scroll-root]");
    const moved = SG.alias(location.hash);
    if (moved) { try { history.replaceState(history.state, "", moved); } catch (e) { location.replace(moved); return; } }
    const route = SG.parse();
    /* the data bundle did not load, even on a second try (index.html): one plain error with a reload, never an old day */
    if (window.__SG_TIME__ && window.__SG_TIME__.bundleFailed) {
      const ui = SG.ui || {};
      root.innerHTML = typeof ui.empty === "function"
        ? `<div class="sg-notfound" data-load-failed>${ui.empty({ icon: "again", title: "StateGov did not load", body: "Check the connection and reload.", actions: [{ label: "Reload", icon: "again", attrs: "data-reload" }] })}</div>`
        : `<p data-ui data-load-failed>StateGov did not load. <button type="button" data-reload>Reload</button></p>`;
      const rb = root.querySelector("[data-reload]");
      if (rb) rb.addEventListener("click", (e) => { e.preventDefault(); location.reload(); });
      document.body.dataset.route = "failed";
      document.title = "StateGov";
      SG._current = location.hash;
      return;
    }
    /* an empty hash or one that is no route ("#", "#/", the skip link's "#view") goes to Today; a route this app does not
       know says so and offers Today and Search */
    if (!route) {
      const raw = String(location.hash || "").replace(/^#/, "");
      if (!/^\/[^/?]/.test(raw)) { location.replace("#/today"); return; }
      if (SG.features && typeof SG.features.routeAllowed === "function" && !SG.features.routeAllowed(raw)) { gateTo(raw); return; }
      if (SG._cleanup) { try { SG._cleanup(); } catch (e) { console.error(e); } SG._cleanup = null; }
      if (SG._current !== location.hash) clearToasts();
      const ui = SG.ui || {};
      root.innerHTML = typeof ui.empty === "function"
        ? `<div class="sg-notfound">${ui.empty({ icon: "search", title: "Page not found", body: "Open Today or search the record.", actions: [{ label: "Today", href: "#/today", icon: "today" }, { label: "Search", href: "#/search", icon: "search" }] })}</div>`
        : `<p data-ui>Page not found. <a href="#/today">Today</a> <a href="#/search">Search</a></p>`;
      if (SG.shell && typeof SG.shell.rail === "function") { try { SG.shell.rail(""); } catch (e) { /* no rail */ } }
      document.body.dataset.route = "notfound";
      document.body.dataset.tab = "";
      document.title = "Page not found · StateGov";
      SG.emit("route", { name: "notfound", path: raw, query: {}, params: {} });
      SG._current = location.hash;
      return;
    }
    /* a route this reader's plan does not include (core/features.js) is never drawn and never kept in history. A feature
       a paid plan sells (Free or Pro, hosted) becomes its upgrade page in place; the Draft room, an administrator's deny
       and the community edition say nothing and become Today. Either draws on this same frame */
    if (SG.features && typeof SG.features.routeAllowed === "function" && !SG.features.routeAllowed(route.path)) { gateTo(route.path); return; }
    /* W106O: Today is not a team leader's page (core/shell.js, the portal): their watch list, or Watch lists, takes its
       place on this same frame and Today is never kept in history */
    if (route.name === "today" && SG.shell && typeof SG.shell.portalLand === "function") {
      const to = SG.shell.portalLand();
      if (to && to !== location.hash && SG.parse(to)) {
        try { history.replaceState(history.state, "", to); } catch (e) { location.replace(to); return; }
        SG.render();
        return;
      }
    }
    /* Team and client reports open for a signed-in reader too (SG-21): the team lane draws their own state */
    if (SG._current) scrolls.set(SG._current, sc ? sc.scrollTop : window.scrollY);
    if (SG._cleanup) { try { SG._cleanup(); } catch (e) { console.error(e); } SG._cleanup = null; }
    /* a new route drops the last route's toasts (clearToasts keeps one raised with { persist: true }) */
    if (SG._current !== location.hash) clearToasts();
    root.innerHTML = "";
    const out = route.def.render(route, root) || {};
    SG._cleanup = out.cleanup || null;
    document.body.dataset.route = route.name;
    document.body.dataset.tab = out.tab || route.def.tab || route.name;
    document.title = out.title ? `${out.title} · StateGov` : "StateGov";
    SG.emit("route", route);
    const y = scrolls.get(location.hash) || 0;
    requestAnimationFrame(() => { if (sc) sc.scrollTop = y; else window.scrollTo(0, y); });
    SG._current = location.hash;
  };
  window.addEventListener("hashchange", () => { SG._depth++; SG.render(); });
  /* the reader's features changed (GET /me answered, core/features.js): the shell redraws its places, then the page,
     which the guard above sends to Today when its feature went away */
  let featuring = false;
  SG.on("features", () => {
    if (featuring || !SG._current) return;
    featuring = true;
    try {
      if (SG.shell && typeof SG.shell.refreshNav === "function") { try { SG.shell.refreshNav(); } catch (e) { console.error(e); } }
      SG.render();
    } finally { featuring = false; }
  });
  SG.start = () => {
    if (!location.hash) location.replace("#/today");
    SG.render();
    /* W106H: the platform's hidden bills; a change redraws the page so a hidden bill leaves every list at once */
    SG.on("hidden-bills", () => { if (typeof SG.render === "function") SG.render(); });
  };
})();
