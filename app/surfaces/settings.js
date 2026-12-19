/* Settings: a modal on desktop with a left section nav, a sheet on the phone with sticky section chips, drawn over the
   screen you came from. Routes: /settings
   Sections, in the order people come for them: Alerts, Your seat, Team, Display, Connections, Help and about. The identity
   card on top carries Sign in, Switch organization and Sign out (on the phone Sign out sits at the bottom).
   Sends: product feedback to the StateGov team, inline under Help and about (web only); signed in with the Feedback button
   on (core/app-feedback.js), the row opens that instead. (PRODUCT-MAP.md, Settings) */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  /* W106J: the Alerts tab's even rhythm lives in styles/settings.css, linked once */
  if (!document.querySelector('link[href="styles/settings.css"]')) {
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = "styles/settings.css";
    document.head.appendChild(l);
  }
  const can = (k) => (SG.can ? SG.can(k) : true);
  /* email and text alerts ride Pro: a locked channel opens the upgrade offer; a channel already on can still be turned off */
  const PLAN_CH = { email: "alerts_email", sms: "alerts_sms" };
  const chLocked = (ch) => !!PLAN_CH[ch] && !can(PLAN_CH[ch]);
  const upBtn = (key, label, where = "") => ui.button(label, { kind: "quiet", size: "s", icon: "lock", cls: "st-al-ra", attrs: `data-al-upgrade="${key}" data-al-key="up:${key}${where}"` });
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const srcAttr = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const asNow = () => (SG.shell.isDesk() ? "dialog" : "sheet");
  const haptic = (kind) => { if (SG.native && SG.native.haptic) { try { SG.native.haptic(kind); } catch (e) { /* web build */ } } };
  /* inside the iOS and Android apps: no seat links (they would copy a file:// link) and no rows for features the demo leaves off */
  const inApp = () => { try { return !!(SG.native && SG.native.available) || document.documentElement.hasAttribute("data-native"); } catch (e) { return false; } };
  let seq = 0, lastPrev = "#/today";

  const MAPPED = {
    sources: { title: "Where this comes from", statement: true },
    news: { title: "What's new", demo: true },
    push: { title: "Where alerts go", demo: true },
    local: { title: "Local alerts", preview: true, demo: true },
  };

  /* Send feedback (X7): one note to the StateGov team through the stategov-feedback service, signed in or not. The service
     takes a fixed set of fields, so the page the reader came from and this build's commit ride at the foot of the note.
     A test service can be named in this browser (localStorage sg1:feedback_api), the same way as the platform API. */
  const CFG = window.SG_CONFIG || {};
  const FEEDBACK_URL = typeof CFG.feedbackApi === "string" ? CFG.feedbackApi : "";
  const FEEDBACK_OVERRIDE = "sg1:feedback_api";
  /* on the live site the endpoint is fixed; a test server named in localStorage counts only off the hosted wall host */
  const LIVE = (() => { try { return !!(CFG.authWallHost && location.hostname.replace(/\.$/, "").toLowerCase() === String(CFG.authWallHost).toLowerCase()); } catch (e) { return false; } })();
  const FB_MIN = 10, FB_MAX = 4500, FB_TIMEOUT = 15000;
  const FB_KINDS = [{ value: "bug", label: "Problem" }, { value: "idea", label: "Idea" }, { value: "general", label: "Other" }];
  const FB_EMAIL = /^\S+@[^\s@]+\.[^\s@]+$/;
  const feedbackUrl = () => {
    if (!LIVE) try { const o = localStorage.getItem(FEEDBACK_OVERRIDE); if (o && /^https?:\/\/[^\s]+$/.test(o)) return o; } catch (e) { /* storage blocked */ }
    return FEEDBACK_URL;
  };
  /* the service answers web pages only when configured; the phone apps' shell has no origin it accepts */
  const canFeedback = () => { try { return !!feedbackUrl() && /^https?:$/.test(location.protocol) && !inApp(); } catch (e) { return false; } };
  const uuid = () => {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* older browser */ }
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  /* this build, from the _deploy.json the web build writes beside index.html; local and community copies skip the fetch */
  let buildInfo = null;
  const localCopy = () => { try { return CFG.edition === "community" || /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname); } catch (e) { return true; } };
  const appBuild = () => buildInfo || (buildInfo = localCopy() ? Promise.resolve("StateGov web, local copy") : fetch(new URL("_deploy.json", location.href).href, { cache: "no-store", credentials: "omit" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const c = j && typeof j.commit === "string" && /^[0-9a-f]{7,40}$/i.test(j.commit) ? j.commit.slice(0, 7) : "";
      const d = j && typeof j.builtAt === "string" ? j.builtAt.slice(0, 10) : "";
      return c ? `StateGov web, build ${c}${d ? ` (${d})` : ""}` : "StateGov web, build not recorded";
    })
    .catch(() => "StateGov web, build not recorded"));
  /* the route only, never its query: a shared link's parameters stay out of the note */
  const pageOf = (hash) => String(hash || "#/today").split("?")[0].slice(0, 120);
  const feedbackFoot = (page, build, signedIn) => `\n\n--\nPage: ${page}\nApp: ${build}\nSigned in: ${signedIn ? "yes" : "no"}`;
  const FB_ERR = {
    short: `Write a little more, at least ${FB_MIN} characters.`,
    email: "That email address does not look right.",
    limit: "Too many notes from here this hour. Try again later.",
    invalid: "The note was not accepted. Check it and try again.",
    failed: "Feedback did not send. Try again in a minute.",
  };
  /* one POST; resolves { ok, receipt } or { ok: false, why } and never throws */
  const sendFeedback = async (payload) => {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), FB_TIMEOUT) : 0;
    try {
      const r = await fetch(feedbackUrl(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), credentials: "omit", signal: ctl ? ctl.signal : undefined });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok === true) return { ok: true, receipt: typeof j.receipt === "string" ? j.receipt : "" };
      return { ok: false, why: r.status === 429 ? "limit" : r.status === 400 ? "invalid" : "failed" };
    } catch (e) {
      return { ok: false, why: "failed" };
    } finally { if (timer) clearTimeout(timer); }
  };

  /* the independence line is a statement about the app, not a record, so its names are data-ui; the Sources list below is cited */
  /* a body named without its place ("City Corporation Board of Directors") takes its city from the same record */
  /* a body by its record's own name; when that name does not carry its place, the record's government follows it, muted */
  const bodyItem = (b) => { const n = String(b.name || ""), g = String(b.government || "").replace(/^(City|Town) of\s+/i, "");
    return `<span>${esc(n)}</span>` + (g && !n.includes(g) ? `<span class="ob-srcs-u">${esc(g)}</span>` : ""); };
  /* where the record comes from, as a short list a reader scans: the Legislature's two feeds, then each local body by its
     record's own name, each cited to that record */
  const STATEMENT = () => {
    const bs = db(() => SG.db.local.bodies(), []) || [];
    /* the Legislature's site, cited to its own bill pages; its video, cited to each hearing record that has met by the clock (FC43) */
    const leg = tag(...(db(() => SG.db.bills(), []) || []).slice(0, 2).map((b) => `page:arkleg:${String(b.ref || "").replace(/^bill:/, "")}`).filter((id) => SG.provOf(id)));
    const vid = tag(db(() => SG.db.hearings().filter((h) => h.status !== "upcoming").map((h) => h.id), []));
    const state = `<li${leg}><span${leg}>Arkansas State Legislature</span><span class="ob-srcs-u"${leg}>arkleg.state.ar.us</span></li>` +
      `<li${vid}>Hearing video from the Legislature</li>`;
    const local = bs.length ? bs.map((b) => `<li${tag(b.ref || b.src, b.src)}>${bodyItem(b)}</li>`).join("")
      : `<li data-ui><span data-ui>City of Russellville</span></li><li data-ui><span data-ui>Pope County</span></li>`;
    return `<p class="ob-line ob-indep" data-ui>StateGov is independent. It is not affiliated with <span data-ui>the State of Arkansas</span>, <span data-ui>the Arkansas General Assembly</span>, or any city or county.</p>` +
      /* Local is off for now (Tal, Nov 6, core/scope.js), so the city and county records are not listed */
      `<div class="ob-srcs"><p class="ob-srcs-k" data-ui>Sources</p><ul class="ob-srcs-l">${state}</ul>` + (bs.length ? `<p class="ob-srcs-k" data-ui>Public meeting records</p><ul class="ob-srcs-l">${local}</ul>` : "") + `</div>`;
  };

  /* the next 8:00 AM note (the app's send time) for the soonest followed local meeting; its day and meeting come from the record (FC39) */
  const localPreview = () => {
    const on = (ref) => { const l = db(() => SG.db.followLevel(ref), null); return l === "All" || l === "Major"; };
    const b = (db(() => SG.db.local.bodies(), []) || [])
      .filter((x) => x.next && x.next.starts_at && on(x.ref))
      .sort((a, c) => SG.time.ms(a.next.starts_at) - SG.time.ms(c.next.starts_at) || a.name.localeCompare(c.name))[0];
    if (!b) return null;
    const n = b.next;
    return { day: SG.time.date(n.starts_at), text: `Tonight: ${b.name} at\u00a0${SG.time.clock(n.starts_at).replace(" ", "\u00a0")}`, src: ui.ids(n.src, n.posting_unknown && n.posting_src, b.src) };
  };

  /* ---------- Alerts for a signed-in reader: their inbox, email, and each watch list's level, kept on their account
     (core/sync.js, surfaces/inbox.js). Signed out, the section stays the sample account's ---------- */
  const acctOn = () => db(() => SG.platform.signedIn(), false);
  const college = () => db(() => (SG.lane.college && SG.lane.college.ready() ? SG.lane.college : null), null);
  const LIST_MAJOR = ["hearings", "amend", "votes", "final"];
  const listLevel = (C, id) => { const a = C.alerts(id); return a.mode === "all" ? "All" : a.mode === "off" ? "Off" : "Major"; };
  let prefs = null, prefsState = "idle";
  const emailLine = () => {
    const mail = SG.account && SG.account.email;
    if (prefsState === "failed") return "Your email setting did not load. Try again when you are online.";
    if (!prefs) return "Loading preference";
    if (!prefs.email_enabled) return "Off";
    return mail || "Account email";
  };
  /* every on/off in Settings is the one shared switch (W101A); Settings flips it itself (manual), so a save that fails
     never leaves it showing a state the account does not have */
  const stSwitch = (name, label, on, o = {}) =>
    ui.switch({ aria: label, on, manual: true, disabled: !!o.disabled, attrs: `data-st-switch="${esc(name)}"${o.attrs ? " " + o.attrs : ""}` });
  const channelToggle = (name, label, on, busy) => stSwitch(name, label, on, { disabled: busy });
  const emailRow = () => SR({ icon: "doc-out", label: "Instant email alerts", sub: emailLine(), subAttrs: "data-ob-email-note data-ui", sw: !!prefs,
    seg: prefs && !prefs.email_enabled && chLocked("email") ? upBtn("alerts_email", "Upgrade", ":row") : prefs ? channelToggle("email-alerts", "Instant email alerts", prefs.email_enabled, prefsState === "saving") : "" });
  /* ---------- Evening digest (SG-87): one email each evening with the day's news on the reader's watch lists, for the
     active workspace (platform /me/digest). A server without the route (404), a signed-out reader or the demo gets no
     row; Preview shows only where GET /me/digest/preview answers ---------- */
  let digest = null, digestState = "idle", digestPv = "idle";
  const DIGEST_HOURS = [15, 16, 17, 18, 19, 20, 21, 22];
  const hourWord = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
  const digestHours = () => (digest && Array.isArray(digest.hours) && digest.hours.length ? digest.hours.filter((h) => Number.isInteger(h) && h >= 15 && h <= 22) : DIGEST_HOURS);
  const digestRow = () => {
    if (!acctOn() || !SG.account) return "";
    if (digestState === "failed") return SR({ icon: "clock", label: "Evening digest", sub: "Your digest setting did not load. Try again when you are online.", static: true, attrs: "data-ob-digest-row" });
    if (!digest) return "";
    const on = !!digest.enabled;
    if (!on && chLocked("email")) return SR({ icon: "clock", label: "Evening digest", sub: "Off", attrs: "data-ob-digest-row", seg: upBtn("alerts_email", "Upgrade", ":digest") });
    const badge = MAIL_MODE[digest.mode] || "";
    const row = SR({ icon: "clock", label: "Evening digest", sub: on ? [`${hourWord(digest.hour)} Central`, badge].filter(Boolean).join(" \u00b7 ") : badge, subAttrs: "data-ob-digest-note data-ui", attrs: "data-ob-digest-row", sw: true,
      seg: channelToggle("digest", "Evening digest", on, digestState === "saving") });
    const hour = on ? SR({ icon: "bell", label: "Send at (Central time)", static: true, attrs: "data-ob-digest-hour-row", sw: true,
      seg: ui.select(digestHours().map((h) => ({ value: h, label: hourWord(h) })), digest.hour,
        { ghost: true, label: "Send the evening digest at, Central time", disabled: digestState === "saving", attrs: "data-ob-digest-hour" }) }) : "";
    const pv = digestPv === "ok" ? SR({ icon: "doc", label: "Preview tonight's digest", ob: "digest-preview" }) : "";
    return row + hour + pv;
  };
  /* ---------- Alerts (W106Q-B): streamlined My alerts + Admin Team notifications (core/alert-policy.js).
     Tabs ride the hash: #/settings?section=alerts&tab=my|team&member=<id> (legacy &tab=org maps to Team notifications
     with Team defaults expanded). ---------- */
  const AP = () => SG.alertPolicy;
  let al = null;
  const AL_TABS = [{ value: "my", label: "My alerts" }, { value: "team", label: "Team notifications" }];
  const AL_WHY = { org: "Locked by org admin", admin: "Set by admin" };
  const ROW_GROUPS = [
    { key: "watchlist_additions", icon: "plus", accent: "spruce", title: "New bills on your watch lists", sub: "When someone adds a bill to a list you lead or follow", cats: ["watchlist_additions"] },
    { key: "tracked_bills", icon: "count", title: "Tracked bill updates", sub: "Votes, amendments, agendas, and movement on bills you watch", cats: ["bill_moves", "amendments", "agendas", "hearings", "documents"] },
    { key: "topics", icon: "bell", title: "Watch-list topic matches", sub: "New filings that match your watch-list goals or keywords", cats: ["topics"] },
    { key: "new_bills", icon: "doc", title: "Every new bill filed", sub: "Every new and pre-filed bill across the legislature", cats: ["new_bills"] },
    { key: "team", icon: "comment", title: "Team & reviews", sub: "Comments, replies, and guest review requests", cats: ["team"] },
  ];
  const SUMMARY_TIMES = ["06:00", "07:00", "07:30", "08:00", "09:00", "12:00", "15:00", "16:00", "17:00", "17:30", "18:00", "19:00", "20:00", "21:00"];
  const QUIET_TIMES = ["19:00", "20:00", "21:00", "22:00", "23:00", "00:00", "05:00", "06:00", "07:00", "08:00", "09:00"];
  const fmtClock = (hhmm) => {
    const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
    if (!m) return String(hhmm || "");
    const h = +m[1], min = m[2];
    const ap = h < 12 ? "AM" : "PM";
    const h12 = h % 12 || 12;
    return `${h12}:${min} ${ap}`;
  };
  const salSelect = (opts, value, label, attrs, disabled) => {
    const list = opts.slice();
    if (value != null && !list.some((o) => String(o.value) === String(value))) list.push({ value, label: fmtClock(value) || String(value) });
    return `<span class="sal-select-wrap"><select class="sal-select" aria-label="${esc(label)}" ${attrs}${disabled ? " disabled" : ""}>` +
      list.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(value) ? " selected" : ""}>${esc(o.label)}</option>`).join("") +
      `</select>${ui.icon("chev")}</span>`;
  };
  const timeOpts = (base, cur) => {
    const arr = base.includes(cur) ? base : cur ? [...base, cur].sort() : base;
    return arr.map((t) => ({ value: t, label: fmtClock(t) }));
  };
  const schedLabel = (s, enabled = true) => {
    if (!enabled) return "Off";
    if (!s) return "Daily · 5:30 PM Central";
    if (s.frequency === "hourly") return "Hourly";
    if (s.frequency === "twice_daily") return `Twice daily · ${fmtClock(s.times[0] || "07:30")} & ${fmtClock(s.times[1] || "17:30")} Central`;
    if (s.frequency === "weekly") {
      const wd = (AP().WEEKDAYS.find((d) => d.value === s.weekday) || {}).label || "Monday";
      return `Weekly · ${wd}s ${fmtClock(s.times[0] || "17:30")} Central`;
    }
    return `Daily · ${fmtClock(s.times[0] || "17:30")} Central`;
  };
  const schedChip = (s) => {
    if (!s) return "Daily 5:30 PM";
    if (s.frequency === "hourly") return "Hourly summary";
    if (s.frequency === "twice_daily") return `2x daily ${fmtClock(s.times[0] || "07:30")}`;
    if (s.frequency === "weekly") {
      const wd = ((AP().WEEKDAYS.find((d) => d.value === s.weekday) || {}).label || "Mon").slice(0, 3);
      return `Weekly ${wd}`;
    }
    return `Daily ${fmtClock(s.times[0] || "17:30")}`;
  };
  /* the open lock: the kit's lock with its shackle lifted */
  const openLock = `<svg class="sg-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 016.7-1.4"/></svg>`;
  const vh = (t) => `<span class="st-al-vh">${esc(t)}</span>`;
  const alClient = (view, memId) => (view === "org" ? AP().client("org") : view === "member" ? AP().memberClient(memId || al.member) : AP().client("me"));
  const alCanOrg = () => {
    const C = al && al.me;
    if (!C || !C.model) return false;
    if (C.mode === "live") return !!C.model.canManageOrg;
    return C.mode === "demo" && !!db(() => SG.db.team.firm, null) && can("team");
  };
  const alTabNow = () => (al && alCanOrg() ? al.tab : "my");
  const alDemo = () => !!(al && al.me && al.me.mode === "demo" && alCanOrg());
  const editableBy = (view, x) => (view === "org" ? true : view === "member" ? !x.orgLock : !x.locked);
  const alLock = (view, key, label, locked, attrs) =>
    `<button type="button" class="st-al-lock" ${attrs} data-al-key="${esc(key)}" aria-pressed="${locked}" aria-label="${esc(`Lock ${label}${view === "member" ? " for this member" : " for every member"}`)}" title="${locked ? "Locked" : "Unlocked"}">${locked ? ui.icon("lock") : openLock}</button>`;
  const alFixed = (cad, why) => `<span class="st-al-fixed" title="${esc(why)}">${ui.icon("lock")}<span data-ui>${esc(cad)}</span>${vh(", " + why)}</span>`;
  const showPushFor = (m) => inApp() || !!(m && m.readiness && m.readiness.push && m.readiness.push.count > 0) || (typeof Notification !== "undefined" && !!CFG.webPushKey);
  const summaryEnabled = () => {
    if (digest && typeof digest.enabled === "boolean") return digest.enabled;
    return db(() => SG.store.get("alert_summary_enabled", true), true) !== false;
  };
  const alRowMode = (m, cats) => {
    if (!m || !m.cells) return "off";
    const allCells = [];
    for (const c of cats) {
      if (!m.cells[c]) continue;
      for (const ch of AP().CHANNELS) allCells.push({ ch: ch.key, cell: m.cells[c][ch.key] });
    }
    if (!allCells.some((x) => x.cell && x.cell.cadence !== "off")) return "off";
    const asyncCells = allCells.filter((x) => x.ch !== "in_app" && x.cell && x.cell.cadence !== "off");
    if (asyncCells.some((x) => x.cell.cadence === "immediate")) return "immediate";
    if (asyncCells.some((x) => x.cell.cadence === "digest")) return "digest";
    return "immediate";
  };
  const alRowLocked = (m, view, cats) => {
    if (view === "org" || !m || !m.cells) return false;
    return cats.every((c) => m.cells[c] && AP().CHANNELS.every((ch) => !editableBy(view, m.cells[c][ch.key])));
  };
  const alChActive = (m, chKey, view) => {
    if (!m || !m.cells) return false;
    if (chKey === "in_app") return true;
    if (view === "me" && chKey === "email" && prefs && prefs.email_enabled === false) return false;
    if (m.readiness && chKey === "email" && m.readiness.email.state === "suppressed") return false;
    if (m.readiness && chKey === "sms" && m.readiness.sms.state !== "ok") return false;
    if (m.readiness && chKey === "push" && m.readiness.push.state !== "ok") return false;
    if (al && al.chOff && al.chOff.has(`${view}:${chKey}`)) return false;
    return AP().CATEGORIES.some((c) => m.cells[c.key] && m.cells[c.key][chKey] && m.cells[c.key][chKey].cadence !== "off");
  };
  const alCellSig = (view, x, ch) => {
    const proLocked = chLocked(ch.key) && x.cadence === "off";
    const lockedOut = !editableBy(view, x);
    const why = view !== "org" && !x.deliverable && x.cadence !== "off" ? (x.blocked_reason || "") : "";
    return `${proLocked ? 1 : 0}:${lockedOut ? 1 : 0}:${lockedOut ? x.cadence : ""}:${lockedOut ? (x.orgLock ? 1 : 0) : ""}:${why}`;
  };
  const alRowMarksSig = (m, view, c) => {
    const xs = AP().CHANNELS.map((ch) => m.cells[c.key][ch.key]);
    const blk = view !== "org" && xs.some((x) => !x.deliverable && x.cadence !== "off") ? 1 : 0;
    const lkd = xs.some((x) => (view === "org" ? x.orgLock : !editableBy(view, x))) ? 1 : 0;
    const ovr = view !== "org" && xs.some((x) => x.overridden) ? 1 : 0;
    return `${blk}:${lkd}:${ovr}`;
  };
  const alCell = (m, view, c, ch) => {
    const x = m.cells[c.key][ch.key], label = `${c.label}, ${ch.label}`, key = `${view}:${c.key}:${ch.key}`;
    const ids = `data-cat="${c.key}" data-ch="${ch.key}" data-al-key="${esc(key)}"`;
    let ctl;
    if (chLocked(ch.key) && x.cadence === "off") ctl = `<button type="button" class="st-al-fixed st-al-up" data-al-upgrade="${PLAN_CH[ch.key]}" data-al-key="${esc(key)}:up" aria-label="${esc(`${label}, upgrade to Pro`)}" title="Pro">${ui.icon("lock")}<span data-ui>Pro</span></button>`;
    else if (!editableBy(view, x)) ctl = alFixed(AP().CADENCE[x.cadence], x.orgLock ? AL_WHY.org : AL_WHY.admin);
    else if (ch.key === "in_app") {
      const on = x.cadence === "immediate";
      const legacy = view === "me" && AP().CATEGORIES.find((k) => k.legacy === c.legacy) === c ? ` data-event="${c.legacy}" data-channel="app"` : "";
      ctl = ui.switch({ aria: label, on, manual: true, attrs: `data-al-cell ${ids}${legacy} title="${on ? "Now" : "Off"}"` });
    } else {
      ctl = ui.select(ch.cadences.filter((v) => !chLocked(ch.key) || v === "off" || v === x.cadence).map((v) => ({ value: v, label: AP().CADENCE[v] })), x.cadence,
        { ghost: true, label, cls: "st-al-sel", attrs: `data-al-cell ${ids}` });
    }
    const why = view !== "org" && !x.deliverable && x.cadence !== "off" ? AP().BLOCKED[x.blocked_reason] : "";
    const blk = why ? `<span class="st-al-blk" data-al-blocked="${esc(x.blocked_reason)}" title="${esc(why)}">${ui.icon("x")}${vh(why)}</span>` : "";
    const dot = view !== "org" && x.overridden ? `<span class="st-al-dot" role="img" aria-label="Custom" title="Changed from the org default"></span>` : "";
    const lock = view === "org" || (view === "member" && !x.orgLock)
      ? alLock(view, key + ":lock", label, view === "org" ? x.orgLock : x.memberLock, `data-al-lock data-cat="${c.key}" data-ch="${ch.key}"`) : "";
    const state = !editableBy(view, x) ? "locked" : why ? "blocked" : x.overridden && view !== "org" ? "custom" : "";
    return `<td class="st-al-c"${state ? ` data-state="${state}"` : ""} data-cell-sig="${esc(alCellSig(view, x, ch))}"><span class="st-al-chl" aria-hidden="true" data-ui>${esc(ch.label)}</span><span class="st-al-cc">${ctl}${blk}${dot}${lock}</span></td>`;
  };
  const alSummary = (m, c) => AP().CHANNELS.map((ch) => {
    const x = m.cells[c.key][ch.key].cadence;
    return x === "off" ? "" : ch.key === "in_app" ? ch.label : `${ch.label} ${AP().CADENCE[x].toLowerCase()}`;
  }).filter(Boolean).join(" · ") || "Off";
  const alRowHead = (m, view, c) => {
    const k = `${view}:${c.key}`, open = al.open.has(k), xs = AP().CHANNELS.map((ch) => m.cells[c.key][ch.key]);
    const marks = [
      view !== "org" && xs.some((x) => !x.deliverable && x.cadence !== "off") && `<span class="st-al-blk">${ui.icon("x")}${vh("Blocked")}</span>`,
      xs.some((x) => (view === "org" ? x.orgLock : !editableBy(view, x))) && `<span class="st-al-fixed">${ui.icon("lock")}${vh("Locked")}</span>`,
      view !== "org" && xs.some((x) => x.overridden) && `<span class="st-al-dot" role="img" aria-label="Custom"></span>`,
    ].filter(Boolean).map((x) => " " + x).join("");
    return `<span class="st-al-rn" data-ui>${esc(c.label)}</span>` +
      `<button type="button" class="st-al-rt" aria-expanded="${open}" data-al-row="${esc(k)}" data-al-key="${esc(`${view}:row:${c.key}`)}">` +
      `<span class="st-al-rtt"><span class="st-al-rtn" data-ui>${esc(c.label)}</span> <span class="st-al-rts" data-ui>${esc(alSummary(m, c))}</span></span>` +
      `${marks}${ui.icon("chev", "st-al-rti")}</button>`;
  };
  const alMatrix = (m, view) => {
    const CH = AP().CHANNELS.filter((ch) => ch.key !== "push" || view === "org" || showPushFor(m));
    const heads = CH.map((ch) => `<th scope="col"><span class="st-al-chn" data-ui>${esc(ch.label)}</span></th>`).join("");
    return `<table class="st-al-mx" data-al-mx="${view}" aria-label="Fine-tune alerts by category and channel"><thead><tr><th scope="col"><span class="st-al-vh">Category</span></th>${heads}</tr></thead><tbody>` +
      AP().CATEGORIES.map((c) => `<tr data-cat-row="${esc(c.key)}" data-row-sig="${esc(alRowMarksSig(m, view, c))}"${al.open.has(`${view}:${c.key}`) ? " data-open" : ""}><th scope="row">${alRowHead(m, view, c)}</th>${CH.map((ch) => alCell(m, view, c, ch)).join("")}</tr>`).join("") + `</tbody></table>`;
  };
  const alOverrides = (m, view) => view !== "org" && (Object.values(m.cells).some((row) => Object.values(row).some((x) => /^(user_override|admin_set)$/.test(x.source) || (view === "member" && x.source === "admin_locked")))
    || /^(user_override|admin_set)$/.test(m.schedule.source) || (view === "member" && m.schedule.source === "admin_locked"));
  const alErr = (C) => `<p class="st-al-err" data-al-err role="alert" data-ui${C && C.error ? "" : " hidden"}>${esc((C && C.error) || "")}</p>`;

  /* 3-way segmented control: Instant | Summary | Off (gliding spring thumb via .sg-seg--tri) */
  const salTri = (view, groupKey, cur, label, locked, extraAttrs = "") => {
    const opts = [
      { value: "immediate", label: "Instant" },
      { value: "digest", label: "Summary" },
      { value: "off", label: "Off" },
    ];
    return `<div class="sg-seg sg-seg--tri sal-tri" role="group" data-seg-id="${esc(`${view}:grp:${groupKey}`)}" aria-label="${esc(label)}">` +
      `<span class="sg-seg-thumb" aria-hidden="true"></span>` +
      opts.map((o) => `<button type="button" class="sal-tri-btn" data-sal-group="${esc(groupKey)}" data-val="${o.value}" data-al-key="${esc(`${view}:grp:${groupKey}:${o.value}`)}" aria-pressed="${cur === o.value}"${locked ? " disabled" : ""}${extraAttrs ? " " + extraAttrs : ""} data-ui>${esc(o.label)}</button>`).join("") +
    `</div>`;
  };

  /* Live committee alerts row (shared by My alerts and Admin member editor) */
  const salLiveRow = (view, livePrefs, memId) => {
    const on = !!(livePrefs && livePrefs.live_alerts_enabled);
    const billsOn = !!(on && livePrefs.auto_cover_tracked);
    const topicsOn = !!(on && livePrefs.topic_alerts_enabled);
    const scopeAttr = memId ? `data-sal-mem-id="${esc(memId)}"` : "";
    const kPref = memId ? `mem:${memId}` : view;
    return `<div class="sal-rule-row sal-live-row" data-sal-live-row>` +
      `<span class="sal-ico sal-ico--live" aria-hidden="true">${ui.icon("record")}</span>` +
      `<div class="sal-rule-text">` +
        `<span class="sal-rule-title" data-ui>Live committee alerts</span>` +
        `<span class="sal-rule-sub" data-ui>When a tracked bill or watch-list topic comes up live</span>` +
        `<div class="sal-subpills" role="group" aria-label="Live alert sources">` +
          `<button type="button" class="sal-subpill" data-sal-live-bills ${scopeAttr} data-al-key="${esc(`${kPref}:live-bills`)}" aria-pressed="${billsOn}" data-ui>${ui.icon("check", "sal-subpill-chk")}<span>Tracked bills</span></button>` +
          `<button type="button" class="sal-subpill" data-sal-live-topics ${scopeAttr} data-al-key="${esc(`${kPref}:live-topics`)}" aria-pressed="${topicsOn}" data-ui>${ui.icon("check", "sal-subpill-chk")}<span>Watch-list topics</span></button>` +
        `</div>` +
      `</div>` +
      `<div class="sal-rule-ctl">` +
        ui.switch({ aria: "Live committee alerts", on, manual: true, attrs: `data-sal-live-master ${scopeAttr} data-al-key="${esc(`${kPref}:live-master`)}"` }) +
      `</div>` +
    `</div>`;
  };

  /* The 5 policy rows (used in My alerts, Org defaults, and Member inline editor) */
  const salPolicyRows = (m, view, memId) => {
    const scopeAttr = memId ? `data-sal-mem-id="${esc(memId)}"` : "";
    return ROW_GROUPS.map((g) => {
      const mode = alRowMode(m, g.cats);
      const locked = alRowLocked(m, view, g.cats);
      const icoCls = g.accent === "spruce" ? " sal-ico--spruce" : "";
      const lockBadge = locked ? `<span class="sal-lock-tag" title="Locked by org admin">${ui.icon("lock")}<span data-ui>Locked</span></span>` : "";
      return `<div class="sal-rule-row" data-sal-row="${esc(g.key)}">` +
        `<span class="sal-ico${icoCls}" aria-hidden="true">${ui.icon(g.icon)}</span>` +
        `<div class="sal-rule-text">` +
          `<span class="sal-rule-title"><span data-ui>${esc(g.title)}</span>${lockBadge}</span>` +
          `<span class="sal-rule-sub" data-ui>${esc(g.sub)}</span>` +
        `</div>` +
        `<div class="sal-rule-ctl">${salTri(memId ? `mem:${memId}` : view, g.key, mode, g.title, locked, scopeAttr)}</div>` +
      `</div>`;
    }).join("");
  };

  /* Fine-tune disclosure (button-driven spring inset accordion, collapsed by default) */
  const salFinetune = (m, view, memId) => {
    const ftKey = memId ? `mem:${memId}` : view;
    const ftId = ftKey.replace(/[^a-zA-Z0-9_-]/g, "_");
    const isOpen = !!(al && al.ftOpen && al.ftOpen.has(ftKey));
    const push = !!(m.readiness && m.readiness.push && m.readiness.push.state === "ok");
    const curPreset = AP().presetOf(m.cells, { push });
    const reset = alOverrides(m, view) ? ui.button(m.inOrg || view === "member" ? "Reset to team defaults" : "Reset to defaults", { kind: "secondary", size: "s", attrs: `data-al-reset data-al-key="${esc(ftKey)}:reset"` }) : "";
    const presets = AP().PRESETS.map((p) =>
      `<button type="button" class="sal-preset-btn" data-sal-preset="${p.key}" data-al-key="${esc(`${ftKey}:pre:${p.key}`)}" aria-pressed="${curPreset === p.key}" data-ui>${esc(p.label)}</button>`
    ).join("");
    return `<div class="sg-acc-item sal-ft" data-al-finetune="${esc(ftKey)}" data-open="${isOpen}">` +
      `<button type="button" class="sal-ft-sum" data-al-ft-toggle="${esc(ftKey)}" data-al-key="${esc(`${ftKey}:ft`)}" aria-expanded="${isOpen}" aria-controls="sal-ft-p-${esc(ftId)}">` +
        `<span class="sal-ft-sum-l">${ui.icon("settings")}<span data-ui>Fine-tune by channel &amp; category</span></span>` +
        `${ui.icon("chev", "sal-ft-chev")}` +
      `</button>` +
      `<div class="sg-acc-panel" id="sal-ft-p-${esc(ftId)}"${isOpen ? "" : " inert"}><div class="sg-acc-inner"><div class="sal-ft-body">` +
        `<div class="sal-ft-top"><div class="sal-presets" role="group" aria-label="Quick presets">${presets}</div><span class="sal-ft-reset" data-sal-ft-reset>${reset}</span></div>` +
        alMatrix(m, view) +
      `</div></div></div>` +
    `</div>`;
  };

  /* Channel cards row for My alerts (and Member editor) */
  const salChSig = (m, view) => {
    const r = m.readiness || { email: { state: "ok", address: "" }, sms: { state: "none", masked: "" }, push: { state: "none", count: 0 } };
    const isMe = view === "me";
    const emailOn = alChActive(m, "email", view);
    const emailVar = (isMe && chLocked("email") && !emailOn) ? "pro" : r.email.state === "suppressed" ? (isMe ? "sup-me" : "sup") : "ok";
    const smsVar = (isMe && chLocked("sms") && r.sms.state !== "ok") ? "pro" : r.sms.state === "none" ? (isMe ? "none-me" : "none") : r.sms.state === "opted_out" ? (isMe ? "opt-me" : "opt") : (isMe ? "ok-me" : "ok");
    const pushVar = showPushFor(m) ? (isMe ? "push-me" : "push") : "nopush";
    return `${emailVar}|${smsVar}|${pushVar}`;
  };
  const salChannels = (m, view, memId) => {
    const r = m.readiness || { email: { state: "ok", address: "" }, sms: { state: "none", masked: "" }, push: { state: "none", count: 0 } };
    const isMe = view === "me";
    const scopeAttr = memId ? `data-sal-mem-id="${esc(memId)}"` : "";
    const kPref = memId ? `mem:${memId}` : view;
    const emailOn = alChActive(m, "email", view);
    const smsOn = alChActive(m, "sms", view);
    const pushOn = alChActive(m, "push", view);
    const emailAddr = (isMe && SG.account && SG.account.email) || r.email.address || (isMe && m.mode === "demo" ? "nadia.ferrante@larkspur.example" : "Account email");

    /* 1. In-app */
    const inAppCard = `<div class="sal-ch-card is-on" data-on="true" data-sal-ch-card="in_app">` +
      `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>In-app</span></span>` +
      `<span class="sal-ch-state" data-ui>${ui.icon("check")}Always on</span></div>` +
      `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Alerts inbox &amp; live banners</span></div>` +
    `</div>`;

    /* 2. Email */
    let emailCard;
    if (isMe && chLocked("email") && !emailOn) {
      emailCard = `<button type="button" class="sal-ch-card" data-on="false" data-al-upgrade="alerts_email" data-al-key="${esc(kPref)}:ch:email:up">` +
        `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Email</span></span>` +
        `<span class="sal-ch-state" data-ui>${ui.icon("lock")}Pro</span></div>` +
        `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Upgrade for email alerts</span></div>` +
      `</button>`;
    } else if (r.email.state === "suppressed") {
      emailCard = isMe
        ? `<button type="button" class="sal-ch-card" data-state="blocked" data-al-resub data-al-key="${esc(kPref)}:ch:email:resub">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Email</span></span>` +
            `<span class="sal-ch-state" data-ui>Unsubscribed</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Click to resubscribe</span></div>` +
          `</button>`
        : `<div class="sal-ch-card" data-state="blocked">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Email</span></span>` +
            `<span class="sal-ch-state" data-ui>Suppressed</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>${esc(emailAddr)}</span></div>` +
          `</div>`;
    } else {
      emailCard = `<button type="button" class="sal-ch-card${emailOn ? " is-on" : ""}" data-on="${emailOn}" data-sal-ch="email" ${scopeAttr} data-al-key="${esc(kPref)}:ch:email" aria-pressed="${emailOn}">` +
        `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Email</span></span>` +
        `<span class="sal-ch-state" data-ui>${emailOn ? "On" : "Off"}</span></div>` +
        `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>${esc(emailAddr)}</span></div>` +
      `</button>`;
    }

    /* 3. Text (SMS) */
    let smsCard;
    if (isMe && chLocked("sms") && r.sms.state !== "ok") {
      smsCard = `<button type="button" class="sal-ch-card" data-on="false" data-al-upgrade="alerts_sms" data-al-key="${esc(kPref)}:ch:sms:up">` +
        `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></span>` +
        `<span class="sal-ch-state" data-ui>${ui.icon("lock")}Pro</span></div>` +
        `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Upgrade for text alerts</span></div>` +
      `</button>`;
    } else if (r.sms.state === "none") {
      smsCard = isMe
        ? `<button type="button" class="sal-ch-card" data-on="false" data-al-phone data-al-key="${esc(kPref)}:ch:sms:add">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></span>` +
            `<span class="sal-ch-state" data-ui>Off</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Verify phone number</span></div>` +
          `</button>`
        : `<div class="sal-ch-card" data-on="false">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></span>` +
            `<span class="sal-ch-state" data-ui>No phone</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Not verified</span></div>` +
          `</div>`;
    } else if (r.sms.state === "opted_out") {
      smsCard = isMe
        ? `<button type="button" class="sal-ch-card" data-state="blocked" data-al-phone data-al-key="${esc(kPref)}:ch:sms:opt">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></span>` +
            `<span class="sal-ch-state" data-ui>Opted out</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Re-enable text alerts</span></div>` +
          `</button>`
        : `<div class="sal-ch-card" data-state="blocked">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></span>` +
            `<span class="sal-ch-state" data-ui>Opted out</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>STOP received</span></div>` +
          `</div>`;
    } else {
      smsCard = `<div class="sal-ch-card${smsOn ? " is-on" : ""}" data-on="${smsOn}">` +
        `<div class="sal-ch-top">` +
          `<button type="button" class="sal-ch-name sal-ch-btn" data-sal-ch="sms" ${scopeAttr} data-al-key="${esc(kPref)}:ch:sms" aria-pressed="${smsOn}"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Text (SMS)</span></button>` +
          `<span class="sal-ch-state" data-ui>${smsOn ? "On" : "Off"}</span>` +
        `</div>` +
        `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>${esc(r.sms.masked || "Verified")}</span>` +
          (isMe ? `<button type="button" class="sal-ch-manage" data-al-phone data-al-key="${esc(kPref)}:ch:sms:mgr" data-ui>Manage</button>` : "") +
        `</div>` +
      `</div>`;
    }

    /* 4. Push (only shown if native/device registered/supported) */
    let pushCard = "";
    if (showPushFor(m)) {
      const cnt = r.push.count || 0;
      pushCard = isMe
        ? `<button type="button" class="sal-ch-card${pushOn ? " is-on" : ""}" data-on="${pushOn}" data-sal-ch-card="push" data-al-push data-al-key="${esc(kPref)}:ch:push">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Push</span></span>` +
            `<span class="sal-ch-state" data-ui>${cnt > 0 ? (cnt === 1 ? "1 device" : `${cnt} devices`) : "Enable"}</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>Mobile &amp; browser push</span></div>` +
          `</button>`
        : `<div class="sal-ch-card${pushOn ? " is-on" : ""}" data-on="${pushOn}" data-sal-ch-card="push">` +
            `<div class="sal-ch-top"><span class="sal-ch-name"><span class="sal-ch-dot" aria-hidden="true"></span><span data-ui>Push</span></span>` +
            `<span class="sal-ch-state" data-ui>${cnt > 0 ? `${cnt} ${cnt === 1 ? "device" : "devices"}` : "Off"}</span></div>` +
            `<div class="sal-ch-sub"><span class="sal-ch-addr" data-ui>App notifications</span></div>` +
          `</div>`;
    }

    return `<div class="sal-ch-block" data-sal-ch-sig="${esc(salChSig(m, view))}"><div class="sal-ch-head"><span class="sal-ch-label" data-ui>Channels</span></div>` +
      `<div class="sal-ch-grid">${inAppCard}${emailCard}${smsCard}${pushCard}</div></div>`;
  };

  /* Unified Daily summary + Quiet hours rows (persistent .sg-acc-panel containers so toggles spring smoothly) */
  const salSchedControlsHtml = (m, view) => {
    const s = m.schedule, fixed = !editableBy(view, s), k = (x) => `${view}:${x}`;
    const freqCtl = salSelect(AP().FREQUENCIES, s.frequency, "Summary frequency", `data-al-freq data-al-key="${esc(k("freq"))}"`, fixed);
    const dayCtl = s.frequency === "weekly" ? salSelect(AP().WEEKDAYS, s.weekday, "Summary day", `data-al-weekday data-al-key="${esc(k("weekday"))}"`, fixed) : "";
    const timeCtls = s.frequency === "hourly" ? "" : s.frequency === "twice_daily"
      ? salSelect(timeOpts(SUMMARY_TIMES, s.times[0] || "07:30"), s.times[0] || "07:30", "First summary time", `data-al-time="0" data-al-key="${esc(k("t0"))}"`, fixed) +
        `<span class="sal-inline-sep" data-ui>&amp;</span>` +
        salSelect(timeOpts(SUMMARY_TIMES, s.times[1] || "17:30"), s.times[1] || "17:30", "Second summary time", `data-al-time="1" data-al-key="${esc(k("t1"))}"`, fixed) +
        `<span class="sal-tz" data-ui>Central</span>`
      : salSelect(timeOpts(SUMMARY_TIMES, s.times[0] || "17:30"), s.times[0] || "17:30", "Summary time", `data-al-time="0" data-al-key="${esc(k("t0"))}"`, fixed) +
        `<span class="sal-tz" data-ui>Central</span>`;
    return freqCtl + dayCtl + timeCtls;
  };
  const salScheduleRows = (m, view) => {
    const s = m.schedule, fixed = !editableBy(view, s), k = (x) => `${view}:${x}`;
    const sumOn = view === "me" ? summaryEnabled() : true;
    const sumSub = schedLabel(s, sumOn);
    const pvBtn = view === "me" && digestPv === "ok" ? ui.button("Preview", { kind: "quiet", size: "s", attrs: 'data-ob="digest-preview"' }) : "";
    const sumToggle = view === "me"
      ? ui.switch({ aria: "Daily summary", on: sumOn, manual: true, disabled: fixed || digestState === "saving", attrs: `data-sal-summary-toggle data-al-key="${esc(k("sum"))}"` })
      : "";
    const q = s.quiet_hours;
    const quietSub = q.enabled ? `${fmtClock(q.start)} to ${fmtClock(q.end)}` : "Off";

    return `<div class="sal-sched-row sg-acc-item sg-acc-item--plain" data-al-sched data-open="${sumOn}">` +
      `<div class="sal-sched-main">` +
        `<span class="sal-ico" aria-hidden="true">${ui.icon("clock")}</span>` +
        `<div class="sal-rule-text">` +
          `<span class="sal-rule-title" data-ui>Daily summary</span>` +
          `<span class="sal-rule-sub" data-sal-sum-sub data-ui>${esc(sumSub)}</span>` +
        `</div>` +
        `<div class="sal-sched-acts">${pvBtn}${sumToggle}</div>` +
      `</div>` +
      `<div class="sg-acc-panel"${sumOn ? "" : " inert"}><div class="sg-acc-inner">` +
        `<div class="sal-inline-controls sal-sched-grid" data-sal-sched-controls data-freq="${esc(s.frequency)}">${salSchedControlsHtml(m, view)}</div>` +
      `</div></div>` +
    `</div>` +
    `<div class="sal-sched-row sg-acc-item sg-acc-item--plain" data-al-quiet-row data-open="${!!q.enabled}">` +
      `<div class="sal-sched-main">` +
        `<span class="sal-ico" aria-hidden="true">${ui.icon("bell")}</span>` +
        `<div class="sal-rule-text">` +
          `<span class="sal-rule-title" data-ui>Quiet hours</span>` +
          `<span class="sal-rule-sub" data-sal-quiet-sub data-ui>${esc(quietSub)}</span>` +
        `</div>` +
        `<div class="sal-sched-acts">${ui.switch({ aria: "Quiet hours", on: !!q.enabled, manual: true, disabled: fixed, attrs: `data-al-quiet data-al-key="${esc(k("quiet"))}"` })}</div>` +
      `</div>` +
      `<div class="sg-acc-panel"${q.enabled ? "" : " inert"}><div class="sg-acc-inner">` +
        `<div class="sal-inline-controls sal-quiet-grid" data-sal-quiet-controls>` +
          salSelect(timeOpts(QUIET_TIMES, q.start), q.start, "Quiet hours start", `data-al-qstart data-al-key="${esc(k("qs"))}"`, fixed) +
          `<span class="sal-inline-sep" data-ui>to</span>` +
          salSelect(timeOpts(QUIET_TIMES, q.end), q.end, "Quiet hours end", `data-al-qend data-al-key="${esc(k("qe"))}"`, fixed) +
        `</div>` +
      `</div></div>` +
    `</div>`;
  };

  /* Watch-list overrides (Section 3 of My alerts) */
  const salWatchListsSection = () => {
    if (!can("watch_lists")) return "";
    const C = college();
    const all = C ? C.lists() : [];
    const own = all.filter((l) => l.mine);
    const shown = own.length ? own : (!acctOn() ? all.slice(0, 6) : []);
    if (!shown.length) return "";
    const canEdit = SG.canWrite();
    let totalMuted = 0;
    const rows = shown.map((l) => {
      const lvl = listLevel(C, l.id);
      const billCnt = Array.isArray(l.keys) ? l.keys.length : 0;
      const mutedCnt = Array.isArray(l.mute) ? l.mute.length : 0;
      totalMuted += mutedCnt;
      const meta = [billCnt ? `${billCnt} ${billCnt === 1 ? "bill" : "bills"}` : "", mutedCnt ? `${mutedCnt} muted` : ""].filter(Boolean).join(" · ");
      const opts = [
        { value: "All", label: "All updates" },
        { value: "Major", label: "Major only" },
        { value: "Off", label: "Muted" },
      ];
      const ctl = canEdit
        ? `<div class="sg-seg sg-seg--tri sg-seg--wl sal-tri sal-tri--wl" role="group" data-seg-id="${esc(`wl:${l.id}`)}" aria-label="${esc(`Alerts for ${l.name}`)}">` +
            `<span class="sg-seg-thumb" aria-hidden="true"></span>` +
            opts.map((o) => `<button type="button" class="sal-tri-btn" data-sal-wl="${esc(l.id)}" data-val="${o.value}" data-al-key="wl:${esc(l.id)}:${o.value}" aria-pressed="${lvl === o.value}" data-ui>${esc(o.label)}</button>`).join("") +
          `</div>`
        : `<span class="sal-sum-chip" data-ui>${esc(lvl === "All" ? "All updates" : lvl === "Off" ? "Muted" : "Major only")}</span>`;
      return `<div class="sal-wl-row" data-ob-list="${esc(l.id)}">` +
        `<div class="sal-wl-meta"><span class="sal-wl-name"${tag(l.src)}>${esc(l.name)}</span>` +
        (meta ? `<span class="sal-wl-sub" data-ob-list-note data-ui>${esc(meta)}</span>` : "") + `</div>` +
        ctl +
      `</div>`;
    }).join("");
    const mutedFoot = totalMuted > 0
      ? `<div class="sal-muted-foot"><span data-ui>${totalMuted} muted ${totalMuted === 1 ? "bill" : "bills"} across your watch lists</span><a class="sal-muted-link" href="#/lists" data-ui>Review muted bills</a></div>`
      : "";
    return `<section class="sal-sec" aria-labelledby="sal-wl-h">` +
      `<div class="sal-sec-head"><h3 class="sal-sec-title" id="sal-wl-h" data-ui>Watch-list overrides</h3><span class="sal-sec-count" data-ui>${shown.length}</span></div>` +
      `<div class="sal-card">${rows}${mutedFoot}</div>` +
    `</section>`;
  };

  /* Quiet signed-in utility links (no duplicate Delivery schedule card) */
  const salUtilityLinks = () => {
    if (!acctOn()) return "";
    const W = SG.workspace, admin = !!(W && W.isOrg() && W.canAdmin());
    const n = db(() => SG.inbox.unread(), 0);
    return `<div class="sal-util-links">` +
      (can("alerts") ? `<a class="sal-util-link" href="#/alerts" data-ob-inbox data-ui>${ui.icon("list")}<span>Alerts inbox${n ? ` (${n} new)` : ""}</span></a>` : "") +
      `<button type="button" class="sal-util-link" data-ob="mail-log" data-ui>${ui.icon("doc")}<span>Delivery log</span></button>` +
      (admin ? `<button type="button" class="sal-util-link" data-ob="audit-log" data-ui>${ui.icon("clock")}<span>Activity log</span></button>` : "") +
      (admin ? `<button type="button" class="sal-util-link" data-ob="org-export" data-ui>${ui.icon("download")}<span>Export everything</span></button>` : "") +
    `</div>`;
  };

  const salUtilSig = () => {
    const on = acctOn();
    const W = SG.workspace, admin = !!(on && W && W.isOrg() && W.canAdmin());
    return `${on ? 1 : 0}:${admin ? 1 : 0}:${can("alerts") ? 1 : 0}`;
  };
  const salUtilSlot = () => {
    const syncNote = acctOn() && syncLine() ? `<p class="st-note" data-ob-sync data-ui>${esc(syncLine())}</p>` : `<p class="st-note" data-ob-sync data-ui hidden></p>`;
    return `<div data-sal-util-slot data-sal-util-sig="${esc(salUtilSig())}">${salUtilityLinks()}${syncNote}</div>`;
  };

  /* Tab 1: My alerts */
  const salMyAlerts = () => {
    const C = al && al.me;
    if (!C || !C.model) return `<p class="st-note" data-al-loading data-ui>${C && C.state === "loading" ? "Loading alerts" : "Alerts did not load."}</p>`;
    const m = C.model;
    const cvPrefs = SG.lane && SG.lane.coverage && typeof SG.lane.coverage.prefs === "function"
      ? SG.lane.coverage.prefs()
      : { live_alerts_enabled: true, auto_cover_tracked: true, topic_alerts_enabled: true };
    return `<div class="sal-stack" data-al-view="me"${C.busy ? ' aria-busy="true"' : ""}>` +
      alErr(C) +
      `<section class="sal-sec" aria-labelledby="sal-where-h">` +
        `<div class="sal-sec-head"><h3 class="sal-sec-title" id="sal-where-h" data-ui>Where alerts go</h3></div>` +
        `<div class="sal-card">${salChannels(m, "me")}${salScheduleRows(m, "me")}</div>` +
      `</section>` +
      `<section class="sal-sec" aria-labelledby="sal-what-h">` +
        `<div class="sal-sec-head"><h3 class="sal-sec-title" id="sal-what-h" data-ui>What notifies you</h3></div>` +
        `<div class="sal-card">${salLiveRow("me", cvPrefs)}${salPolicyRows(m, "me")}${salFinetune(m, "me")}</div>` +
      `</section>` +
      salWatchListsSection() +
      salUtilSlot() +
    `</div>`;
  };

  /* Summary chips for a policy (used in Team defaults card and each Team Roster row) */
  const salPolicySummaryChips = (m, livePrefs) => {
    const chips = [];
    if (livePrefs && livePrefs.live_alerts_enabled) chips.push({ label: "Live", cls: "sal-sum-chip--live" });
    if (m && m.cells) {
      const la = alRowMode(m, ["watchlist_additions"]);
      const tb = alRowMode(m, ["bill_moves", "amendments", "agendas", "hearings", "documents"]);
      const nb = alRowMode(m, ["new_bills"]);
      if (la !== "off") chips.push({ label: "List adds" });
      if (tb !== "off") chips.push({ label: "Bill updates" });
      if (nb !== "off") chips.push({ label: nb === "immediate" ? "All new bills (Instant)" : "All new bills", cls: "sal-sum-chip--all" });
      chips.push({ label: schedChip(m.schedule) });
    }
    return chips;
  };

  /* Tab 2 Top Card: Team defaults (persistent .sg-acc-panel so open/close both spring smoothly) */
  const salDefaultsChipsHtml = (m) => {
    if (!m) return "";
    const chips = [
      { label: schedChip(m.schedule) },
      { label: `List adds: ${alRowMode(m, ["watchlist_additions"]) === "immediate" ? "Instant" : alRowMode(m, ["watchlist_additions"]) === "digest" ? "Summary" : "Off"}` },
      { label: `Bill updates: ${alRowMode(m, ["bill_moves", "amendments", "agendas", "hearings", "documents"]) === "immediate" ? "Instant" : alRowMode(m, ["bill_moves", "amendments", "agendas", "hearings", "documents"]) === "digest" ? "Summary" : "Off"}` },
      { label: `Topics: ${alRowMode(m, ["topics"]) === "immediate" ? "Instant" : alRowMode(m, ["topics"]) === "digest" ? "Summary" : "Off"}` },
      { label: `New bills: ${alRowMode(m, ["new_bills"]) === "immediate" ? "Instant" : alRowMode(m, ["new_bills"]) === "digest" ? "Summary" : "Off"}` },
    ];
    return chips.map((c) => `<span class="sal-sum-chip" data-ui>${esc(c.label)}</span>`).join("");
  };
  const salDefaultsEditorHtml = (C, m) =>
    m
      ? `<div class="sal-defaults-editor" data-al-view="org"${C && C.busy ? ' aria-busy="true"' : ""}>` +
          alErr(C) +
          salScheduleRows(m, "org") +
          salPolicyRows(m, "org") +
          salFinetune(m, "org") +
        `</div>`
      : `<div class="sal-defaults-editor" data-sal-defaults-loading><p class="st-note sal-defaults-load" data-ui>Loading team defaults</p></div>`;
  const salTeamDefaultsCard = () => {
    const C = AP().client("org");
    const m = C && C.model;
    const open = !!(al && al.editOrg);
    const chipsHtml = salDefaultsChipsHtml(m);
    return `<section class="sal-sec" aria-labelledby="sal-defaults-h">` +
      `<div class="sal-card sg-acc-item" data-sal-defaults-card data-open="${open}">` +
        `<div class="sal-defaults-head">` +
          `<div class="sal-defaults-info">` +
            `<h3 class="sal-defaults-title" id="sal-defaults-h" data-ui>Team defaults</h3>` +
            `<div class="sal-defaults-chips" data-sal-defaults-chips${chipsHtml ? "" : " hidden"}>${chipsHtml}</div>` +
          `</div>` +
          ui.button(open ? "Done" : "Edit team defaults", { kind: open ? "primary" : "secondary", size: "s", attrs: `data-sal-edit-org data-al-key="org:toggle" aria-expanded="${open}"` }) +
        `</div>` +
        `<div class="sg-acc-panel"${open ? "" : " inert"}><div class="sg-acc-inner" data-sal-defaults-inner>${open ? salDefaultsEditorHtml(C, m) : ""}</div></div>` +
      `</div>` +
    `</section>`;
  };

  /* Member inline editor inside Team Roster */
  const salMemberEditor = (m) => {
    const C = AP().memberClient(m.id);
    const livePrefs = AP().memberLivePrefs(m.id);
    if (!C || !C.model) {
      return `<div class="sal-mem-editor" data-al-view="member" data-sal-mem-id="${esc(m.id)}"><p class="st-note" data-ui>${C && C.state === "loading" ? "Loading member notifications" : "Could not load member notifications."}</p></div>`;
    }
    const mod = C.model;
    const liveErr = al && al.memLiveErr && al.memLiveErr[m.id] ? al.memLiveErr[m.id] : "";
    return `<div class="sal-mem-editor" data-al-view="member" data-sal-mem-id="${esc(m.id)}"${C.busy ? ' aria-busy="true"' : ""}>` +
      alErr(C) +
      `<p class="st-al-err" data-sal-live-err role="alert" data-ui${liveErr ? "" : " hidden"}>${esc(liveErr)}</p>` +
      `<div class="sal-mem-ed-card">` +
        salChannels(mod, "member", m.id) +
        salLiveRow("member", livePrefs, m.id) +
        salPolicyRows(mod, "member", m.id) +
        salFinetune(mod, "member", m.id) +
      `</div>` +
    `</div>`;
  };

  /* Filtered roster members + summary strip helpers */
  const salFilteredMembers = () => {
    const list = (al && al.members && al.members.members) || [];
    const q = (al && al.q ? al.q : "").trim().toLowerCase();
    const roleFilter = (al && al.roleFilter) || "all";
    return list.filter((m) => {
      if (roleFilter === "admins" && m.role !== "Admin") return false;
      if (roleFilter === "leaders" && m.role !== "Team Leader") return false;
      if (!q) return true;
      const hay = `${m.name} ${m.email} ${m.role} ${(m.watchLists || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  };
  const salMemberStripsHtml = (m) => {
    const client = AP().memberClient(m.id);
    const model = (client && client.model) || (m.resolved ? { cells: m.resolved.rules, schedule: m.resolved.digest_schedule, readiness: null } : null);
    const livePrefs = AP().memberLivePrefs(m.id) || m.live;
    const inAppState = model ? (AP().CATEGORIES.some((c) => model.cells[c.key] && model.cells[c.key].in_app.cadence !== "off") ? "active" : "off") : (m.channels.in_app && m.channels.in_app.active ? "active" : "off");
    const emailState = m.channels.email.blocked ? "blocked"
      : model ? (alChActive(model, "email", "member") ? "active" : "off")
      : (m.channels.email.active ? "active" : "off");
    const smsState = m.channels.sms.blocked ? "blocked"
      : model ? (alChActive(model, "sms", "member") ? "active" : "off")
      : (m.channels.sms.active ? "active" : "off");
    const chPill = (label, st) => `<span class="sal-ch-pill" data-state="${st}"><span class="sal-ch-pill-dot" aria-hidden="true"></span><span data-ui>${esc(label)}</span></span>`;
    const sumChips = model
      ? salPolicySummaryChips(model, livePrefs)
      : [
          ...(livePrefs && livePrefs.live_alerts_enabled ? [{ label: "Live", cls: "sal-sum-chip--live" }] : []),
          ...(m.summary && Array.isArray(m.summary.chips) ? m.summary.chips.map((x) => ({ label: x })) : [{ label: "List adds" }, { label: "Bill updates" }, { label: "Daily 5:30 PM" }]),
        ];
    return `<div class="sal-ch-pills" aria-label="Active channels">${chPill("In-app", inAppState)}${chPill("Email", emailState)}${chPill("Text", smsState)}</div>` +
      `<div class="sal-sum-chips" aria-label="Notification summary">${sumChips.map((c) => `<span class="sal-sum-chip${c.cls ? " " + c.cls : ""}" data-ui>${esc(c.label)}</span>`).join("")}</div>`;
  };

  /* Roster member rows (every row keeps a persistent .sg-acc-panel > .sg-acc-inner) */
  const salRosterRows = () => {
    const list = (al && al.members && al.members.members) || [];
    const rows = salFilteredMembers();
    if (!rows.length) {
      return `<li class="sal-roster-empty" data-ui>${list.length ? "No matching teammates" : al && al.members ? "No teammates found" : "Loading team"}</li>`;
    }
    return rows.map((m) => {
      const open = !!(al && al.member === m.id);
      const wls = Array.isArray(m.watchLists) && m.watchLists.length
        ? `<div class="sal-mem-wls">${m.watchLists.map((w) => `<span class="sal-wl-chip">${ui.icon("list")}<span data-ui>${esc(w)}</span></span>`).join("")}</div>`
        : "";
      return `<li class="sal-roster-item sg-acc-item" data-sal-member="${esc(m.id)}" data-open="${open}">` +
        `<div class="sal-mem-row">` +
          ui.initials({ id: m.id, name: m.name, initials: m.initials, src: m.src }, { size: "md" }) +
          `<div class="sal-mem-main">` +
            `<div class="sal-mem-top">` +
              `<span class="sal-mem-name"${tag(m.src)}>${esc(m.name)}</span>` +
              (m.me ? `<span class="tm-you" data-ui>You</span>` : "") +
              `<span class="sal-role-tag" data-role="${esc(m.role)}" data-ui>${esc(m.role)}</span>` +
              (m.email ? `<span class="sal-mem-email" data-ui>${esc(m.email)}</span>` : "") +
            `</div>` +
            wls +
            `<div class="sal-mem-strips" data-sal-mem-strips>${salMemberStripsHtml(m)}</div>` +
          `</div>` +
          `<div class="sal-mem-act">` +
            ui.button(open ? "Done" : "Edit", { kind: open ? "primary" : "secondary", size: "s", attrs: `data-sal-mem-edit="${esc(m.id)}" data-al-key="team:edit:${esc(m.id)}" aria-expanded="${open}"` }) +
          `</div>` +
        `</div>` +
        `<div class="sg-acc-panel"${open ? "" : " inert"}><div class="sg-acc-inner" data-sal-mem-inner>${open ? salMemberEditor(m) : ""}</div></div>` +
      `</li>`;
    }).join("");
  };

  /* Tab 2: Team notifications */
  const salTeamNotifications = () => {
    const total = ((al && al.members && al.members.members) || []).length;
    const role = (al && al.roleFilter) || "all";
    const roles = [
      { value: "all", label: "All" },
      { value: "admins", label: "Admins" },
      { value: "leaders", label: "Team Leaders" },
    ];
    return `<div class="sal-stack" data-al-view="team">` +
      salTeamDefaultsCard() +
      `<section class="sal-sec" aria-labelledby="sal-roster-h">` +
        `<div class="sal-sec-head">` +
          `<h3 class="sal-sec-title" id="sal-roster-h" data-ui>Who gets what</h3>` +
          `<span class="sal-sec-count" data-sal-roster-count data-ui${total ? "" : " hidden"}>${total ? `${total} ${total === 1 ? "member" : "members"}` : ""}</span>` +
        `</div>` +
        `<div class="sal-roster-bar">` +
          `<label class="sal-search-wrap">${ui.icon("search")}<input type="search" class="sal-search-input" data-al-search data-al-key="team:search" placeholder="Filter team..." aria-label="Filter team" autocomplete="off" value="${esc((al && al.q) || "")}"></label>` +
          `<div class="sg-seg sg-seg--tri sal-role-pills" role="group" data-seg-id="sal-role-filter" aria-label="Filter by role">` +
            `<span class="sg-seg-thumb" aria-hidden="true"></span>` +
            roles.map((r) => `<button type="button" class="sal-role-pill" data-sal-role="${r.value}" data-al-key="team:role:${r.value}" aria-pressed="${role === r.value}" data-ui>${esc(r.label)}</button>`).join("") +
          `</div>` +
        `</div>` +
        `<div class="sal-card"><ul class="sal-roster-list" data-al-ml aria-label="Team notifications">${salRosterRows()}</ul></div>` +
      `</section>` +
    `</div>`;
  };

  const alTabsHtml = (tab) =>
    `<div class="st-al-tabs"><div class="sg-seg sg-seg--tabs st-al-seg" role="tablist" data-tabs data-seg-id="st-al-tabs" aria-label="Alert settings">` +
      `<span class="sg-seg-thumb" aria-hidden="true"></span>` +
      AL_TABS.map((x) => `<button type="button" class="st-al-tab" role="tab" id="st-al-tab-${x.value}" data-tab="${x.value}" data-al-tab="${x.value}" data-al-key="tab:${x.value}"` +
        ` aria-selected="${x.value === tab}" aria-controls="st-al-panel" tabindex="${x.value === tab ? 0 : -1}" data-ui>${esc(x.label)}</button>`).join("") +
    `</div>${alDemo() ? `<div class="st-al-tabs-end">${ui.flag("demo")}</div>` : ""}</div>`;
  const alRoot = () => {
    if (!al || !SG.alertPolicy) return "";
    const tab = alTabNow();
    const tabs = alCanOrg() ? alTabsHtml(tab) : "";
    const panel = tab === "team" ? salTeamNotifications() : salMyAlerts();
    return tabs + (tabs ? `<div class="st-al-panel" id="st-al-panel" role="tabpanel" aria-labelledby="st-al-tab-${tab}">${panel}</div>` : panel);
  };
  const smsStatus = sms => sms.state === "opted_out" ? ["blocked", "Text", "SMS opted out (STOP)"] : sms.state === "ok" ? ["ok", "Text", sms.masked ? `Verified · ${sms.masked}` : "Verified"] : ["blocked", "Text", "No phone verified"];
  const listRows = () => "";
  const SYNC_LINE = {
    offline: "No connection.",
    unavailable: "Your account could not be reached.",
    error: "Your account could not be reached.",
  };
  /* in an organization (core/workspace.js): a plain line when something did not save, or what a viewer can do */
  const wsLine = () => {
    if (db(() => SG.sync.status().code, "") === "deleted") return "The watch list was deleted. Your changes weren’t saved.";
    const W = SG.workspace;
    if (!W || !W.isOrg()) return "";
    const s = W.status(), sy = db(() => SG.sync.status().state, "");
    if (s.message && /^(error|offline|refused|conflict)$/.test(s.state)) return s.message;
    if (sy === "refused") return `Your role in ${W.orgName()} (${W.role()}) cannot change watch lists, so the list was put back.`;
    if (SYNC_LINE[sy]) return SYNC_LINE[sy];
    return W.canWrite() ? "" : `Your role is ${W.role()}. You can read everything and set your own alerts.`;
  };
  const syncLine = () => wsLine() || SYNC_LINE[db(() => SG.sync.status().state, "")] || "";
  /* ---------- Email sent: the platform's send log (who, what, when, and whether it went). An organization's admins
     see everything sent for the organization; everyone else sees what was sent for them (platform org mail) ---------- */
  const MAIL_KIND = { amend_now: "Amendment alert", amend_digest: "Amendment digest", feedback_request: "Feedback request", feedback_nudge: "Reminder", weekly_report: "Weekly report", agenda_now: "Agenda alert", evening_digest: "Evening digest" };
  const MAIL_STATUS = { sent: "Sent", dry_run: "Test mode", killed: "Not sent, email off", held: "Not sent, not on the test list", suppressed: "Not sent, unsubscribed", failed: "Failed", pending: "Sending" };
  const MAIL_MODE = { live: "", dry_run: "Test mode · log only", killed: "Email delivery off" };
  const mailWhen = (iso) => { try { return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }); } catch (e) { return ""; } };
  const mailLog = (b) => {
    const rows = (b && Array.isArray(b.rows)) ? b.rows : [];
    const mode = b && MAIL_MODE[b.mode] ? `<p class="ob-line" data-ui>${esc(MAIL_MODE[b.mode])}</p>` : "";
    if (!rows.length) return `${mode}<p class="ob-line" data-ui>Nothing yet.</p>`;
    return `${mode}<ul class="ob-mlog" data-ui>` + rows.map((r) =>
      `<li class="ob-mlog-r"><span class="ob-mlog-s">${esc(r.subject || MAIL_KIND[r.kind] || "Email")}</span>` +
      /* the kind and when on one line, the address on its own: a long address never leaves a "·" at a line's end */
      `<span class="ob-mlog-m">${esc([MAIL_KIND[r.kind] || "Email", mailWhen(r.sent_at || r.at)].filter(Boolean).join(" \u00b7 "))}</span>` +
      (r.to ? `<span class="ob-mlog-m">${esc(`to ${r.to}`)}</span>` : "") +
      `<span class="ob-mlog-st ob-mlog-st--${esc(r.status === "sent" ? "ok" : r.status === "failed" ? "bad" : "quiet")}">${esc(MAIL_STATUS[r.status] || r.status)}</span></li>`).join("") + `</ul>`;
  };

  /* ---------- Activity log: the organization's audit log (platform /org/audit), for its admins. Who did what and when;
     the log names what changed, never what was written ---------- */
  const AUDIT = {
    "bill.set": "Set a bill's position or status", "bill.delete": "Cleared a bill's position or status",
    "note.set": "Saved a note", "note.delete": "Deleted a note",
    "list.set": "Saved a watch list", "list.delete": "Deleted a watch list",
    "list.alerts.set": "Changed a watch list's alerts", "list.settings.set": "Changed a watch list's settings",
    "branding.set": "Changed report branding", "branding.delete": "Removed report branding",
    "saved_report.set": "Saved a report", "saved_report.delete": "Deleted a saved report",
    "feedback_request.set": "Saved a feedback request", "feedback_request.delete": "Deleted a feedback request",
    "feedback_position.set": "Set a feedback position", "feedback_position.delete": "Cleared a feedback position",
    "expert.set": "Saved an expert", "expert.delete": "Removed an expert",
    "alert_routing.set": "Changed alert routing", "alert_routing.delete": "Removed alert routing",
    "alert_level.set": "Changed someone's alert level", "workspace.import": "Imported a workspace",
    "review.send": "Sent a bill for review", "review.revoke": "Withdrew a review link",
    "report.create": "Started a report", "report.edit": "Edited a report",
    "report.approve": "Approved a report", "report.reopen": "Reopened a report",
    "report.export": "Downloaded a report", "report_template.set": "Uploaded the report template",
    "report_template.delete": "Removed the report template",
    "desk.config.set": "Changed the review desk setup", "desk.sections.set": "Changed review desk sections",
    "desk.lane.set": "Moved a bill on the review desk", "desk.review.set": "Saved a review",
    "desk.position.set": "Set a review desk position", "desk.referral.set": "Referred a bill to a section",
    "desk.annotation.add": "Added a bill text note", "desk.annotation.delete": "Removed a bill text note",
    "member.added": "Member added", "member.role_changed": "Member's role changed", "member.removed": "Member removed",
    "invitation.created": "Invitation sent", "invitation.accepted": "Invitation accepted", "invitation.revoked": "Invitation withdrawn",
    "org.settings.ai_updated": "Changed AI controls", "org.export": "Exported everything", "audit.export": "Downloaded the activity log", "org.deleted": "Organization deleted",
  };
  const auditWho = (e) => e.actor_name || (e.actor_id === "clerk" ? "Sign-in service" : /^staff:/.test(e.actor_id || "") ? "StateGov staff" : "A former member");
  const auditLog = (b) => {
    const rows = (b && Array.isArray(b.events)) ? b.events : [];
    const csv = ui.button("Download as CSV", { kind: "secondary", size: "s", attrs: "data-ob-audit-csv" });
    if (!rows.length) return `<p class="ob-line" data-ui>Nothing yet.</p>`;
    return `<ul class="ob-mlog" data-ui>` + rows.map((e) =>
      `<li class="ob-mlog-r"><span class="ob-mlog-s">${esc(AUDIT[e.action] || e.action)}</span>` +
      `<span class="ob-mlog-m">${esc([auditWho(e), e.object_id, mailWhen(e.at), e.ip].filter(Boolean).join(" \u00b7 "))}</span></li>`).join("") +
      `</ul><p class="ob-line" data-ui>${csv}</p>`;
  };
  const stamp = () => new Date().toISOString().slice(0, 10);

  /* ---------- the modal's rows (st-): an icon, a label with an optional line under it, then a value, a segment or a chevron ---------- */
  const SR = (o) => {
    const ic = o.icon ? `<span class="st-r-ic" aria-hidden="true">${ui.icon(o.icon)}</span>` : (o.lead || "");
    const mod = (o.sw ? " st-r--sw" : "") + (ic ? "" : " st-r--noic");
    const t = `<span class="st-r-t"><span class="st-r-l"${o.labelSrc ? tag(o.labelSrc) : " data-ui"}>${esc(o.label || "")}</span>${o.flag ? ui.flag(o.flag) : ""}` +
      (o.sub != null && o.sub !== "" ? `<small class="st-r-s"${o.subAttrs ? " " + o.subAttrs : o.subSrc ? tag(o.subSrc) : " data-ui"}>${esc(o.sub)}</small>` : "") + `</span>`;
    if (o.seg != null) return `<div class="st-r st-r--seg${mod}"${o.attrs ? " " + o.attrs : ""}>${ic}${t}<span class="st-r-c">${o.seg}</span></div>`;
    const v = `<span class="st-r-v">${o.value ? `<span${o.valueSrc ? tag(o.valueSrc) : " data-ui"}>${esc(o.value)}</span>` : ""}${o.static ? "" : `<span class="st-r-go" aria-hidden="true">${ui.icon(o.expand ? "chev" : "chev-r")}</span>`}</span>`;
    if (o.static) return `<div class="st-r"${o.attrs ? " " + o.attrs : ""}>${ic}${t}${v}</div>`;
    if (o.href) return `<a class="st-r" href="${esc(o.href)}"${o.attrs ? " " + o.attrs : ""}>${ic}${t}${v}</a>`;
    return `<button class="st-r" type="button" data-ob="${esc(o.ob || "")}"${o.expand ? ` aria-expanded="false" aria-controls="st-x-${esc(o.ob)}"` : ""}${o.attrs ? " " + o.attrs : ""}>${ic}${t}${v}</button>`;
  };
  const hotLabel = (bill, ref) => bill ? `${bill.id} · ${bill.session}` : ref.replace(/^bill:/, "");
  const hotPins = () => SG.store.hotBills.list().map(({ bill_ref: ref }) => {
    const bill = SG.lane.bills.get(ref), label = hotLabel(bill, ref);
    return `<li><span${tag(bill?.src)}>${esc(label)}</span>` +
      ui.button("Remove", { kind: "quiet", size: "s", attrs: `data-hot-remove="${esc(ref)}" aria-label="Remove ${esc(label)}"` }) + `</li>`;
  }).join("");
  const hotMatches = (query) => {
    const term = query.trim().toLowerCase();
    if (!term) return "";
    const bills = SG.lane.bills, pinned = new Set(SG.store.hotBills.list().map(row => row.bill_ref));
    const matches = bills.all().filter(b => !pinned.has(bills.ref(b)) && `${b.id} ${b.session} ${b.title}`.toLowerCase().includes(term));
    return matches.slice(0, 12).map(b => `<li><button type="button" class="st-hot-result" data-hot-add="${esc(bills.ref(b))}"${tag(b.src)}>` +
      `<strong>${esc(hotLabel(b))}</strong><span data-verbatim>${esc(bills.title(b))}</span></button></li>`).join("") ||
      `<li class="st-note" data-ui>No matching bills</li>`;
  };
  const hotPhone = () => {
    const sms = al?.me?.model?.readiness?.sms;
    if (!sms) return "";
    if (chLocked("sms") && sms.state !== "ok") return upBtn("alerts_sms", "Text alerts with Pro", ":hot");
    const [state, , label] = smsStatus(sms);
    return `<span class="st-al-pill" data-state="${state}" data-ui>${esc(label)}</span>` +
      ui.button(sms.state === "none" ? "Add phone" : "Manage", { kind: "quiet", size: "s", attrs: 'data-al-phone data-al-key="hot:phone"' });
  };
  const hotTrack = () => {
    if (!can("alerts")) return "";
    const hot = SG.store.hotBills;
    if (chLocked("sms") && al?.me?.model?.readiness?.sms?.state !== "ok" && !hot.list().length)
      return `<div class="st-al-sec"><h3 class="st-sub-h" id="st-hot-h" data-ui>Alert track (Hot bills)</h3><div class="st-rows"><section class="st-hot" aria-labelledby="st-hot-h"><div class="st-hot-phone" data-hot-phone>${hotPhone() || upBtn("alerts_sms", "Text alerts with Pro", ":hot")}</div></section></div></div>`;
    return `<div class="st-al-sec"><h3 class="st-sub-h" id="st-hot-h" data-ui>Alert track (Hot bills)</h3><div class="st-rows"><section class="st-hot" aria-labelledby="st-hot-h">` +
      SR({ label: "Text only Hot bills", sw: true, seg: ui.switch({ aria: "Text only Hot bills", on: hot.only(), manual: true, attrs: "data-hot-only" }) }) +
      `<div class="st-hot-phone" data-hot-phone>${hotPhone()}</div><ul class="st-hot-pins" data-hot-pins>${hotPins()}</ul>` +
      `<label class="st-hot-field"><span data-ui>Add a hot bill</span><input type="search" class="sg-input" data-hot-search placeholder="Bill number or title" autocomplete="off"></label>` +
      `<ul class="st-hot-results" data-hot-results></ul><span class="st-r-s" role="status" data-hot-status data-ui>${esc(hot.error())}</span></section></div></div>`;
  };
  const aiSwitch = (name, label) => SR({ label, sw: true,
    seg: ui.switch({ aria: label, on: !!SG.aiPolicy[name](), manual: true, disabled: !SG.aiPolicy.canEdit(), attrs: `data-ai-control="${name}"` }) });
  const SEC = (id, title, inner, aside, attrs) => `<section class="st-sec" id="st-${id}" data-st-sec="${id}"${attrs ? " " + attrs : ""}><div class="st-sec-h"><h2 class="st-h"><span data-ui>${esc(title)}</span></h2>${aside || ""}</div>${inner}</section>`;
  const canDelete = () => !!(SG.account && SG.auth?.available());
  const NAV = [
    { id: "account", label: "Account", icon: "person" },
    { id: "alerts", label: "Alerts", icon: "bell" },
    { id: "seat", label: "Your seat", icon: "person" },
    { id: "team", label: "Team", icon: "team" },
    { id: "display", label: "Display", icon: "read" },
    { id: "connect", label: "Connections", icon: "link" },
    { id: "help", label: "Help and about", icon: "ask" },
  ];

  /* Send feedback, inline under Help and about: what kind, the note, and where a reply goes */
  const feedbackForm = () => {
    const acct = db(() => SG.account, null);
    const mail = acct && typeof acct.email === "string" && FB_EMAIL.test(acct.email) ? acct.email : "";
    return `<form class="ob-fb st-fb" data-fb novalidate>` +
      `<span class="st-fb-k">${ui.seg(FB_KINDS, "bug", { name: "fb-kind", aria: "Kind of note", wide: true })}</span>` +
      `<div class="ob-fb-f"><label class="sg-form-l" for="ob-fb-m" data-ui>Your note</label>` +
      `<textarea class="sg-textarea ob-fb-m" id="ob-fb-m" rows="4" maxlength="${FB_MAX}" data-fb-m placeholder="What happened, and what you expected" data-ui></textarea></div>` +
      (mail
        ? `<p class="st-note" data-ui>Replies go to <span class="ob-fb-at">${esc(mail)}</span></p>`
        : `<div class="ob-fb-f"><label class="sg-form-l" for="ob-fb-e" data-ui>Email for a reply (optional)</label>` +
          `<input class="sg-input" id="ob-fb-e" type="email" autocomplete="email" inputmode="email" maxlength="254" data-fb-e data-ui></div>`) +
      `<p class="sg-form-err" data-fb-err role="alert" data-ui hidden></p>` +
      `<div class="st-fb-foot">${ui.button("Send", { kind: "primary", size: "s", type: "submit", attrs: "data-fb-send" })}</div>` +
      `</form>`;
  };

  /* the account's access: a quiet Plan row when the account names a plan, and for an operator (Clerk role "operator")
     Access diagnostics, collapsed. A reader who is not an operator never sees what is off */
  const SOURCE_LABEL = { "clerk-org": "Clerk organization", "clerk-user": "Clerk user", d20: "Platform /me", default: "Default", sample: "Default" };
  /* the reader's tier (Free, Pro, Enterprise) and Compare plans, for every account and a local ?tier= preview; the
     community edition names a plan only when the account carries one, and sells nothing */
  const community = () => !!(window.SG_CONFIG && String(window.SG_CONFIG.edition || "").toLowerCase() === "community");
  const tierRows = (F, info) => {
    const t = typeof F.tier === "function" ? F.tier() : "";
    if (community() || !t || t === "sample" || t === "community") {
      const plan = info.plan ? F.planLabel(info.plan) : "";
      return plan ? SR({ icon: "doc", label: "Plan", value: plan, static: true, attrs: "data-st-plan" }) : "";
    }
    const stream = t === "free" ? "pro" : t === "pro" ? "enterprise" : "";
    const webAccount = SG.account && !SG.billing.storeApp();
    const plan = SR({ icon: "doc", label: "Plan", value: F.planLabel(t), static: true, attrs: `data-st-plan="${esc(t)}"` });
    if (webAccount && t === "free") return plan + SR({ icon: "list", label: "Upgrade plan", href: "#/upgrade", attrs: "data-st-compare" });
    const me = SG.workspace?.me();
    const account = SG.account;
    const user = SG.auth.user();
    const membership = user?.id === account?.id && user?.organizationMemberships?.find(m => m.organization?.id === account.org);
    const admin = account?.org && (me?.user_id === account.id && me.org?.id === account.org
      ? me.can_admin : ["org:admin", "admin"].includes(membership?.role));
    const portal = webAccount && ["pro", "enterprise"].includes(t) && (admin || (!SG.account.org && t === "pro"))
      ? SR({ icon: "doc", label: "Manage billing", attrs: "data-st-billing-portal" }) + '<p class="up-message" data-st-billing-error role="alert" data-ui></p>' : "";
    return plan + portal + SR({ icon: "list", label: "Compare plans", href: stream ? `#/upgrade?stream=${stream}&from=plans` : "#/plans", attrs: "data-st-compare" });
  };
  const accessRows = () => {
    const acct = SG.account, F = SG.features;
    const preview = !!(F && typeof F.preview === "function" && F.preview());
    if ((!acct && !preview) || !F || typeof F.info !== "function") return "";
    const info = db(() => F.info(), null);
    if (!info) return "";
    const plan = info.plan ? F.planLabel(info.plan) : "";
    const planRow = tierRows(F, info);
    if (!acct || acct.operator !== true) return planRow ? `<div class="st-rows" data-st-access>${planRow}</div>` : "";
    const name = (id) => ((F.REGISTRY || []).find((f) => f.key === id) || {}).label || id;
    const orgName = db(() => SG.workspace.orgName(), "") || acct.firm || "";
    const rows = SR({ icon: "team", label: "Organization", value: orgName || "None", sub: info.org || "", static: true, attrs: "data-st-diag-org" }) +
      SR({ icon: "sources", label: "Entitlement source", value: SOURCE_LABEL[info.source] || info.source, static: true, attrs: "data-st-diag-source" }) +
      (plan ? SR({ icon: "doc", label: "Plan", value: plan, sub: info.plan, static: true, attrs: "data-st-diag-plan" }) : "") +
      SR({ icon: "list", label: "Enabled features", value: String(info.enabled.length), sub: info.enabled.map(name).join(", "), static: true, attrs: "data-st-diag-features" });
    return `<div class="st-rows" data-st-access>${planRow}` +
      `<div class="st-x sg-acc-item" data-st-x data-st-diag data-open="false">` +
        SR({ icon: "lock", label: "Access diagnostics", ob: "diag", expand: true }) +
        `<div class="sg-acc-panel" id="st-x-diag" inert><div class="sg-acc-inner"><div class="st-x-b"><div class="st-rows">${rows}</div></div></div></div>` +
      `</div></div>`;
  };

  const body = (L) => {
    const s = L.current();
    const me = db(() => SG.db.team.me, null), firm = db(() => SG.db.team.firm, null);
    const mates = db(() => SG.db.team.teammates, []) || [];
    const app = inApp();
    const acct = SG.account;
    const authOn = !!(SG.auth && SG.auth.available());
    /* Sign out shows only with a session to end, and not in the phone apps */
    const canOut = !app && authOn && !!acct?.id;

    /* who is signed in: the reader's own account, or the sample account (Demo). Sign in, Switch organization and Sign out sit on the card */
    const orgName = acct ? (db(() => SG.workspace.orgName(), "") || acct.firm || "No firm on this account") : "";
    const identity = acct && !me?.account ? acct : me;
    const who = identity && (identity.name || acct?.email || "");
    const line = acct
      ? [acct.email && acct.email !== who ? acct.email : "", orgName].filter(Boolean).map((x) => `<span class="st-me-s" data-ui>${esc(x)}</span>`).join("")
      : me ? `<span class="st-me-s"><span${tag(me.src)}>${esc(me.role || "")}</span>${firm ? `<span aria-hidden="true"> · </span><span${tag(firm.src)}>${esc(firm.name)}</span>` : ""}</span>` : "";
    const acts = (authOn && !acct ? ui.button("Sign in", { kind: "primary", size: "s", attrs: 'data-ob="signin"' }) : "") +
      (authOn && acct && acct.orgs > 1 ? ui.button("Switch organization", { kind: "secondary", size: "s", attrs: `data-ob="org" title="${esc(`${acct.orgs} organizations on this account`)}"` }) : "") +
      (canOut ? ui.button("Sign out", { kind: "secondary", size: "s", cls: "st-me-out", attrs: 'data-ob="signout"' }) : "");
    const meBlock = (me || acct)
      ? `<div class="st-me" data-mark-scope data-ob-auth>${identity?.initials ? ui.initials(identity, { size: "lg" }) : ""}` +
        `<span class="st-me-t"><span class="st-me-n"><span${acct ? " data-ui" : tag(me && me.src)}>${esc(who)}</span>${acct ? "" : ui.flag("demo")}</span>${line}</span>` +
        (acts ? `<span class="st-me-a">${acts}</span>` : "") + `</div>` +
        (db(() => SG.workspace.isOrg(), false) ? `<p class="st-note ob-ws" data-ob-ws data-ui${wsLine() ? "" : " hidden"}>${esc(wsLine())}</p>` : "") +
        `<div data-st-access-slot>${accessRows()}</div>`
      : "";

    /* Alerts: streamlined 3-section My alerts + Admin Team notifications (W106Q-B) */
    const alerts = SEC("alerts", "Alerts", `<div class="st-prefs" data-mark-scope><div class="st-al" data-al-root>${alRoot()}</div></div>`);
    /* Your seat: the seat (or the legislator), the ask, Local when there are local records, and setup again */
    const mem = acct && SG.member ? SG.member() : null;
    const ask = acct && SG.member && !mem && (s.id === "legislator" || !s.stored)
      ? SR({ icon: "person", label: "Are you a legislator?", ob: "member" }) : "";
    const seat = SEC("seat", "Your seat", `<div class="st-rows">` +
      (mem ? SR({ icon: "person", label: "Legislator", value: mem.display_name, valueSrc: mem.src, ob: "member" })
        : `<div class="st-x sg-acc-item" data-st-x data-open="false">${SR({ icon: "person", label: s.label, value: "Change", ob: "seat", expand: true })}` +
          /* the seats open in place under the row via spring inset accordion, never stacking a second dialog */
          `<div class="sg-acc-panel" id="st-x-seat" inert><div class="sg-acc-inner"><div class="st-x-b"><div class="ob-seatpick" role="group" aria-label="Seats" data-st-seats>${L.SEATS.map((x) => ui.onboardingSeat(x, { on: x.id === s.id })).join("")}</div></div></div></div></div>` + ask) +
      ((db(() => SG.db.local.bodies(), []) || []).length
        ? SR({ icon: "rooms", label: "Local", value: s.place ? s.place.name : "Off", valueSrc: s.place ? s.place.src : null, href: `#/onboarding?step=place&seat=${encodeURIComponent(s.id)}` })
        : "") +
      SR({ icon: "again", label: "Run setup again", href: "#/onboarding?guided=1" }) + `</div>`);

    /* Team: the sample account's teammates (Demo), then the seat links to share */
    const showMates = !!(s.count && mates.length);
    const teamRows = (showMates ? mates.map((m) => SR({ lead: ui.initials(m, { size: "md" }), label: m.name, labelSrc: m.src,
      sub: SG.lane && SG.lane.team && SG.lane.team.roleLine ? SG.lane.team.roleLine(m) : [m.role, m.covers].filter(Boolean).join(" · "), subSrc: m.src, static: true, attrs: 'data-st-mate' })).join("") : "") +
      (app ? "" : SR({ icon: "share", label: "Invite links", ob: "links" }));
    const team = teamRows && can("team") ? SEC("team", "Team", `<div class="st-rows">${teamRows}</div>`,
      showMates ? `<span class="st-sec-a">${firm ? `<span${tag(firm.src)}>${esc(firm.name)}</span>` : ""}${ui.flag("demo")}</span>` : "",
      showMates ? "data-mark-scope" : "") : "";

    /* Display: appearance, single-key shortcuts (WCAG 2.1.4), and past sessions (Present, a live session known) */
    const liveName = () => { const c = SG.liveSession(), x = ((window.__SESSIONS__ || {}).sessions || []).find((s) => s.code === c); return (x && x.name) || c; };
    const display = SEC("display", "Display", `<div class="st-rows" data-mark-scope>` +
      SR({ icon: "read", label: "Appearance", seg: ui.seg([{ value: "auto", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }], SG.shell.theme(), { name: "theme", aria: "Appearance", wide: true }) }) +
      SR({ icon: "search", label: "Single-key shortcuts", sub: "/ to search, J and K to move", sw: true, seg: stSwitch("single-keys", "Single-key shortcuts", SG.singleKeys()) }) +
      (SG.liveSession() ? SR({ icon: "doc", label: "Show past sessions", sub: `Bills from before the ${liveName()}`, sw: true, seg: stSwitch("past-sessions", "Show past sessions", SG.pastSessions()) }) : "") +
      `</div>`);

    const calFeedSaved = db(() => SG.store.get("calendar_feed_url", ""), "");
    const calPushSaved = db(() => !!SG.store.get("calendar_push_on", false), false);
    const calSyncActive = !!(calFeedSaved || calPushSaved);
    const calFeedDemo = !acct && !calSyncActive;
    const calFeedUrl = calFeedSaved || (calFeedDemo ? "https://app.stategov.io/calendar/feed.ics" : "");
    const calSyncBody = calFeedUrl
      ? `<div class="st-feed-box">` +
          `<div class="st-feed-row"><code class="st-feed-url" data-st-cal-url data-ui>${esc(calFeedUrl)}</code>` +
            ui.copyBtn({ text: calFeedUrl, label: "Copy", copiedLabel: "Copied", size: "s", attrs: 'data-st-cal-copy aria-label="Copy calendar feed link"' }) +
          `</div>` +
          `<div class="st-feed-acts">${ui.button("Manage in Calendar", { kind: "quiet", size: "s", icon: "calendar", href: "#/calendar" })}${calFeedDemo ? ui.flag("demo", { inline: true }) : ""}</div>` +
        `</div>`
      : `<div class="st-feed-box">` +
          `<div class="st-feed-acts">${ui.button(calPushSaved ? "Manage in Calendar" : "Set up in Calendar", { kind: calPushSaved ? "secondary" : "primary", size: "s", icon: "calendar", href: "#/calendar?connect=1" })}</div>` +
        `</div>`;
    const calSyncRow = `<div class="st-x sg-acc-item" data-st-x data-open="false"${calFeedDemo ? " data-mark-scope" : ""}>` +
      SR({ icon: "calendar", label: "Calendar sync", value: calSyncActive ? "Active" : (acct ? "Set up" : "Feed URL"), ob: "calendar-sync", expand: true }) +
      `<div class="sg-acc-panel" id="st-x-calendar-sync" inert><div class="sg-acc-inner"><div class="st-x-b">${calSyncBody}</div></div></div></div>`;
    const connRows = (app || !can("connect_ai") ? "" : SR({ icon: "link", label: "Connect your AI", href: "#/connect" })) +
      calSyncRow +
      (can("reports") ? SR({ icon: "report", label: "Reports and branding", href: "#/reports" }) : "");
    const connect = SEC("connect", "Connections", (connRows ? `<div class="st-rows">${connRows}</div>` : "") +
      `<h3 class="st-sub-h" id="st-ai-heading" data-ui>AI controls</h3><div class="st-rows" role="group" aria-labelledby="st-ai-heading">` +
      aiSwitch("hideSummaries", "Hide AI summaries") + aiSwitch("blockConnectors", "Block AI connectors") + `</div>` +
      `<p class="st-note" data-ai-local data-ui${acct?.org && SG.aiPolicy.deviceOnly() ? "" : " hidden"}>Applies on this device.</p>`);

    const help = SEC("help", "Help and about", `<div class="st-rows">` +
      /* signed in, with the Feedback button on (core/app-feedback.js), the row opens it; otherwise the inline form */
      SR({ icon: "feedback", label: "Send feedback", ob: "app-feedback", attrs: "data-app-feedback" }) +
      (canFeedback() ? `<div class="st-x sg-acc-item" data-st-x data-open="false" data-app-feedback-off>${SR({ icon: "ask", label: "Send feedback", ob: "feedback", expand: true })}<div class="sg-acc-panel" id="st-x-feedback" inert><div class="sg-acc-inner"><div class="st-x-b">${feedbackForm()}</div></div></div></div>` : "") +
      SR({ icon: "lock", label: "Security and your data", href: "#/security" }) +
      `<div class="st-x sg-acc-item" data-st-x data-open="false">${SR({ icon: "sources", label: "Where this comes from", ob: "sources", expand: true })}<div class="sg-acc-panel" id="st-x-sources" inert><div class="sg-acc-inner"><div class="st-x-b">${STATEMENT()}</div></div></div></div>` +
      SR({ icon: "doc", label: "What's new", flag: "demo", ob: "news" }) + `</div>`);

    const out = canOut ? `<div class="st-out">${ui.button("Sign out", { kind: "secondary", attrs: 'data-ob="signout"' })}</div>` : "";
    /* Delete account sits apart at the foot of Account: a quiet bordered danger zone, never a row like the others */
    const danger = canDelete() ? `<div class="st-danger" data-st-danger><span class="st-danger-t"><h3 class="st-danger-h" data-ui>Danger zone</h3>` +
      `<span class="st-danger-s" data-ui>Delete your account, its watch lists and its alerts.</span></span>` +
      `<button type="button" class="st-danger-b" data-ob="delete-account" data-ui>Delete account</button></div>` : "";
    const account = meBlock || danger ? SEC("account", "Account", meBlock + danger) : "";
    return account + alerts + seat + team + display + connect + help + out;
  };
  /* the nav lists the sections the body drew, one pane each: a click shows that pane alone with a gliding spring thumb */
  const secsOf = (html) => [...String(html).matchAll(/data-st-sec="([a-z]+)"/g)].map((m) => m[1]);
  const navOf = (ids, cur) => `<span class="st-nav-thumb" aria-hidden="true"></span>` + NAV.filter((x) => ids.includes(x.id)).map((x) =>
    `<button type="button" class="st-nav-a" data-st-go="${x.id}" aria-controls="st-${x.id}"${x.id === cur ? ' aria-current="true"' : ""}>${ui.icon(x.icon)}<span data-ui>${esc(x.label)}</span></button>`).join("");

  SG.surface("settings", {
    routes: ["/settings"],
    render(route, root) {
      const L = SG.lane && SG.lane.onboarding;
      const token = ++seq;
      prefs = digest = null;
      prefsState = digestState = digestPv = "idle";
      const rawTab = route.query.tab;
      const initTab = rawTab === "org" ? "team" : AL_TABS.some((x) => x.value === rawTab) ? rawTab : "my";
      al = SG.alertPolicy ? {
        tab: initTab,
        editOrg: rawTab === "org",
        member: route.query.member || null,
        q: "",
        roleFilter: "all",
        members: null,
        me: SG.alertPolicy.client("me"),
        open: new Set(),
        ftOpen: new Set(),
        chOff: new Set(),
        memLiveErr: {},
        openingMember: null,
      } : null;
      const opener = document.activeElement;
      const fromMenu = !!opener?.closest("[data-drawer], [data-menu-tab]");
      const cand = SG._current || "";
      const prev = cand && !/^#\/(settings|onboarding)\b/.test(cand) && SG.parse(cand) ? cand : lastPrev;
      lastPrev = prev;

      /* the screen underneath, drawn but inert */
      root.innerHTML = `<div class="ob-under" aria-hidden="true" inert></div>`;
      const under = root.firstElementChild;
      const parsed = SG.parse(prev);
      let below = {};
      try { if (parsed && parsed.name !== "settings" && parsed.name !== "onboarding") below = parsed.def.render(parsed, under) || {}; } catch (e) { console.error(e); }
      if (below.title && SG.shell.title) SG.shell.title(below.title);

      /* the modal (desktop) or sheet (phone), in this surface's own markup: a left section nav on desktop, sticky chips on the phone */
      const host = root.closest(".sg-shell") || document.querySelector(".sg-shell") || document.body;
      /* one pane at a time: ?section= names it (Alerts also when you came from the inbox), else the first section */
      const first = L ? body(L) : "";
      const ids0 = secsOf(first);
      let pane = ids0.includes(route.query.section) ? route.query.section : ids0.includes("alerts") && /^#\/alerts(?:$|\?)/.test(prev) ? "alerts" : ids0[0] || "";
      const layer = document.createElement("div");
      /* sg-layer: the background's own key handlers (Watch's j, k, Space, m) stand down while a layer is up, as for a sheet */
      layer.className = "st-layer sg-layer";
      layer.setAttribute("role", "dialog");
      layer.setAttribute("aria-modal", "true");
      layer.setAttribute("aria-labelledby", "st-t");
      layer.innerHTML = `<div class="st-scrim sg-veil" data-st-close></div><div class="st-modal"><span class="st-grab" aria-hidden="true"></span>` +
        `<div class="st-top"><h1 class="st-t" id="st-t" tabindex="-1" data-ui>Settings</h1>` +
        ui.button("Close", { kind: "quiet", size: "s", iconOnly: true, icon: "x", cls: "st-x-btn", attrs: "data-st-close" }) +
        ui.button("Done", { kind: "secondary", size: "s", cls: "st-done", attrs: "data-st-close" }) + `</div>` +
        `<div class="st-body"><nav class="st-nav sg-scroll-x" aria-label="Settings sections" data-st-nav>${navOf(ids0, pane)}</nav>` +
        `<div class="st-main" data-ob-set data-st-pane="${esc(pane)}">${L ? first : `<p class="st-note" data-ui>Settings did not load.</p>`}</div></div></div>`;
      host.appendChild(layer);
      const background = root.closest(".sg-app");
      const isolate = background && !background.inert;
      if (isolate) background.inert = true;
      /* the phone sheet's single sticky section bar, once stuck under the status bar, shows the safe-area band above it */
      const head = layer.querySelector(".st-top");
      const stickyBar = layer.querySelector(".st-nav");
      const stuck = () => {
        const bar = !SG.shell.isDesk() && stickyBar ? stickyBar : head;
        if (!bar) return;
        const cs = getComputedStyle(bar), at = parseFloat(getComputedStyle(layer).paddingTop) + (parseFloat(cs.top) || 0);
        layer.toggleAttribute("data-st-stuck", layer.scrollTop > 0 && bar.getBoundingClientRect().top - layer.getBoundingClientRect().top <= at + 0.5);
      };
      layer.addEventListener("scroll", stuck, { passive: true });
      stuck();
      const rec = { panel: layer };
      const set = layer.querySelector("[data-ob-set]");
      const nav = layer.querySelector("[data-st-nav]");
      /* gliding spring thumb for .st-nav (desktop left column & mobile horizontal pill bar) */
      let navRaf1 = 0, navRaf2 = 0;
      const syncNavThumb = (instant = false) => {
        if (!nav || !nav.isConnected) return;
        let thumb = nav.querySelector(":scope > .st-nav-thumb");
        if (!thumb) {
          thumb = document.createElement("span");
          thumb.className = "st-nav-thumb";
          thumb.setAttribute("aria-hidden", "true");
          nav.prepend(thumb);
        }
        const cur = nav.querySelector(':scope > .st-nav-a[aria-current="true"]');
        if (!cur || cur.offsetWidth <= 0) {
          nav.classList.remove("st-nav--ready");
          return;
        }
        const desk = SG.shell.isDesk();
        const inset = desk ? 0 : 4;
        let x, y;
        if (cur.offsetParent === nav) {
          x = cur.offsetLeft;
          y = cur.offsetTop + inset;
        } else {
          const nr = nav.getBoundingClientRect(), cr = cur.getBoundingClientRect();
          x = cr.left - nr.left + nav.scrollLeft;
          y = cr.top - nr.top + nav.scrollTop + inset;
        }
        const w = cur.offsetWidth;
        const h = Math.max(0, cur.offsetHeight - inset * 2);
        const fresh = !nav.classList.contains("st-nav--ready");
        if (navRaf1) { cancelAnimationFrame(navRaf1); navRaf1 = 0; }
        if (navRaf2) { cancelAnimationFrame(navRaf2); navRaf2 = 0; }
        if (fresh || instant) {
          nav.classList.add("st-nav--instant");
          thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          thumb.style.width = `${w}px`;
          thumb.style.height = `${h}px`;
          nav.classList.add("st-nav--ready");
          navRaf1 = requestAnimationFrame(() => {
            navRaf1 = 0;
            if (!nav.isConnected) return;
            navRaf2 = requestAnimationFrame(() => {
              navRaf2 = 0;
              if (!nav.isConnected) return;
              nav.classList.remove("st-nav--instant");
            });
          });
        } else {
          nav.classList.remove("st-nav--instant");
          thumb.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          thumb.style.width = `${w}px`;
          thumb.style.height = `${h}px`;
        }
      };
      let lastNavSize = "";
      const onNavResize = () => {
        if (!nav || !nav.isConnected) return;
        const sz = `${nav.clientWidth}x${nav.clientHeight}`;
        if (sz === lastNavSize) return;
        lastNavSize = sz;
        syncNavThumb(true);
      };
      const onNavScroll = () => {
        const cur = nav && nav.querySelector(':scope > .st-nav-a[aria-current="true"]');
        if (cur && cur.offsetParent !== nav) syncNavThumb(false);
      };
      window.addEventListener("resize", onNavResize, { passive: true });
      if (nav) nav.addEventListener("scroll", onNavScroll, { passive: true });
      const navRo = nav && typeof ResizeObserver === "function" ? new ResizeObserver(onNavResize) : null;
      if (navRo) navRo.observe(nav);
      /* show one pane: its section alone, its nav item current, the pane scrolled to its top; the address keeps ?section= */
      const showPane = (id, o = {}) => {
        if (!set) return;
        const secs = [...set.querySelectorAll("[data-st-sec]")];
        if (!secs.some((x) => x.getAttribute("data-st-sec") === id)) id = secs[0] ? secs[0].getAttribute("data-st-sec") : "";
        const moved = id !== pane;
        pane = id;
        set.setAttribute("data-st-pane", id);
        secs.forEach((x) => {
          const on = x.getAttribute("data-st-sec") === id;
          x.hidden = !on;
          if (!on) x.classList.remove("sg-panel-in");
          else if (moved) x.classList.add("sg-panel-in");
        });
        if (nav) nav.querySelectorAll("[data-st-go]").forEach((a) => { if (a.getAttribute("data-st-go") === id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
        const cur = nav && nav.querySelector("[aria-current]");
        if (cur && cur.scrollIntoView && !SG.shell.isDesk()) try { cur.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) { /* old engines */ }
        syncNavThumb(!moved && (!nav || !nav.classList.contains("st-nav--ready")));
        if (moved || o.top) { set.scrollTop = 0; if (!SG.shell.isDesk()) layer.scrollTop = 0; }
        requestAnimationFrame(() => { ui.syncSegs(set); if (!nav || !nav.classList.contains("st-nav--ready")) syncNavThumb(true); });
        if (o.hash !== false && /^#\/settings\b/.test(location.hash)) {
          if (id === "alerts" && al) alHash();
          else { const h = `#/settings?section=${id}`; if (location.hash !== h) try { history.replaceState(history.state, "", h); } catch (e) { /* sandboxed */ } }
        }
      };
      const paint = () => {
        if (!L || !set) return;
        const open = [...set.querySelectorAll("[data-st-x] > [aria-expanded='true']")].map((b) => b.getAttribute("data-ob"));
        const html = body(L);
        const nextIds = secsOf(html);
        set.innerHTML = html;
        if (nav) {
          const curIds = [...nav.querySelectorAll("[data-st-go]")].map((a) => a.getAttribute("data-st-go"));
          if (curIds.join(",") !== nextIds.join(",")) nav.innerHTML = navOf(nextIds, pane);
        }
        open.forEach((k) => toggleX(k, true));
        showPane(pane, { hash: false });
      };
      const toggleX = (k, want) => {
        const b = set && set.querySelector(`[data-st-x] > [data-ob="${k}"]`), x = set && set.querySelector(`#st-x-${k}`);
        if (!b || !x) return;
        const on = want == null ? b.getAttribute("aria-expanded") !== "true" : want;
        b.setAttribute("aria-expanded", String(on));
        x.inert = !on;
        b.parentElement.setAttribute("data-open", String(on));
        if (on) requestAnimationFrame(() => ui.syncSegs(x));
      };
      /* ---------- Alerts: in-place DOM reconciliation, persistent tabs/controls, and spring accordions ---------- */
      const alOffs = [], subbed = new Set();
      const alHash = () => {
        if (!al || !/^#\/settings\b/.test(location.hash) || pane !== "alerts") return;
        const q = new URLSearchParams({ section: "alerts", tab: alTabNow() });
        if (al.member && alTabNow() === "team") q.set("member", al.member);
        const h = "#/settings?" + q.toString();
        if (location.hash !== h) try { history.replaceState(history.state, "", h); } catch (e) { /* sandboxed */ }
      };
      const focusKey = () => { const a = document.activeElement; return a && a.getAttribute ? a.getAttribute("data-al-key") : null; };
      const refocus = (box, k) => {
        if (!k) return;
        const el = box.querySelector(`[data-al-key="${CSS.escape(k)}"]`);
        if (el && document.activeElement !== el && !el.disabled) el.focus({ preventScroll: true });
      };
      const memberOf = (id) => ((al && al.members && al.members.members) || []).find((m) => m.id === id) || null;
      const setText = (el, val) => { const s = String(val ?? ""); if (el && el.textContent !== s) el.textContent = s; };
      const setAttr = (el, k, val) => { const s = String(val); if (el && el.getAttribute(k) !== s) el.setAttribute(k, s); };
      const setHtml = (el, html) => { if (!el) return; if (el._sgHtml === html) return; el._sgHtml = html; el.innerHTML = html; };
      const ensureSelectVal = (sel, val) => {
        if (!sel || val == null) return;
        if (![...sel.options].some((o) => String(o.value) === String(val))) {
          const opt = document.createElement("option");
          opt.value = val;
          opt.textContent = fmtClock(val) || String(val);
          sel.appendChild(opt);
        }
        if (String(sel.value) !== String(val)) sel.value = String(val);
      };
      const patchLiveRow = (liveRow, livePrefs) => {
        if (!liveRow) return;
        const on = !!(livePrefs && livePrefs.live_alerts_enabled);
        const billsOn = !!(on && livePrefs.auto_cover_tracked);
        const topicsOn = !!(on && livePrefs.topic_alerts_enabled);
        setAttr(liveRow.querySelector("[data-sal-live-master]"), "aria-checked", on);
        setAttr(liveRow.querySelector("[data-sal-live-bills]"), "aria-pressed", billsOn);
        setAttr(liveRow.querySelector("[data-sal-live-topics]"), "aria-pressed", topicsOn);
      };
      const patchFineTune = (ft, m, view, ftKey) => {
        if (!ft || !m) return;
        const isOpen = !!(al && al.ftOpen && al.ftOpen.has(ftKey));
        setAttr(ft, "data-open", isOpen);
        setAttr(ft.querySelector(":scope > .sal-ft-sum"), "aria-expanded", isOpen);
        const panel = ft.querySelector(":scope > .sg-acc-panel");
        if (panel && panel.inert !== !isOpen) panel.inert = !isOpen;
        if (!isOpen) return;
        const push = !!(m.readiness && m.readiness.push && m.readiness.push.state === "ok");
        const curPreset = AP().presetOf(m.cells, { push });
        ft.querySelectorAll("[data-sal-preset]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b.getAttribute("data-sal-preset") === curPreset));
        });
        const resetSlot = ft.querySelector("[data-sal-ft-reset]");
        if (resetSlot) {
          const wantReset = alOverrides(m, view);
          const hasReset = !!resetSlot.querySelector("[data-al-reset]");
          if (wantReset && !hasReset) {
            resetSlot.innerHTML = ui.button(m.inOrg || view === "member" ? "Reset to team defaults" : "Reset to defaults", { kind: "secondary", size: "s", attrs: `data-al-reset data-al-key="${esc(ftKey)}:reset"` });
          } else if (!wantReset && hasReset) {
            resetSlot.innerHTML = "";
          }
        }
        const mx = ft.querySelector(".st-al-mx");
        if (!mx) return;
        const CH = AP().CHANNELS.filter((ch) => ch.key !== "push" || view === "org" || showPushFor(m));
        if (mx.querySelectorAll("thead th").length - 1 !== CH.length) {
          mx.outerHTML = alMatrix(m, view);
          return;
        }
        for (const c of AP().CATEGORIES) {
          const tr = mx.querySelector(`tr[data-cat-row="${CSS.escape(c.key)}"]`);
          if (!tr) continue;
          const rowSig = alRowMarksSig(m, view, c);
          if (tr.getAttribute("data-row-sig") !== rowSig) {
            const th = tr.querySelector(":scope > th");
            if (th) th.innerHTML = alRowHead(m, view, c);
            tr.setAttribute("data-row-sig", rowSig);
          } else {
            const sumEl = tr.querySelector(".st-al-rts");
            if (sumEl) setText(sumEl, alSummary(m, c));
          }
          const tds = tr.querySelectorAll(":scope > td.st-al-c");
          CH.forEach((ch, idx) => {
            const td = tds[idx];
            if (!td) return;
            const x = m.cells[c.key][ch.key];
            const lockedOut = !editableBy(view, x);
            const proLocked = chLocked(ch.key) && x.cadence === "off";
            const sw = td.querySelector("button[data-al-cell]");
            const sel = td.querySelector("select[data-al-cell]");
            const needsSwitch = !proLocked && !lockedOut && ch.key === "in_app";
            const needsSelect = !proLocked && !lockedOut && ch.key !== "in_app";
            const wantSig = alCellSig(view, x, ch);
            if (td.getAttribute("data-cell-sig") !== wantSig || (needsSwitch && !sw) || (needsSelect && !sel) || (!needsSwitch && sw) || (!needsSelect && sel)) {
              const tmp = document.createElement("tr");
              tmp.innerHTML = alCell(m, view, c, ch);
              if (tmp.firstElementChild) td.replaceWith(tmp.firstElementChild);
              return;
            }
            if (sw) {
              const on = x.cadence === "immediate";
              setAttr(sw, "aria-checked", on);
              const t = on ? "Now" : "Off";
              if (sw.title !== t) sw.title = t;
            } else if (sel) {
              if (sel.value !== x.cadence) sel.value = x.cadence;
            }
            const lockBtn = td.querySelector("[data-al-lock]");
            if (lockBtn) {
              const lk = view === "org" ? x.orgLock : x.memberLock;
              if (lockBtn.getAttribute("aria-pressed") !== String(lk)) {
                lockBtn.setAttribute("aria-pressed", String(lk));
                lockBtn.title = lk ? "Locked" : "Unlocked";
                lockBtn.innerHTML = lk ? ui.icon("lock") : openLock;
              }
            }
            const why = view !== "org" && !x.deliverable && x.cadence !== "off" ? AP().BLOCKED[x.blocked_reason] : "";
            const state = lockedOut ? "locked" : why ? "blocked" : x.overridden && view !== "org" ? "custom" : "";
            if (state) setAttr(td, "data-state", state); else if (td.hasAttribute("data-state")) td.removeAttribute("data-state");
            const cc = td.querySelector(".st-al-cc");
            if (cc) {
              const dot = cc.querySelector(".st-al-dot");
              const wantDot = view !== "org" && !!x.overridden;
              if (wantDot && !dot) {
                const sp = document.createElement("span");
                sp.className = "st-al-dot";
                sp.setAttribute("role", "img");
                sp.setAttribute("aria-label", "Custom");
                sp.title = "Changed from the org default";
                if (lockBtn) cc.insertBefore(sp, lockBtn); else cc.appendChild(sp);
              } else if (!wantDot && dot) {
                dot.remove();
              }
            }
          });
        }
      };
      const patchPolicyScope = (scopeEl, m, view, memId) => {
        if (!scopeEl || !m) return;
        const C = alClient(view, memId);
        if (C && C.busy) setAttr(scopeEl, "aria-busy", "true"); else if (scopeEl.hasAttribute("aria-busy")) scopeEl.removeAttribute("aria-busy");
        const errEl = scopeEl.querySelector(":scope > [data-al-err]") || scopeEl.querySelector("[data-al-err]");
        if (errEl && C) { setText(errEl, C.error || ""); if (errEl.hidden !== !C.error) errEl.hidden = !C.error; }

        /* Channels (in-place update of .is-on, data-on, aria-pressed, status text) */
        const chBlock = scopeEl.querySelector(".sal-ch-block");
        if (chBlock) {
          const r = m.readiness || { email: { state: "ok", address: "" }, sms: { state: "none", masked: "" }, push: { state: "none", count: 0 } };
          const isMe = view === "me";
          const emailOn = alChActive(m, "email", view);
          const smsOn = alChActive(m, "sms", view);
          const pushOn = alChActive(m, "push", view);
          const emailAddr = (isMe && SG.account && SG.account.email) || r.email.address || (isMe && m.mode === "demo" ? "nadia.ferrante@larkspur.example" : "Account email");
          const wantSig = salChSig(m, view);
          const emailBtn = chBlock.querySelector('[data-sal-ch="email"]');
          const smsBtn = chBlock.querySelector('[data-sal-ch="sms"]');
          const pushCard = chBlock.querySelector('[data-sal-ch-card="push"]');
          if (chBlock.getAttribute("data-sal-ch-sig") === wantSig) {
            if (emailBtn) {
              setAttr(emailBtn, "data-on", emailOn);
              emailBtn.classList.toggle("is-on", emailOn);
              setAttr(emailBtn, "aria-pressed", emailOn);
              setText(emailBtn.querySelector(".sal-ch-state"), emailOn ? "On" : "Off");
              setText(emailBtn.querySelector(".sal-ch-addr"), emailAddr);
            }
            if (smsBtn) {
              const card = smsBtn.closest(".sal-ch-card");
              if (card) {
                setAttr(card, "data-on", smsOn);
                card.classList.toggle("is-on", smsOn);
                setText(card.querySelector(".sal-ch-state"), smsOn ? "On" : "Off");
                setText(card.querySelector(".sal-ch-addr"), r.sms.masked || "Verified");
              }
              setAttr(smsBtn, "aria-pressed", smsOn);
            }
            if (pushCard) {
              const cnt = r.push.count || 0;
              setAttr(pushCard, "data-on", pushOn);
              pushCard.classList.toggle("is-on", pushOn);
              setText(pushCard.querySelector(".sal-ch-state"), isMe ? (cnt > 0 ? (cnt === 1 ? "1 device" : `${cnt} devices`) : "Enable") : (cnt > 0 ? `${cnt} ${cnt === 1 ? "device" : "devices"}` : "Off"));
            }
          } else {
            chBlock.outerHTML = salChannels(m, view, memId);
          }
        }

        /* Schedule + Quiet hours rows (persistent .sg-acc-panel containers) */
        const schedRow = scopeEl.querySelector("[data-al-sched]");
        if (schedRow && m.schedule) {
          const s = m.schedule, fixed = !editableBy(view, s);
          const sumOn = view === "me" ? summaryEnabled() : true;
          setAttr(schedRow, "data-open", sumOn);
          const panel = schedRow.querySelector(":scope > .sg-acc-panel");
          if (panel && panel.inert !== !sumOn) panel.inert = !sumOn;
          setText(schedRow.querySelector("[data-sal-sum-sub]"), schedLabel(s, sumOn));
          const sw = schedRow.querySelector("[data-sal-summary-toggle]");
          if (sw) { setAttr(sw, "aria-checked", sumOn); const dis = fixed || digestState === "saving"; if (sw.disabled !== dis) sw.disabled = dis; }
          if (view === "me" && digestPv === "ok" && !schedRow.querySelector('[data-ob="digest-preview"]')) {
            const acts = schedRow.querySelector(".sal-sched-acts");
            if (acts) acts.insertAdjacentHTML("afterbegin", ui.button("Preview", { kind: "quiet", size: "s", attrs: 'data-ob="digest-preview"' }));
          }
          const ctls = schedRow.querySelector("[data-sal-sched-controls]");
          if (ctls) {
            if (ctls.getAttribute("data-freq") !== s.frequency) {
              ctls.innerHTML = salSchedControlsHtml(m, view);
              ctls.setAttribute("data-freq", s.frequency);
            } else {
              const fSel = ctls.querySelector("[data-al-freq]"); if (fSel) { ensureSelectVal(fSel, s.frequency); if (fSel.disabled !== fixed) fSel.disabled = fixed; }
              const wSel = ctls.querySelector("[data-al-weekday]"); if (wSel) { ensureSelectVal(wSel, s.weekday); if (wSel.disabled !== fixed) wSel.disabled = fixed; }
              const t0 = ctls.querySelector('[data-al-time="0"]'); if (t0) { ensureSelectVal(t0, s.times[0] || (s.frequency === "twice_daily" ? "07:30" : "17:30")); if (t0.disabled !== fixed) t0.disabled = fixed; }
              const t1 = ctls.querySelector('[data-al-time="1"]'); if (t1) { ensureSelectVal(t1, s.times[1] || "17:30"); if (t1.disabled !== fixed) t1.disabled = fixed; }
            }
          }
        }
        const qRow = scopeEl.querySelector("[data-al-quiet-row]");
        if (qRow && m.schedule) {
          const q = m.schedule.quiet_hours, fixed = !editableBy(view, m.schedule);
          setAttr(qRow, "data-open", !!q.enabled);
          const panel = qRow.querySelector(":scope > .sg-acc-panel");
          if (panel && panel.inert !== !q.enabled) panel.inert = !q.enabled;
          setText(qRow.querySelector("[data-sal-quiet-sub]"), q.enabled ? `${fmtClock(q.start)} to ${fmtClock(q.end)}` : "Off");
          const sw = qRow.querySelector("[data-al-quiet]");
          if (sw) { setAttr(sw, "aria-checked", !!q.enabled); if (sw.disabled !== fixed) sw.disabled = fixed; }
          const qs = qRow.querySelector("[data-al-qstart]"); if (qs) { ensureSelectVal(qs, q.start); if (qs.disabled !== fixed) qs.disabled = fixed; }
          const qe = qRow.querySelector("[data-al-qend]"); if (qe) { ensureSelectVal(qe, q.end); if (qe.disabled !== fixed) qe.disabled = fixed; }
        }

        /* 5 Policy rows (batch all attribute/DOM writes first, then sync segmented thumbs once) */
        const touchedSegs = [];
        for (const g of ROW_GROUPS) {
          const row = scopeEl.querySelector(`[data-sal-row="${CSS.escape(g.key)}"]`);
          if (!row) continue;
          const mode = alRowMode(m, g.cats), locked = alRowLocked(m, view, g.cats);
          const seg = row.querySelector(".sal-tri");
          if (seg) {
            seg.querySelectorAll(":scope > button[data-sal-group]").forEach((b) => {
              setAttr(b, "aria-pressed", b.getAttribute("data-val") === mode);
              if (b.disabled !== locked) b.disabled = locked;
            });
            touchedSegs.push(seg);
          }
          const titleEl = row.querySelector(".sal-rule-title");
          if (titleEl) {
            const tagEl = titleEl.querySelector(".sal-lock-tag");
            if (locked && !tagEl) titleEl.insertAdjacentHTML("beforeend", `<span class="sal-lock-tag" title="Locked by org admin">${ui.icon("lock")}<span data-ui>Locked</span></span>`);
            else if (!locked && tagEl) tagEl.remove();
          }
        }
        if (touchedSegs.length) ui.syncSegs(touchedSegs);

        /* Fine-tune accordion + matrix */
        const ftKey = memId ? `mem:${memId}` : view;
        const ft = scopeEl.querySelector(`[data-al-finetune="${CSS.escape(ftKey)}"]`);
        if (ft) patchFineTune(ft, m, view, ftKey);
      };
      const patchWatchLists = (stack) => {
        if (!stack || !can("watch_lists")) return;
        const C = college();
        if (!C) return;
        const all = C.lists(), own = all.filter((l) => l.mine);
        const shown = own.length ? own : (!acctOn() ? all.slice(0, 6) : []);
        const sec = stack.querySelector('section[aria-labelledby="sal-wl-h"]');
        if (!shown.length) { if (sec) sec.remove(); return; }
        if (!sec) {
          const html = salWatchListsSection();
          const util = stack.querySelector(".sal-util-links") || stack.querySelector("[data-ob-sync]");
          if (util) util.insertAdjacentHTML("beforebegin", html);
          else stack.insertAdjacentHTML("beforeend", html);
          ui.syncSegs(stack);
          return;
        }
        const rows = [...sec.querySelectorAll("[data-ob-list]")];
        if (rows.length !== shown.length || rows.some((r, i) => r.getAttribute("data-ob-list") !== String(shown[i].id))) {
          sec.outerHTML = salWatchListsSection();
          ui.syncSegs(stack);
          return;
        }
        const wlSegs = [];
        shown.forEach((l, i) => {
          const r = rows[i], lvl = listLevel(C, l.id);
          const seg = r.querySelector(".sal-tri--wl");
          if (seg) {
            seg.querySelectorAll(":scope > button[data-sal-wl]").forEach((b) => {
              setAttr(b, "aria-pressed", b.getAttribute("data-val") === lvl);
            });
            wlSegs.push(seg);
          }
        });
        if (wlSegs.length) ui.syncSegs(wlSegs);
      };
      const patchMyAlerts = (stack) => {
        const C = al && al.me;
        if (!stack || !C || !C.model) return;
        patchPolicyScope(stack, C.model, "me");
        const cvPrefs = SG.lane && SG.lane.coverage && typeof SG.lane.coverage.prefs === "function"
          ? SG.lane.coverage.prefs()
          : { live_alerts_enabled: true, auto_cover_tracked: true, topic_alerts_enabled: true };
        patchLiveRow(stack.querySelector("[data-sal-live-row]"), cvPrefs);
        patchWatchLists(stack);
        const utilSlot = stack.querySelector("[data-sal-util-slot]");
        if (utilSlot && utilSlot.getAttribute("data-sal-util-sig") !== salUtilSig()) {
          utilSlot.outerHTML = salUtilSlot();
        }
        const inboxSpan = stack.querySelector("[data-ob-inbox] span");
        if (inboxSpan) {
          const n = db(() => SG.inbox.unread(), 0);
          setText(inboxSpan, `Alerts inbox${n ? ` (${n} new)` : ""}`);
        }
        const syncEl = stack.querySelector("[data-ob-sync]");
        const line = acctOn() ? syncLine() : "";
        if (syncEl) { setText(syncEl, line); if (syncEl.hidden !== !line) syncEl.hidden = !line; }
      };
      const patchTeamDefaultsCard = (stack) => {
        const card = stack && stack.querySelector("[data-sal-defaults-card]");
        if (!card) return;
        const C = AP().client("org"), m = C && C.model;
        const open = !!(al && al.editOrg);
        const panel = card.querySelector(":scope > .sg-acc-panel");
        if (!al.openingOrg) {
          setAttr(card, "data-open", open);
          if (panel && panel.inert !== !open) panel.inert = !open;
        }
        const btn = card.querySelector("[data-sal-edit-org]");
        if (btn) {
          setAttr(btn, "aria-expanded", open);
          btn.classList.toggle("sg-btn--primary", open);
          btn.classList.toggle("sg-btn--secondary", !open);
          setText(btn.querySelector("span"), open ? "Done" : "Edit team defaults");
        }
        const chipsEl = card.querySelector("[data-sal-defaults-chips]");
        if (chipsEl) {
          const html = salDefaultsChipsHtml(m);
          setHtml(chipsEl, html);
          if (chipsEl.hidden !== !html) chipsEl.hidden = !html;
        }
        const inner = card.querySelector("[data-sal-defaults-inner]");
        if (open && !al.openingOrg && inner && m) {
          const ed = inner.querySelector('.sal-defaults-editor[data-al-view="org"]');
          if (ed) patchPolicyScope(ed, m, "org");
          else {
            inner.innerHTML = salDefaultsEditorHtml(C, m);
            ui.syncSegs(inner);
          }
        }
      };
      const patchMemberRow = (li, m) => {
        if (!li || !m) return;
        const open = !!(al && al.member === m.id);
        setHtml(li.querySelector("[data-sal-mem-strips]"), salMemberStripsHtml(m));
        const panel = li.querySelector(":scope > .sg-acc-panel");
        if (al.openingMember !== m.id) {
          setAttr(li, "data-open", open);
          if (panel && panel.inert !== !open) panel.inert = !open;
        }
        const btn = li.querySelector("[data-sal-mem-edit]");
        if (btn) {
          setAttr(btn, "aria-expanded", open);
          btn.classList.toggle("sg-btn--primary", open);
          btn.classList.toggle("sg-btn--secondary", !open);
          setText(btn.querySelector("span"), open ? "Done" : "Edit");
        }
        if (open && panel) {
          const inner = panel.querySelector("[data-sal-mem-inner]");
          const C = AP().memberClient(m.id);
          if (inner) {
            const ed = inner.querySelector(".sal-mem-editor");
            const card = ed && ed.querySelector(".sal-mem-ed-card");
            if (card && C && C.model) {
              patchPolicyScope(ed, C.model, "member", m.id);
              patchLiveRow(ed.querySelector("[data-sal-live-row]"), AP().memberLivePrefs(m.id));
              const le = ed.querySelector("[data-sal-live-err]");
              const lmsg = (al.memLiveErr && al.memLiveErr[m.id]) || "";
              if (le) { setText(le, lmsg); if (le.hidden !== !lmsg) le.hidden = !lmsg; }
            } else if (C && C.model) {
              inner.innerHTML = salMemberEditor(m);
              ui.syncSegs(inner);
            } else if (!ed) {
              inner.innerHTML = salMemberEditor(m);
            }
          }
        }
      };
      const patchTeamNotifications = (stack) => {
        if (!stack) return;
        patchTeamDefaultsCard(stack);
        const total = ((al && al.members && al.members.members) || []).length;
        const cntEl = stack.querySelector("[data-sal-roster-count]");
        if (cntEl) {
          setText(cntEl, total ? `${total} ${total === 1 ? "member" : "members"}` : "");
          if (cntEl.hidden !== !total) cntEl.hidden = !total;
        }
        const role = (al && al.roleFilter) || "all";
        const roleSeg = stack.querySelector(".sal-role-pills");
        if (roleSeg) {
          roleSeg.querySelectorAll(":scope > button[data-sal-role]").forEach((b) => {
            setAttr(b, "aria-pressed", b.getAttribute("data-sal-role") === role);
          });
          ui.syncSegs(roleSeg);
        }
        const ml = stack.querySelector("[data-al-ml]");
        if (!ml) return;
        const rows = salFilteredMembers();
        const items = [...ml.querySelectorAll(":scope > .sal-roster-item")];
        const sameList = rows.length > 0 && items.length === rows.length && items.every((li, i) => li.getAttribute("data-sal-member") === String(rows[i].id));
        if (sameList) {
          rows.forEach((m, i) => patchMemberRow(items[i], m));
        } else {
          const k = ml.contains(document.activeElement) ? focusKey() : null;
          ml.innerHTML = salRosterRows();
          ui.syncSegs(ml);
          refocus(ml, k);
        }
      };
      const paintList = () => {
        const ml = set && set.querySelector("[data-al-ml]");
        if (!ml) return;
        const k = ml.contains(document.activeElement) ? focusKey() : null;
        ml.innerHTML = salRosterRows();
        ui.syncSegs(ml);
        refocus(ml, k);
      };
      const paintAl = ({ full = false, animateTab = false } = {}) => {
        const el = set && set.querySelector("[data-al-root]");
        if (!el || !al || !SG.alertPolicy) return;
        const tab = alTabNow();
        const wantTabs = alCanOrg();
        const hasTabs = !!el.querySelector(":scope > .st-al-tabs");
        if (full || !el.firstElementChild || hasTabs !== wantTabs) {
          const k = el.contains(document.activeElement) ? focusKey() : null;
          el.innerHTML = alRoot();
          ui.syncSegs(el);
          refocus(el, k);
          return;
        }
        if (wantTabs) {
          const tabSeg = el.querySelector(":scope > .st-al-tabs .st-al-seg");
          if (tabSeg) {
            tabSeg.querySelectorAll(":scope > [data-al-tab]").forEach((b) => {
              const sel = b.getAttribute("data-al-tab") === tab;
              b.setAttribute("aria-selected", String(sel));
              b.tabIndex = sel ? 0 : -1;
            });
            ui.syncSegs(tabSeg);
          }
        }
        const panelHost = wantTabs ? el.querySelector(":scope > #st-al-panel") : el;
        if (!panelHost) return;
        if (wantTabs) panelHost.setAttribute("aria-labelledby", `st-al-tab-${tab}`);
        if (tab === "team") {
          const existing = panelHost.querySelector(':scope > .sal-stack[data-al-view="team"]');
          if (existing) {
            patchTeamNotifications(existing);
          } else {
            panelHost.innerHTML = salTeamNotifications();
            if (animateTab && panelHost.firstElementChild) panelHost.firstElementChild.classList.add("sg-panel-in");
          }
        } else {
          const existing = panelHost.querySelector(':scope > .sal-stack[data-al-view="me"]');
          if (existing && al.me && al.me.model) {
            patchMyAlerts(existing);
          } else {
            panelHost.innerHTML = salMyAlerts();
            if (animateTab && panelHost.firstElementChild) panelHost.firstElementChild.classList.add("sg-panel-in");
          }
        }
      };
      let paintAlQueued = false;
      const schedulePaintAl = () => {
        if (paintAlQueued) return;
        paintAlQueued = true;
        queueMicrotask(() => {
          paintAlQueued = false;
          if (token === seq) paintAl();
        });
      };
      const watch = (C) => {
        if (C && !subbed.has(C)) { subbed.add(C); alOffs.push(C.on(() => { if (token === seq) schedulePaintAl(); })); }
        return C;
      };
      const alReload = (kind) => { if (kind === "me" && al && al.me) al.me.load(true); };
      const alLoadMembers = () => SG.alertPolicy.members().then((r) => {
        if (token !== seq) return r;
        al.members = r;
        paintAl();
        return r;
      });
      const closeDrawer = () => {};
      const toggleMemberEdit = (id) => {
        if (!al) return;
        const prevId = al.member;
        const ml = set && set.querySelector("[data-al-ml]");
        const setBtnState = (li, open) => {
          const b = li && li.querySelector("[data-sal-mem-edit]");
          if (!b) return;
          b.setAttribute("aria-expanded", String(open));
          b.classList.toggle("sg-btn--primary", open);
          b.classList.toggle("sg-btn--secondary", !open);
          const lbl = b.querySelector("span");
          if (lbl) lbl.textContent = open ? "Done" : "Edit";
        };
        if (prevId === id) {
          al.member = null;
          al.openingMember = null;
          const li = ml && ml.querySelector(`.sal-roster-item[data-sal-member="${CSS.escape(id)}"]`);
          if (li) {
            li.setAttribute("data-open", "false");
            const p = li.querySelector(":scope > .sg-acc-panel");
            if (p) p.inert = true;
            setBtnState(li, false);
          } else {
            paintAl();
          }
          alHash();
          return;
        }
        if (prevId && ml) {
          const prevLi = ml.querySelector(`.sal-roster-item[data-sal-member="${CSS.escape(prevId)}"]`);
          if (prevLi) {
            prevLi.setAttribute("data-open", "false");
            const pp = prevLi.querySelector(":scope > .sg-acc-panel");
            if (pp) pp.inert = true;
            setBtnState(prevLi, false);
          }
        }
        al.member = id;
        const C = watch(SG.alertPolicy.memberClient(id));
        const li = ml && ml.querySelector(`.sal-roster-item[data-sal-member="${CSS.escape(id)}"]`);
        const m = memberOf(id);
        if (li && m) {
          const panel = li.querySelector(":scope > .sg-acc-panel");
          const inner = panel && panel.querySelector("[data-sal-mem-inner]");
          if (inner) {
            if (!inner.querySelector(".sal-mem-ed-card")) inner.innerHTML = salMemberEditor(m);
            else if (C && C.model) patchMemberRow(li, m);
          }
          al.openingMember = id;
          setBtnState(li, true);
          requestAnimationFrame(() => {
            if (token !== seq || al.member !== id || !li.isConnected) return;
            al.openingMember = null;
            if (panel) panel.inert = false;
            li.setAttribute("data-open", "true");
            patchMemberRow(li, memberOf(id) || m);
            if (inner) ui.syncSegs(inner);
          });
        } else {
          paintAl();
        }
        alHash();
        C.load(true);
      };
      const setTab = (t) => {
        if (!al) return;
        const prevTab = alTabNow();
        if (t === "org") {
          al.tab = "team";
          al.editOrg = true;
        } else {
          al.tab = AL_TABS.some((x) => x.value === t) ? t : "my";
        }
        if (al.tab !== "team") al.member = null;
        if (al.tab === "team") {
          watch(SG.alertPolicy.client("org")).load(true);
          if (!al.members) alLoadMembers();
        }
        paintAl({ animateTab: alTabNow() !== prevTab });
        alHash();
      };
      /* ---------- Text and Push: the reader's own phone and devices, in a sheet over Settings ---------- */
      const SMS_ERR = {
        invalid_phone: "Enter a 10-digit US mobile number.", consent: "Check the box to get text alerts.",
        short_code: "Enter the 6-digit code.", bad_code: "Wrong code. Check the text and try again.", expired: "That code expired. Send a new one.",
        rate_limited: "Too many tries. Wait a minute, then try again.", offline: "No connection. Try again.", failed: "Not saved. Try again.",
      };
      const PUSH_ERR = {
        denied: "Notifications blocked in browser settings.", dismissed: "Notifications not allowed.", unsupported: "Push alerts need the StateGov app.",
        app_update: "Update the StateGov app to turn on push.", rate_limited: SMS_ERR.rate_limited, offline: SMS_ERR.offline, failed: "Push did not turn on. Try again.",
      };
      const chActs = (...b) => `<div class="st-chs-acts">${b.join("")}</div>`;
      const chErr = (id, msg) => `<p class="sg-form-err st-chs-err" id="${id}" role="alert" data-ui${msg ? "" : " hidden"}>${esc(msg || "")}</p>`;
      /* one sheet: its body redraws per step; closing it puts focus back on the header action that opened it */
      const chSheet = (from, title, draw) => {
        const key = from && from.getAttribute ? from.getAttribute("data-al-key") : null;
        const demo = al.me.mode === "demo";
        const rec = ui.sheet(`<div class="st-chs" data-chs>${demo ? ui.flag("demo") : ""}<div data-chs-body>${draw()}</div></div>`, {
          title, label: title, from, as: asNow(),
          onClose: () => {
            if (token !== seq || !key) return;
            const a = document.activeElement;
            if (a && a !== document.body && layer.contains(a)) return;
            const el = set.querySelector(`[data-al-key="${CSS.escape(key)}"]`) || set.querySelector(`[data-al-key="${CSS.escape(key.replace(/:strip$/, ""))}"]`);
            if (el && !ui.topLayer()) el.focus({ preventScroll: true });
          },
        });
        rec.panel.classList.add("st-chs-p");
        const body = rec.panel.querySelector("[data-chs-body]");
        rec.redraw = (focus) => {
          if (!rec.panel.isConnected) return;
          body.removeAttribute("aria-busy");
          body.innerHTML = draw();
          const f = (focus && body.querySelector(focus)) || body.querySelector("input, button:not([disabled])");
          if (f) f.focus({ preventScroll: true });
        };
        rec.open = () => rec.panel.isConnected && token === seq;
        rec.busy = (on) => { if (on) body.setAttribute("aria-busy", "true"); else body.removeAttribute("aria-busy");body.querySelectorAll("button, input").forEach((x) => { x.disabled = on; }); };
        rec.say = (id, msg, field) => {
          const p = body.querySelector("#" + id);
          if (p) { p.textContent = msg; p.hidden = !msg; }
          if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
        };
        return rec;
      };
      const smsSheet = (from) => {
        const C = al && al.me;
        if (!C || !C.model || !C.model.readiness || !C.sms) return;
        let step = C.model.readiness.sms.state === "none" ? "phone" : "manage", sentTo = "";
        const draw = () => {
          const r = C.model.readiness.sms;
          if (step === "off") return `<p class="ob-line" role="status" data-chs-off data-ui>Text alerts are not enabled on this server yet.</p>` + chActs(ui.button("Close", { kind: "secondary", attrs: "data-close" }));
          if (step === "phone") return `<form class="st-chs-f" data-sms-phone novalidate><div class="ob-fb-f"><label for="st-sms-phone" class="sg-form-l" data-ui>Mobile number</label>` +
            `<input class="sg-input" id="st-sms-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="(501) 555-0123" aria-describedby="st-sms-perr"></div>` +
            `<label class="st-chs-ok"><input type="checkbox" name="consent" aria-describedby="st-sms-perr"><span data-ui>Send legislative text alerts to this number. Reply STOP anytime.</span></label>` +
            chErr("st-sms-perr") + chActs(ui.button("Cancel", { kind: "secondary", attrs: "data-close" }), ui.button("Send code", { kind: "primary", type: "submit" })) + `</form>`;
          if (step === "code") return `<form class="st-chs-f" data-sms-code novalidate><p class="ob-line" role="status" data-ui>${C.mode === "demo" ? `Preview code ${AP().DEMO_CODE}` : `Code sent to ${esc(sentTo)}`}</p>` +
            `<div class="ob-fb-f"><label for="st-sms-code" class="sg-form-l" data-ui>6-digit code</label>` +
            `<input class="sg-input st-chs-code" id="st-sms-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" aria-describedby="st-sms-cerr"></div>` +
            chErr("st-sms-cerr") + chActs(ui.button("Use another number", { kind: "secondary", attrs: "data-sms-back" }), ui.button("Verify", { kind: "primary", type: "submit" })) + `</form>`;
          const ok = r.state === "ok";
          return `<div class="st-chs-st"><span class="st-chs-num" data-ui>${esc(r.masked || "Your number")}</span>` +
            `<span class="st-al-pill" data-state="${ok ? "ok" : "blocked"}" data-sms-state data-ui>${ok ? "Verified" : "Opted out (STOP)"}</span></div>` + chErr("st-sms-merr") +
            chActs(ok ? ui.button("Pause texts (Opt out)", { kind: "secondary", attrs: "data-sms-optout" }) : ui.button("Re-verify to re-enable", { kind: "primary", attrs: "data-sms-reverify" }),
              ui.button("Remove number", { kind: "secondary", attrs: "data-sms-remove" }), ui.button("Done", { kind: ok ? "primary" : "secondary", attrs: "data-close" }));
        };
        const rec = chSheet(from, "Text alerts", draw);
        const go = (s, focus) => { step = s; rec.redraw(focus); };
        /* every call: busy while it runs, then the next step, the honest 404 state, or the error in place */
        const run = async (p, errId, field, ok) => {
          rec.busy(true);
          const r = await p;
          if (!rec.open()) return;
          rec.busy(false);
          if (r.ok) return ok(r);
          if (r.why === "unavailable") return go("off", "[data-close]");
          rec.say(errId, SMS_ERR[r.why] || SMS_ERR.failed, field && field());
        };
        rec.panel.addEventListener("input", (e) => { if (e.target.matches("input")) { e.target.removeAttribute("aria-invalid"); rec.say(e.target.getAttribute("aria-describedby"), ""); } });
        rec.panel.addEventListener("change", (e) => { if (e.target.name === "consent") rec.say("st-sms-perr", ""); });
        rec.panel.addEventListener("submit", (e) => {
          e.preventDefault();
          const f = e.target;
          if (f.matches("[data-sms-phone]")) {
            const phone = f.elements.phone;
            if (!AP().normalizePhone(phone.value)) return rec.say("st-sms-perr", SMS_ERR.invalid_phone, phone);
            if (!f.elements.consent.checked) return rec.say("st-sms-perr", SMS_ERR.consent, f.elements.consent);
            run(C.sms.start(phone.value), "st-sms-perr", () => rec.panel.querySelector("#st-sms-phone"), (r) => { sentTo = r.masked; go("code", "#st-sms-code"); });
          } else if (f.matches("[data-sms-code]")) {
            const code = f.elements.code;
            if (!/^\d{6}$/.test(code.value.replace(/\s/g, ""))) return rec.say("st-sms-cerr", SMS_ERR.short_code, code);
            run(C.sms.verify(code.value), "st-sms-cerr", () => rec.panel.querySelector("#st-sms-code"), () => { haptic("success"); go("manage", "[data-close]"); });
          }
        });
        rec.panel.addEventListener("click", (e) => {
          const b = e.target.closest && e.target.closest("[data-sms-back], [data-sms-reverify], [data-sms-optout], [data-sms-remove]");
          if (!b) return;
          e.preventDefault();
          if (b.matches("[data-sms-back], [data-sms-reverify]")) go("phone", "#st-sms-phone");
          else if (b.matches("[data-sms-optout]")) run(C.sms.optOut(), "st-sms-merr", null, () => go("manage", "[data-sms-reverify]"));
          else run(C.sms.remove(), "st-sms-merr", null, () => { ui.closeLayer(rec); ui.toast("Number removed", { icon: "check" }); });
        });
      };
      const pushSheet = (from) => {
        const C = al && al.me;
        if (!C || !C.model || !C.push) return;
        let devices = null, off = false, msg = "";
        const draw = () => {
          if (off) return `<p class="ob-line" role="status" data-chs-off data-ui>Push alerts are not enabled on this server yet.</p>` + chActs(ui.button("Close", { kind: "secondary", attrs: "data-close" }));
          if (!devices) return `<p class="st-note" data-ui>Loading devices</p>`;
          const list = devices.length
            ? `<ul class="st-chs-l" aria-label="Devices">${devices.map((d) => `<li class="st-chs-d" data-push-device="${esc(d.id)}"><span class="st-chs-dt"><span class="st-chs-dn" data-ui>${esc(d.label)}</span>` +
              `<span class="st-chs-dp" data-ui>${esc(AP().PLATFORMS[d.platform])}</span></span>${ui.button("Remove", { kind: "secondary", size: "s", attrs: `data-push-remove="${esc(d.id)}" aria-label="Remove ${esc(d.label)}"` })}</li>`).join("")}</ul>`
            : `<p class="st-note" data-push-none data-ui>No devices</p>`;
          return list + chErr("st-push-err", msg) + chActs(ui.button("Close", { kind: "secondary", attrs: "data-close" }), ui.button("Add this device", { kind: "primary", attrs: "data-push-add" }));
        };
        const rec = chSheet(from, "Push devices", draw);
        const land = (r, focus) => {
          if (!rec.open()) return;
          if (r.ok) { devices = r.devices; msg = ""; }
          else if (r.why === "unavailable") off = true;
          else { devices = devices || []; msg = PUSH_ERR[r.why] || PUSH_ERR.failed; }
          rec.redraw(off ? "[data-close]" : focus);
        };
        C.push.list().then((r) => land(r, "[data-push-add]"));
        rec.panel.addEventListener("click", async (e) => {
          const b = e.target.closest && e.target.closest("[data-push-add], [data-push-remove]");
          if (!b || b.disabled) return;
          e.preventDefault();
          if (b.hasAttribute("data-push-remove")) {
            rec.busy(true);
            return land(await C.push.remove(b.getAttribute("data-push-remove")), "[data-push-add]");
          }
          const N = SG.native;
          const ask = C.mode === "demo" ? { token: "demo", platform: N && N.available ? (N.platform === "ios" ? "ios" : "android") : "web", label: AP().browserLabel() } : AP().pushToken();
          rec.busy(true);
          const t = await ask;
          if (!rec.open()) return;
          if (!t.token) return land({ ok: false, why: t.why }, "[data-push-add]");
          const r = await C.push.add(t);
          if (r.ok) haptic("success");
          land(r, "[data-push-remove]");
        });
      };
      /* a member's or org's edit refreshes the roster summary and confirms cleanly */
      const after = (C, view, op, fromEl, toastMsg) => {
        if (!C) return Promise.resolve(false);
        const p = C.apply(op);
        p.then((ok) => {
          if (token !== seq) return;
          if (ok && toastMsg && ui.toast) ui.toast(toastMsg, { icon: "check", from: fromEl || null });
          if (view === "member" || view === "org") {
            if (al.members) alLoadMembers();
            else paintAl();
          }
        });
        return p;
      };
      const applyGroupMode = (C, view, groupKey, mode, fromEl) => {
        const g = ROW_GROUPS.find((x) => x.key === groupKey);
        const m = C && C.model;
        if (!g || !m) return;
        const changes = [];
        const emailDeliverable = view === "org" || (m.readiness && m.readiness.email.state !== "suppressed" && !chLocked("email") && !(al.chOff && al.chOff.has(`${view}:email`)) && !(view === "me" && prefs && prefs.email_enabled === false));
        const smsActive = view !== "org" && alChActive(m, "sms", view);
        const pushActive = view !== "org" && alChActive(m, "push", view);
        for (const cat of g.cats) {
          if (mode === "off") {
            for (const ch of AP().CHANNELS) changes.push({ cat, ch: ch.key, cadence: "off" });
          } else {
            changes.push({ cat, ch: "in_app", cadence: "immediate" });
            if (emailDeliverable) changes.push({ cat, ch: "email", cadence: mode });
            if (smsActive) changes.push({ cat, ch: "sms", cadence: mode });
            if (pushActive) changes.push({ cat, ch: "push", cadence: mode });
          }
        }
        const msg = view === "member" ? "Saved" : view === "org" ? "Team defaults saved" : "";
        after(C, view, { type: "cells", changes }, fromEl, msg);
      };
      const toggleChannel = (C, view, chKey, fromEl) => {
        const m = C && C.model;
        if (!m) return;
        const on = alChActive(m, chKey, view);
        const changes = [];
        if (on) {
          if (al.chOff) al.chOff.add(`${view}:${chKey}`);
          for (const c of AP().CATEGORIES) changes.push({ cat: c.key, ch: chKey, cadence: "off" });
          if (view === "me" && chKey === "email" && prefs && prefs.email_enabled) saveEmail({ email_enabled: false });
        } else {
          if (al.chOff) al.chOff.delete(`${view}:${chKey}`);
          for (const g of ROW_GROUPS) {
            const cur = alRowMode(m, g.cats);
            if (cur === "off") continue;
            const targetCad = cur === "digest" ? "digest" : "immediate";
            for (const cat of g.cats) changes.push({ cat, ch: chKey, cadence: targetCad });
          }
          if (view === "me" && chKey === "email" && prefs && !prefs.email_enabled) saveEmail({ email_enabled: true });
        }
        const msg = view === "member" ? "Saved" : "";
        if (changes.length) after(C, view, { type: "cells", changes }, fromEl, msg);
        else paintAl();
      };
      const alSeg = (ev) => {
        if (!al) return false;
        if (ev.name === "al-tab") { setTab(ev.value); return true; }
        const m = /^al-preset:(me|org|member)$/.exec(ev.name || "");
        if (!m) return false;
        after(alClient(m[1]), m[1], { type: "preset", key: ev.value });
        return true;
      };
      const alClick = (e) => {
        const ftBtn = al && e.target.closest && e.target.closest("[data-al-ft-toggle]");
        if (ftBtn) {
          e.preventDefault();
          haptic("selection");
          const k = ftBtn.getAttribute("data-al-ft-toggle");
          const open = !al.ftOpen.has(k);
          if (open) al.ftOpen.add(k); else al.ftOpen.delete(k);
          const ft = ftBtn.closest("[data-al-finetune]");
          if (ft) {
            if (open) {
              const scope = ft.closest("[data-al-view]");
              const view = scope ? scope.getAttribute("data-al-view") : "me";
              const memId = scope ? scope.getAttribute("data-sal-mem-id") : null;
              const C = alClient(view, memId);
              if (C && C.model) patchFineTune(ft, C.model, view, k);
            }
            ft.setAttribute("data-open", String(open));
            const panel = ft.querySelector(":scope > .sg-acc-panel");
            if (panel) panel.inert = !open;
          }
          ftBtn.setAttribute("aria-expanded", String(open));
          return true;
        }
        const row = al && e.target.closest && e.target.closest("[data-al-row]");
        if (row) {
          e.preventDefault();
          const k = row.getAttribute("data-al-row"), open = !al.open.has(k);
          if (open) al.open.add(k); else al.open.delete(k);
          row.setAttribute("aria-expanded", String(open));
          row.closest("tr").toggleAttribute("data-open", open);
          return true;
        }
        const tabBtn = al && e.target.closest && e.target.closest("[data-al-tab]");
        if (tabBtn) { e.preventDefault(); if (tabBtn.getAttribute("aria-selected") !== "true") { haptic("selection"); setTab(tabBtn.getAttribute("data-al-tab")); } return true; }
        const up = e.target.closest && e.target.closest("[data-al-upgrade]");
        if (up) { e.preventDefault(); ui.openUpgradeModal?.(up.getAttribute("data-al-upgrade"), { from: up }); return true; }
        const roleBtn = al && e.target.closest && e.target.closest("[data-sal-role]");
        if (roleBtn) {
          e.preventDefault();
          haptic("selection");
          al.roleFilter = roleBtn.getAttribute("data-sal-role") || "all";
          const roleSeg = roleBtn.closest(".sal-role-pills");
          if (roleSeg) {
            roleSeg.querySelectorAll(":scope > button[data-sal-role]").forEach((b) => b.setAttribute("aria-pressed", String(b === roleBtn)));
            ui.syncSegs(roleSeg);
          }
          paintList();
          return true;
        }
        const orgBtn = al && e.target.closest && e.target.closest("[data-sal-edit-org]");
        if (orgBtn) {
          e.preventDefault();
          haptic("selection");
          al.editOrg = !al.editOrg;
          const card = orgBtn.closest("[data-sal-defaults-card]");
          if (card) {
            const panel = card.querySelector(":scope > .sg-acc-panel");
            const inner = panel && panel.querySelector("[data-sal-defaults-inner]");
            orgBtn.setAttribute("aria-expanded", String(al.editOrg));
            orgBtn.classList.toggle("sg-btn--primary", al.editOrg);
            orgBtn.classList.toggle("sg-btn--secondary", !al.editOrg);
            const lbl = orgBtn.querySelector("span");
            if (lbl) lbl.textContent = al.editOrg ? "Done" : "Edit team defaults";
            if (al.editOrg) {
              const C = AP().client("org");
              const existingEd = inner && inner.querySelector('.sal-defaults-editor[data-al-view="org"]');
              if (inner) {
                if (existingEd && C && C.model) patchPolicyScope(existingEd, C.model, "org");
                else if (!existingEd) inner.innerHTML = salDefaultsEditorHtml(C, C && C.model);
              }
              al.openingOrg = true;
              requestAnimationFrame(() => {
                if (token !== seq || !al.editOrg || !card.isConnected) return;
                al.openingOrg = false;
                if (panel) panel.inert = false;
                card.setAttribute("data-open", "true");
                patchTeamDefaultsCard(card.closest(".sal-stack") || set);
                if (inner) ui.syncSegs(inner);
              });
            } else {
              al.openingOrg = false;
              card.setAttribute("data-open", "false");
              if (panel) panel.inert = true;
            }
          }
          if (al.editOrg) watch(SG.alertPolicy.client("org")).load(true);
          return true;
        }
        const memBtn = al && e.target.closest && e.target.closest("[data-sal-mem-edit]");
        if (memBtn) {
          e.preventDefault();
          haptic("selection");
          toggleMemberEdit(memBtn.getAttribute("data-sal-mem-edit"));
          return true;
        }
        const wlBtn = al && e.target.closest && e.target.closest("[data-sal-wl]");
        if (wlBtn) {
          e.preventDefault();
          e.stopPropagation();
          const C = college(), lid = wlBtn.getAttribute("data-sal-wl"), val = wlBtn.getAttribute("data-val");
          if (C && (C.isMine(lid) || (!acctOn() && C.list(lid)))) {
            haptic("selection");
            const seg = wlBtn.closest(".sal-tri--wl");
            if (seg) {
              seg.querySelectorAll(":scope > button[data-sal-wl]").forEach((b) => b.setAttribute("aria-pressed", String(b === wlBtn)));
              ui.syncSegs(seg);
            }
            C.setAlerts(lid, val === "All" ? { mode: "all" } : val === "Off" ? { mode: "off" } : { mode: "stages", stages: LIST_MAJOR.slice() });
          }
          return true;
        }
        const sumBtn = al && e.target.closest && e.target.closest("[data-sal-summary-toggle]");
        if (sumBtn) {
          e.preventDefault();
          if (sumBtn.disabled) return true;
          haptic("selection");
          const want = sumBtn.getAttribute("aria-checked") !== "true";
          sumBtn.setAttribute("aria-checked", String(want));
          const schedRow = sumBtn.closest("[data-al-sched]");
          if (schedRow) {
            schedRow.setAttribute("data-open", String(want));
            const panel = schedRow.querySelector(":scope > .sg-acc-panel");
            if (panel) panel.inert = !want;
            const sub = schedRow.querySelector("[data-sal-sum-sub]");
            if (sub && al.me && al.me.model) sub.textContent = schedLabel(al.me.model.schedule, want);
          }
          SG.store.set("alert_summary_enabled", want);
          if (digest && digestState === "ok") saveDigest({ enabled: want }, sumBtn);
          return true;
        }
        const liveBtn = al && e.target.closest && e.target.closest("[data-sal-live-master], [data-sal-live-bills], [data-sal-live-topics]");
        if (liveBtn) {
          e.preventDefault();
          haptic("selection");
          const liveRow = liveBtn.closest("[data-sal-live-row]");
          const memId = liveBtn.getAttribute("data-sal-mem-id");
          if (memId) {
            const cur = AP().memberLivePrefs(memId);
            const patch = liveBtn.hasAttribute("data-sal-live-master")
              ? { live_alerts_enabled: !cur.live_alerts_enabled }
              : liveBtn.hasAttribute("data-sal-live-bills")
                ? { auto_cover_tracked: !(cur.live_alerts_enabled && cur.auto_cover_tracked) }
                : { topic_alerts_enabled: !(cur.live_alerts_enabled && cur.topic_alerts_enabled) };
            al.memLiveErr[memId] = "";
            const p = AP().setMemberLivePrefs(memId, patch);
            patchLiveRow(liveRow, AP().memberLivePrefs(memId));
            p.then((res) => {
              if (token !== seq) return;
              if (res && res.ok) {
                if (ui.toast) ui.toast("Saved", { icon: "check", from: liveBtn });
              } else {
                al.memLiveErr[memId] = (res && res.error) || "Change not saved. Try again.";
              }
              paintAl();
            });
          } else {
            const CV = SG.lane && SG.lane.coverage;
            if (CV && typeof CV.setPrefs === "function") {
              const cur = CV.prefs();
              if (liveBtn.hasAttribute("data-sal-live-master")) CV.setPrefs({ live_alerts_enabled: !CV.liveAlertsOn() }, liveBtn);
              else if (liveBtn.hasAttribute("data-sal-live-bills")) CV.setPrefs({ auto_cover_tracked: !(CV.liveAlertsOn() && cur.tracked_bills_enabled) }, liveBtn);
              else CV.setPrefs({ topic_alerts_enabled: !(CV.liveAlertsOn() && cur.topic_alerts_enabled) }, liveBtn);
              patchLiveRow(liveRow, CV.prefs());
            }
          }
          return true;
        }
        const grpBtn = al && e.target.closest && e.target.closest("[data-sal-group]");
        if (grpBtn) {
          e.preventDefault();
          e.stopPropagation();
          if (grpBtn.disabled) return true;
          haptic("selection");
          const seg = grpBtn.closest(".sal-tri");
          if (seg) {
            seg.querySelectorAll(":scope > button[data-sal-group]").forEach((b) => b.setAttribute("aria-pressed", String(b === grpBtn)));
            ui.syncSegs(seg);
          }
          const view = (grpBtn.closest("[data-al-view]") || {}).getAttribute?.("data-al-view") || "me";
          const memId = grpBtn.getAttribute("data-sal-mem-id") || (grpBtn.closest("[data-sal-mem-id]") || {}).getAttribute?.("data-sal-mem-id");
          const C = alClient(view, memId);
          applyGroupMode(C, view, grpBtn.getAttribute("data-sal-group"), grpBtn.getAttribute("data-val"), grpBtn);
          return true;
        }
        const chBtn = al && e.target.closest && e.target.closest("[data-sal-ch]");
        if (chBtn) {
          e.preventDefault();
          haptic("selection");
          const nextOn = chBtn.getAttribute("aria-pressed") !== "true";
          const card = chBtn.closest(".sal-ch-card") || chBtn;
          card.setAttribute("data-on", String(nextOn));
          card.classList.toggle("is-on", nextOn);
          chBtn.setAttribute("aria-pressed", String(nextOn));
          const st = card.querySelector(".sal-ch-state");
          if (st) st.textContent = nextOn ? "On" : "Off";
          const view = (chBtn.closest("[data-al-view]") || {}).getAttribute?.("data-al-view") || "me";
          const memId = chBtn.getAttribute("data-sal-mem-id") || (chBtn.closest("[data-sal-mem-id]") || {}).getAttribute?.("data-sal-mem-id");
          toggleChannel(alClient(view, memId), view, chBtn.getAttribute("data-sal-ch"), chBtn);
          return true;
        }
        const preBtn = al && e.target.closest && e.target.closest("[data-sal-preset]");
        if (preBtn) {
          e.preventDefault();
          haptic("selection");
          const bar = preBtn.closest(".sal-presets");
          if (bar) bar.querySelectorAll("[data-sal-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === preBtn)));
          const view = (preBtn.closest("[data-al-view]") || {}).getAttribute?.("data-al-view") || "me";
          const memId = (preBtn.closest("[data-sal-mem-id]") || {}).getAttribute?.("data-sal-mem-id");
          const msg = view === "member" ? "Saved" : view === "org" ? "Team defaults saved" : "";
          after(alClient(view, memId), view, { type: "preset", key: preBtn.getAttribute("data-sal-preset") }, preBtn, msg);
          return true;
        }
        const t = e.target.closest && e.target.closest("button[data-al-cell], button[data-al-quiet], [data-al-lock], [data-al-slock], [data-al-reset], [data-al-resub], [data-al-phone], [data-al-push]");
        if (!t || !al) return false;
        e.preventDefault();
        const view = (t.closest("[data-al-view]") || {}).getAttribute?.("data-al-view") || "me";
        const memId = (t.closest("[data-sal-mem-id]") || {}).getAttribute?.("data-sal-mem-id");
        const C = view === "team" ? null : alClient(view, memId);
        if (t.disabled) return true;
        const msg = view === "member" ? "Saved" : view === "org" ? "Team defaults saved" : "";
        if (t.hasAttribute("data-al-cell")) {
          haptic("selection");
          const want = t.getAttribute("aria-checked") !== "true";
          t.setAttribute("aria-checked", String(want));
          t.title = want ? "Now" : "Off";
          after(C, view, { type: "cell", cat: t.dataset.cat, ch: t.dataset.ch, cadence: want ? "immediate" : "off" }, t, msg);
        }
        else if (t.hasAttribute("data-al-quiet")) {
          const s = C && C.model && C.model.schedule;
          if (s) {
            haptic("selection");
            const want = t.getAttribute("aria-checked") !== "true";
            t.setAttribute("aria-checked", String(want));
            const qRow = t.closest("[data-al-quiet-row]");
            if (qRow) {
              qRow.setAttribute("data-open", String(want));
              const panel = qRow.querySelector(":scope > .sg-acc-panel");
              if (panel) panel.inert = !want;
              const sub = qRow.querySelector("[data-sal-quiet-sub]");
              if (sub) sub.textContent = want ? `${fmtClock(s.quiet_hours.start)} to ${fmtClock(s.quiet_hours.end)}` : "Off";
            }
            after(C, view, { type: "schedule", patch: { quiet_hours: { ...s.quiet_hours, enabled: want } } }, t, msg);
          }
        }
        else if (t.hasAttribute("data-al-lock")) {
          haptic("selection");
          const want = t.getAttribute("aria-pressed") !== "true";
          t.setAttribute("aria-pressed", String(want));
          after(C, view, { type: "lock", cat: t.dataset.cat, ch: t.dataset.ch, locked: want }, t, msg);
        }
        else if (t.hasAttribute("data-al-slock")) { haptic("selection"); after(C, view, { type: "scheduleLock", locked: t.getAttribute("aria-pressed") !== "true" }, t, msg); }
        else if (t.hasAttribute("data-al-reset")) { after(C, view, { type: "reset" }, t, msg || "Reset to defaults"); }
        else if (t.hasAttribute("data-al-resub")) al.me.resubscribe();
        else if (t.hasAttribute("data-al-phone")) smsSheet(t);
        else if (t.hasAttribute("data-al-push")) pushSheet(t);
        return true;
      };
      const alChange = (e) => {
        const t = e.target, pol = t && t.closest && t.closest("[data-al-view]");
        if (!pol || !al) return;
        const view = pol.getAttribute("data-al-view");
        if (view === "team") return;
        const memId = (t.closest("[data-sal-mem-id]") || {}).getAttribute?.("data-sal-mem-id");
        const C = alClient(view, memId), s = C && C.model && C.model.schedule;
        let op = null;
        if (t.matches("select[data-al-cell]")) op = { type: "cell", cat: t.dataset.cat, ch: t.dataset.ch, cadence: t.value };
        else if (!s) return;
        else if (t.matches("[data-al-freq]")) op = { type: "schedule", patch: { frequency: t.value, times: t.value === "twice_daily" ? [s.times[0] || "07:30", s.times[1] || "17:30"] : s.times.length ? s.times : ["17:30"] } };
        else if (t.matches("[data-al-time]")) {
          if (!/^\d\d:\d\d$/.test(t.value)) return;
          const times = s.times.slice(); times[+t.getAttribute("data-al-time")] = t.value;
          op = { type: "schedule", patch: { times } };
          if (view === "me" && digest && digestState === "ok" && s.frequency === "daily") {
            const hr = parseInt(t.value.slice(0, 2), 10);
            if (hr >= 15 && hr <= 22 && hr !== digest.hour) saveDigest({ hour: hr }, t);
          }
        }
        else if (t.matches("[data-al-weekday]")) op = { type: "schedule", patch: { weekday: +t.value } };
        else if (t.matches("[data-al-qstart], [data-al-qend]")) {
          if (!/^\d\d:\d\d$/.test(t.value)) return;
          op = { type: "schedule", patch: { quiet_hours: { ...s.quiet_hours, [t.matches("[data-al-qstart]") ? "start" : "end"]: t.value } } };
        }
        if (!op) return;
        haptic("selection");
        const msg = view === "member" ? "Saved" : view === "org" ? "Team defaults saved" : "";
        after(C, view, op, t, msg);
      };
      layer.addEventListener("change", alChange);
      alOffs.push(SG.on("coverage", () => {
        if (token !== seq || pane !== "alerts") return;
        const liveRow = set && set.querySelector('[data-al-view="me"] [data-sal-live-row]');
        const CV = SG.lane && SG.lane.coverage;
        if (liveRow && CV && typeof CV.prefs === "function") patchLiveRow(liveRow, CV.prefs());
        else paintAl();
      }));
      const hot = SG.store.hotBills;
      const loadHot = () => { if (can("alerts")) hot.load(); };
      const paintHot = () => {
        const search = set.querySelector("[data-hot-search]");
        if (token !== seq || !search) return;
        set.querySelector("[data-hot-pins]").innerHTML = hotPins();
        set.querySelector("[data-hot-results]").innerHTML = hotMatches(search.value);
        set.querySelector("[data-hot-only]").setAttribute("aria-checked", String(hot.only()));
        set.querySelector("[data-hot-status]").textContent = hot.error();
      };
      alOffs.push(SG.on("hot-bills", paintHot));
      const onVis = () => {
        if (document.visibilityState !== "visible" || token !== seq || !al) return;
        if (al.me) al.me.load(true);
        if (alTabNow() === "team") { SG.alertPolicy.client("org").load(true); alLoadMembers(); }
      };
      document.addEventListener("visibilitychange", onVis);
      alOffs.push(SG.on("alert-policy", (ev) => {
        if (!ev || ev.what !== "reset" || token !== seq || !al) return;
        al.members = null;
        al.member = null;
        al.me = watch(SG.alertPolicy.client("me"));
        paintHot();
        loadHot();
        paintAl();
        al.me.load(true).then(() => {
          if (token !== seq) return;
          if (alTabNow() === "team") { watch(SG.alertPolicy.client("org")).load(true); alLoadMembers(); }
          paintAl();
        });
      }));
      if (al && al.me) {
        watch(al.me);
        loadHot();
        al.me.load(true).then(() => {
          if (token !== seq) return;
          if (!alCanOrg()) { al.member = null; paintAl(); return; }
          if (al.tab === "team") watch(SG.alertPolicy.client("org")).load(true);
          paintAl();
          if (al.tab === "team") {
            alLoadMembers().then(() => {
              if (token === seq && al.member && alTabNow() === "team") {
                const C = watch(SG.alertPolicy.memberClient(al.member));
                C.load(true);
              }
            });
          }
        });
      }
      let closed = false;
      const close = () => { if (closed) return; closed = true; setTimeout(() => { if (token === seq && /^#\/settings\b/.test(location.hash)) SG.back(prev); }, 0); };
      layer.addEventListener("click", (e) => {
        if (e.target === layer || (e.target.closest && e.target.closest("[data-st-close]"))) { e.preventDefault(); close(); return; }
        const go = e.target.closest && e.target.closest("[data-st-go]");
        if (go) { e.preventDefault(); showPane(go.getAttribute("data-st-go"), { top: true }); }
      });
      /* Escape closes Settings and Tab stays in it, when no sheet sits over it (the shell's stack handles that sheet) */
      const onKey = (e) => {
        if ((e.key !== "Escape" && e.key !== "Tab") || e.defaultPrevented) return;
        if (layer.nextElementSibling && layer.parentNode.querySelector(".st-layer ~ .sg-layer")) return;
        if (e.key === "Escape") {
          e.preventDefault();
          const feedback = e.target.closest?.("[data-st-x]")?.querySelector(':is([data-ob="feedback"], [data-ob="seat"], [data-ob="calendar-sync"], [data-ob="sources"], [data-ob="diag"])[aria-expanded="true"]');
          if (feedback) {
            toggleX(feedback.getAttribute("data-ob"), false);
            feedback.focus();
          } else close();
          return;
        }
        const f = [...layer.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.getClientRects().length);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement), out = !layer.contains(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (out || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      };
      document.addEventListener("keydown", onKey);
      /* The phone Menu can finish its closing animation after Settings has taken focus. */
      const keepFocus = (e) => {
        if (e.target.matches('[data-menu-tab], [data-act="you"]') && !ui.topLayer()) {
          layer.querySelector("#st-t").focus({ preventScroll: true });
        }
      };
      document.addEventListener("focusin", keepFocus);
      /* the shell's single-key shortcuts (/, j, k) act on the page behind; keys typed in Settings stop here */
      layer.addEventListener("keydown", (e) => { if (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation(); });
      showPane(pane, { hash: !!route.query.section && route.query.section !== pane });
      requestAnimationFrame(() => { const h = layer.querySelector("#st-t"); if (h && token === seq) {
        if (route.query.section && pane === route.query.section) nav.querySelector(`[data-st-go="${CSS.escape(pane)}"]`)?.focus({ preventScroll: true });
        else if (pane === "alerts") nav.querySelector('[data-st-go="alerts"]')?.focus({ preventScroll: true });
        else h.focus({ preventScroll: true });
      } });

      /* ---------- stacked sheets ---------- */
      const stack = (html, title, from) => ui.sheet(`<div class="ob-sheet">${html}</div>`, { title, label: title, from, as: asNow() });
      const deleteDialog = (from) => {
        const html = `<form class="ob-sheet"><p class="ob-line" data-ui>Deleting your account permanently removes your profile, personal watch lists, follows, alerts, and their copy on this device.</p>` +
          `<p class="ob-line" data-ui>Leave any organizations first. If you are the only admin, transfer ownership before you leave.</p>` +
          `<div class="ob-fb-f"><label for="st-delete-word" class="sg-form-l" data-ui>Type DELETE to confirm</label>` +
          `<input class="sg-input" id="st-delete-word" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>` +
          `<p class="sg-form-err" role="alert" data-ui hidden></p><div class="st-delete-actions">` +
          ui.button("Cancel", { kind: "secondary", attrs: "data-close" }) +
          ui.button("Delete my account", { kind: "fill", type: "submit", attrs: "disabled" }) + `</div></form>`;
        const { panel } = ui.sheet(html, { title: "Delete account", from, dialog: true, focus: "#st-delete-word" });
        const form = panel.querySelector("form"), input = form.querySelector("input"), submit = form.querySelector("[type=submit]");
        const error = form.querySelector("[role=alert]");
        const confirmed = () => input.value.toUpperCase() === "DELETE";
        input.addEventListener("input", () => { submit.disabled = !confirmed(); });
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          if (input.disabled || !confirmed()) return;
          input.disabled = submit.disabled = true;
          error.hidden = true;
          submit.textContent = "Deleting account...";
          try { await SG.auth.deleteAccount(); }
          catch {
            submit.textContent = "Delete my account";
            error.textContent = "Check your connection, then sign out and sign back in to confirm deletion, or email privacy@stategov.io.";
            error.hidden = false;
            input.disabled = submit.disabled = false;
            input.focus();
          }
        });
      };
      const linksSheet = (from) => {
        const base = location.href.split("#")[0];
        const nativeShare = !!(SG.native && typeof SG.native.share === "function");
        const rows = L.SEATS.map((x) => {
          const url = `${base}#/onboarding?seat=${x.id}`;
          const btn = nativeShare
            ? ui.button("Share", { kind: "secondary", size: "s", attrs: `data-ob-copy="${esc(x.id)}" aria-label="Share the ${esc(x.label.toLowerCase())} link"` })
            : ui.copyBtn({ text: url, label: "Copy link", copiedLabel: "Copied", size: "s", attrs: `aria-label="Copy the ${esc(x.label.toLowerCase())} link"` });
          return `<div class="ob-link"><span class="ob-link-t"><a class="ob-link-l" href="#/onboarding?seat=${esc(x.id)}" data-ui>${esc(x.label)}</a></span>${btn}</div>`;
        }).join("");
        const r = stack(`<div class="ob-card">${rows}</div>`, "Invite links", from);
        r.panel.addEventListener("click", (e) => {
          const b = e.target.closest && e.target.closest("[data-ob-copy]");
          if (!b) return;
          e.preventDefault();
          const x = L.seatOf(b.getAttribute("data-ob-copy"));
          const url = `${location.href.split("#")[0]}#/onboarding?seat=${x.id}`;
          const web = /^https?:/i.test(url);
          const said = (how) => {
            if (how === "copied") ui.toast("Link copied", { icon: "link", from: b, near: b });
            else if (how === "none") ui.toast("Sharing is blocked here. Press and hold the link instead.", { icon: "link", from: b, near: b });
          };
          try {
            Promise.resolve(SG.native.share({ title: `StateGov setup: ${x.label}`, text: web ? `Set up StateGov as ${x.label.toLowerCase()}` : url, url: web ? url : "" }))
              .then(said, () => said("none"));
          } catch (err) { said("none"); }
        });
        return r;
      };
      const mappedSheet = (k, from) => {
        const m = MAPPED[k];
        const p = m.preview ? localPreview() : null;
        /* a preview of the note, never an alert already sent: "Preview" and the 8:00 AM send time are the app's (data-ui); only the day and the meeting cite the record */
        const pre = p ? `<div class="ob-pre"><span class="ob-pre-k"><span data-ui>Preview\u00a0· </span><span${tag(p.src)}>${esc(p.day)}</span><span data-ui>, 8:00\u00a0AM</span></span><span class="ob-pre-t"${tag(p.src)}>${esc(p.text)}</span></div>` : "";
        return stack(`${m.demo ? ui.flag("demo") : ""}${m.statement ? STATEMENT() : ""}${pre}`, m.title, from);
      };

      /* Send feedback, inline: signed in, replies go to the account's email; signed out, an optional one. The request id
         stays the same while the note is unchanged, so a retry after a dropped answer is not a second note */
      let rid = "", ridFor = "", busy = false;
      layer.addEventListener("submit", async (e) => {
        const form = e.target.closest && e.target.closest("[data-fb]");
        if (!form) return;
        e.preventDefault();
        if (busy) return;
        const acct = db(() => SG.account, null);
        const mail = acct && typeof acct.email === "string" && FB_EMAIL.test(acct.email) ? acct.email : "";
        const page = pageOf(prev);
        const err = form.querySelector("[data-fb-err]"), btn = form.querySelector("[data-fb-send]");
        const say = (k) => { if (!err) return; err.textContent = k ? FB_ERR[k] : ""; err.hidden = !k; };
        const note = String((form.querySelector("[data-fb-m]") || {}).value || "").trim();
        const typed = form.querySelector("[data-fb-e]");
        const email = mail || String((typed && typed.value) || "").trim();
        if (note.length < FB_MIN) { say("short"); form.querySelector("[data-fb-m]").focus(); return; }
        if (email && (email.length > 254 || !FB_EMAIL.test(email))) { say("email"); typed?.focus(); return; }
        const on = form.querySelector('[data-seg="fb-kind"] > button[aria-pressed="true"]');
        const kind = on && FB_KINDS.some((x) => x.value === on.getAttribute("data-val")) ? on.getAttribute("data-val") : "general";
        busy = true; say(""); form.setAttribute("aria-busy", "true");
        form.querySelectorAll("textarea, input, button").forEach((x) => { x.disabled = true; });
        const build = await appBuild();
        const message = note + feedbackFoot(page, build, !!acct);
        const key = JSON.stringify([kind, message, email]);
        if (key !== ridFor) { rid = uuid(); ridFor = key; }
        const res = await sendFeedback({ requestId: rid, category: kind, roadmapItem: null, message, email: email || null, website: "", source: "stategov-public" });
        busy = false; form.removeAttribute("aria-busy");
        if (res.ok) {
          haptic("success");
          const box = form.parentElement;
          if (box) {
            box.innerHTML = `<div class="ob-fb-done st-fb-done" role="status" tabindex="-1"><p class="ob-fb-ok" data-ui>Sent. Thank you.</p>` +
              (res.receipt ? `<p class="st-note" data-ui>Reference ${esc(res.receipt)}</p>` : "") + `</div>`;
            if (!box.closest("[inert]") && document.activeElement === document.body) box.firstElementChild.focus();
          }
          return;
        }
        form.querySelectorAll("textarea, input, button").forEach((x) => { x.disabled = false; });
        say(res.why);
        if (btn && document.activeElement === document.body) btn.focus();
      });

      set.addEventListener("input", (e) => {
        if (e.target.matches("[data-hot-search]")) set.querySelector("[data-hot-results]").innerHTML = hotMatches(e.target.value);
        if (e.target.matches("[data-al-search]") && al) { al.q = e.target.value; paintList(); }
      });
      const offPolicy = SG.on("ai-policy", () => {
        for (const control of set.querySelectorAll("[data-ai-control]")) {
          control.setAttribute("aria-checked", String(SG.aiPolicy[control.dataset.aiControl]()));
          control.disabled = !SG.aiPolicy.canEdit();
        }
        const note = set.querySelector("[data-ai-local]");
        if (note) note.hidden = !(SG.account?.org && SG.aiPolicy.deviceOnly());
      });
      const onClick = (e) => {
        const billing = e.target.closest("[data-st-billing-portal]");
        if (billing) {
          SG.billing.portal(billing, set.querySelector("[data-st-billing-error]"));
          return;
        }
        if (alClick(e)) return;
        const sw = e.target.closest("[data-st-switch]");
        if (sw) {
          e.preventDefault();
          if (sw.disabled) return;
          const name = sw.getAttribute("data-st-switch"), want = sw.getAttribute("aria-checked") !== "true";
          haptic("selection");
          if (name === "single-keys") { SG.store.set("single_keys", want); sw.setAttribute("aria-checked", String(want)); }
          else if (name === "past-sessions") { SG.store.set("past_sessions", want); sw.setAttribute("aria-checked", String(want)); }
          else if (name === "digest" && digest) saveDigest({ enabled: want });
          else if (name === "email-alerts" && prefs) saveEmail({ email_enabled: want });
          return;
        }
        if (e.target.closest("[data-hot-only]")) {
          hot.setOnly(!hot.only());
          return;
        }
        const pin = e.target.closest("[data-hot-add], [data-hot-remove]");
        if (pin) {
          const adding = pin.hasAttribute("data-hot-add");
          const search = set.querySelector("[data-hot-search]");
          const query = search.value;
          search.focus({ preventScroll: true });
          hot.set(adding ? pin.dataset.hotAdd : pin.dataset.hotRemove, adding).then(saved => {
            if (saved && adding && search.isConnected && search.value === query) {
              search.value = "";
              set.querySelector("[data-hot-results]").replaceChildren();
            }
          });
          return;
        }
        /* a seat picked in place: apply it, fold the seats back under the row and confirm beside it */
        const card = e.target.closest("[data-st-seats] [data-ob-seat]");
        if (card && L) {
          e.preventDefault();
          const id = card.getAttribute("data-ob-seat"), x = L.seatOf(id);
          const changed = id !== L.current().id;
          if (changed) { L.apply({ seat: id }); haptic("success"); }
          toggleX("seat", false);
          paint();
          const row = set && set.querySelector('[data-ob="seat"]');
          if (row) row.focus({ preventScroll: true });
          /* rule 63: the toast confirms the Seat row it changed, so it rests beside that row */
          if (changed && x) ui.toast(`Seat set to ${x.label.toLowerCase()}`, { icon: "check", from: row || card, near: row || null });
          return;
        }
        const control = e.target.closest("[data-ai-control]");
        if (control) {
          const name = control.dataset.aiControl;
          SG.aiPolicy.set(name, !SG.aiPolicy[name]()).then((saved) => {
            if (!saved && control.isConnected) ui.toast("AI setting could not be saved.", { near: control });
          });
          return;
        }
        const b = e.target.closest && e.target.closest("[data-ob]");
        if (!b || !L) return;
        const k = b.getAttribute("data-ob");
        e.preventDefault();
        if (k === "signin") { SG.auth.enter().catch(() => {}); return; } /* the page reloads as the reader */
        if (k === "signout") { SG.auth.signOut({ button: b }); return; }
        if (k === "delete-account" && canDelete()) { deleteDialog(b); return; }
        if (k === "account") return;
        if (k === "org") { SG.auth.switchOrg(); return; }
        if (k === "member") { if (SG.member && SG.member.pick) SG.member.pick(b, paint); return; }
        if (k === "seat") {
          toggleX("seat");
          if (b.getAttribute("aria-expanded") === "true") b.parentElement.scrollIntoView({ block: "nearest" });
        }
        else if (k === "links") { if (!inApp()) linksSheet(b); }
        else if (k === "mail-log") {
          const r = stack(`<div data-ob-mlog><p class="ob-line" data-ui>Loading the log.</p></div>`, "Emails sent", b);
          SG.platform.get("/me/org-mail/log?limit=100").then((res) => {
            const el = r.panel.querySelector("[data-ob-mlog]");
            if (el) el.innerHTML = res.ok ? mailLog(res.body) : `<p class="ob-line" data-ui>The log did not load. Try again when you are online.</p>`;
          });
        }
        else if (k === "audit-log") {
          const r = stack(`<div data-ob-alog><p class="ob-line" data-ui>Loading the log.</p></div>`, "Activity log", b);
          SG.platform.get("/org/audit?limit=200").then((res) => {
            const el = r.panel.querySelector("[data-ob-alog]");
            if (el) el.innerHTML = res.ok ? auditLog(res.body) : `<p class="ob-line" data-ui>The log did not load. Try again when you are online.</p>`;
          });
          r.panel.addEventListener("click", (e) => {
            const c = e.target.closest && e.target.closest("[data-ob-audit-csv]");
            if (!c) return;
            c.disabled = true;
            SG.platform.download("/org/audit.csv", `stategov-activity-log-${stamp()}.csv`).then((res) => {
              c.disabled = false;
              if (!res.ok && res.error !== "feature_not_entitled") ui.toast("The log did not download. Try again.", { from: c });
            });
          });
        }
        else if (k === "org-export") {
          if (b.getAttribute("aria-busy") === "true") return;
          b.setAttribute("aria-busy", "true");
          ui.toast("Preparing your export", { from: b });
          SG.platform.download("/org/export", `stategov-export-${stamp()}.zip`).then((res) => {
            b.removeAttribute("aria-busy");
            if (res.error === "feature_not_entitled") return;
            ui.toast(res.ok ? "Export downloaded" : "The export did not download. Try again.", { icon: res.ok ? "check" : undefined, from: b });
          });
        }
        else if (k === "feedback" || k === "sources" || k === "calendar-sync" || k === "diag") {
          toggleX(k);
          if ((k === "feedback" || k === "calendar-sync") && b.getAttribute("aria-expanded") === "true") b.parentElement.scrollIntoView({ block: "nearest" });
        }
        else if (k === "app-feedback") { if (SG.appFeedback) SG.appFeedback.start(b); }
        else if (k === "digest-preview") {
          const r = stack(`<div data-ob-dpv><p class="ob-line" data-ui>Loading the preview.</p></div>`, "Evening digest", b);
          SG.platform.get("/me/digest/preview").then((res) => {
            const el = r && r.panel && r.panel.querySelector("[data-ob-dpv]");
            if (!el) return;
            const v = res.ok && res.body && typeof res.body.html === "string" ? res.body : null;
            if (!v) { el.innerHTML = `<p class="ob-line" data-ui>${esc("The preview did not load. Try again when you are online.")}</p>`; return; }
            el.innerHTML = (v.empty ? `<p class="ob-line" data-ob-dpv-empty data-ui>Nothing new yet today, so no digest would go out.</p>` : "") +
              `<dl class="aa-pv-h"><dt data-ui>To</dt><dd data-ui>${esc(v.to || (SG.account && SG.account.email) || "You")}</dd><dt data-ui>Subject</dt><dd data-ui>${esc(v.subject || "Evening digest")}</dd></dl>` +
              `<div class="aa-mail"><iframe class="aa-mail-f" title="${esc(v.subject || "Evening digest")}" sandbox srcdoc="${esc(v.html)}"></iframe></div>`;
          });
        }
        else if (MAPPED[k]) mappedSheet(k, b);
      };
      if (SG.auth) SG.auth.ready().then((on) => { if (on && token === seq) paint(); });
      rec.panel.addEventListener("click", onClick);
      const offMember = SG.on("member", paint);
      /* GET /me answered with other entitlements: the Plan row and Access diagnostics follow, keeping diagnostics open */
      const paintAccess = () => {
        const slot = set && set.querySelector("[data-st-access-slot]");
        if (!slot) return;
        const open = slot.querySelector("[data-st-diag]")?.getAttribute("data-open") === "true";
        slot.innerHTML = accessRows();
        if (open) toggleX("diag", true);
      };
      const offFeatures = SG.on("features", () => { paintAccess(); if (token === seq) schedulePaintAl(); });
      const off = SG.on("seg", (ev) => { if (ev && alSeg(ev)) haptic("selection"); });

      /* signed in: the email switch, unified daily summary, and watch-list overrides repaint the streamlined Alerts view */
      const paintEmail = () => { if (token === seq) schedulePaintAl(); };
      const paintAcct = () => { if (token === seq) schedulePaintAl(); };
      const paintDigest = () => { if (token === seq) schedulePaintAl(); };
      const digestIn = (b) => (b && typeof b.enabled === "boolean" && Number.isInteger(b.hour) ? b : null);
      if (acctOn() && SG.account) {
        digestState = "loading";
        SG.platform.get("/me/digest").then((r) => {
          if (token !== seq) return;
          const d = r.ok ? digestIn(r.body) : null;
          /* 404: a server without the evening digest; the row stays away */
          digest = d; digestState = d ? "ok" : r.status === 404 ? "none" : "failed";
          paintDigest();
          if (!d || digestPv !== "idle") return;
          digestPv = "loading";
          SG.platform.get("/me/digest/preview").then((p) => {
            /* 404, a server without the route or a reader with no email address: no Preview row */
            if (token !== seq) return;
            digestPv = p.ok ? "ok" : p.status === 404 ? "none" : "idle";
            if (token === seq) paintDigest();
          });
        });
      }
      const saveDigest = (patch, near) => {
        if (digestState !== "ok" || Object.entries(patch).every(([k, v]) => digest[k] === v)) return;
        digestState = "saving";
        paintDigest();
        SG.platform.put("/me/digest", { enabled: digest.enabled, ...patch }).then((r) => {
          if (token !== seq) return;
          const d = r.ok ? digestIn(r.body) : null;
          digestState = "ok";
          if (d) { digest = d; paintDigest(); return; }
          paintDigest();
          if (r.error === "feature_not_entitled") return;
          ui.toast(r.status === 422 ? "Pick a time from 3 PM to 10 PM." : "Digest setting not saved. Try again when you are online.", { icon: "x", near: set && set.querySelector("[data-ob-digest]") || near || null });
        });
      };
      const onDigestHour = (e) => {
        const el = e.target && e.target.closest && e.target.closest("[data-ob-digest-hour]");
        if (!el || !digest) return;
        const h = Number(el.value);
        if (!Number.isInteger(h) || h === digest.hour) return;
        haptic("selection");
        saveDigest({ hour: h }, el);
      };
      layer.addEventListener("change", onDigestHour);
      if (acctOn()) {
        prefsState = "loading";
        SG.platform.get("/me/preferences").then((r) => {
          if (token !== seq) return;
          if (r.ok && r.body && typeof r.body.email_enabled === "boolean") { prefs = r.body; prefsState = "ok"; }
          else prefsState = "failed";
          paintEmail();
        });
      }
      const saveEmail = async (change) => {
        if (prefsState !== "ok" || change.email_enabled === prefs.email_enabled) return;
        prefsState = "saving";
        paintEmail();
        const result = await SG.platform.patch("/me/preferences", change);
        if (token !== seq) return;
        prefsState = "ok";
        if (result?.ok && typeof result.body?.email_enabled === "boolean") {
          prefs = result.body;
          /* the email column reads the same switch */
          alReload("me");
        } else if (result?.error !== "feature_not_entitled") ui.toast("Email setting not saved. Try again when you are online.", { icon: "x", near: set.querySelector("[data-ob-email]") });
        paintEmail();
      };
      const offAcct = SG.on("seg", (ev) => {
        if (!ev) return;
        const m = /^list-alerts:(.+)$/.exec(ev.name || "");
        const C = college();
        if (m && C && C.isMine(m[1])) {
          haptic("selection");
          C.setAlerts(m[1], ev.value === "All" ? { mode: "all" } : ev.value === "Off" ? { mode: "off" } : { mode: "stages", stages: LIST_MAJOR.slice() });
          const note = set && set.querySelector(`[data-ob-list="${CSS.escape(m[1])}"] [data-ob-list-note]`);
          if (note) note.textContent = C.alertText(m[1]);
        }
      });
      const paintWs = () => {
        const w = set && set.querySelector("[data-ob-ws]");
        if (w) { w.textContent = wsLine(); w.hidden = !w.textContent; }
        else if (db(() => SG.workspace.isOrg(), false) && set && set.querySelector(".st-me")) paint(); /* the organization became known */
        paintAcct();
      };
      const offSync = [SG.on("sync", paintWs), SG.on("workspace", (p) => { if (p?.what === "me") paintAccess(); if (p && (p.what === "status" || p.what === "me")) paintWs(); }), SG.on("inbox", paintAcct), SG.on("college", (p) => { if (p && p.from === "sync") paintAcct(); })];

      return {
        title: "Settings",
        tab: "settings",
        cleanup() {
          seq++;
          document.removeEventListener("keydown", onKey);
          document.removeEventListener("focusin", keepFocus);
          if (layer.parentNode) layer.parentNode.removeChild(layer);
          if (isolate) background.inert = false;
          if (location.hash === prev) requestAnimationFrame(() => requestAnimationFrame(() => {
            if (location.hash !== prev || document.activeElement !== document.body) return;
            const targets = [opener, fromMenu && host.querySelector("[data-menu-tab]"),
              ...host.querySelectorAll('a[href="#/settings"], [data-act="you"]'), host.querySelector("[data-menu-tab]")];
            const target = targets.find((e) => e && e !== document.body && !e.closest("[inert]") && e.getClientRects().length);
            target?.focus({ preventScroll: true });
          }));
          if (typeof below.cleanup === "function") { try { below.cleanup(); } catch (e) { console.error(e); } }
          if (typeof off === "function") off();
          offMember();
          if (typeof offFeatures === "function") offFeatures();
          offPolicy();
          if (typeof offAcct === "function") offAcct();
          layer.removeEventListener("change", onDigestHour);
          layer.removeEventListener("change", alChange);
          window.removeEventListener("resize", onNavResize);
          if (nav) nav.removeEventListener("scroll", onNavScroll);
          if (navRo) navRo.disconnect();
          if (navRaf1) cancelAnimationFrame(navRaf1);
          if (navRaf2) cancelAnimationFrame(navRaf2);
          document.removeEventListener("visibilitychange", onVis);
          alOffs.forEach((f) => f());
          closeDrawer();
          offSync.forEach((f) => f());
          rec.panel.removeEventListener("click", onClick);
        },
      };
    },
  });
})();
