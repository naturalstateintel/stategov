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
  /* ---------- Alerts (F-140): one policy, seven categories by four channels, one digest schedule (core/alert-policy.js).
     My alerts for everyone; Org defaults and Team for an organization's owners and admins (and the sample organization,
     Demo). Tabs ride the hash: #/settings?section=alerts&tab=my|org|team&member=<id> ---------- */
  const AP = () => SG.alertPolicy;
  let al = null;
  const AL_TABS = [{ value: "my", label: "My alerts" }, { value: "org", label: "Org defaults" }, { value: "team", label: "Team" }];
  const AL_BADGE = { inheriting: "Inheriting", custom: "Custom", admin_set: "Admin-set" };
  const AL_WHY = { org: "Locked by org admin", admin: "Set by admin" };
  /* the open lock: the kit's lock with its shackle lifted */
  const openLock = `<svg class="sg-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 016.7-1.4"/></svg>`;
  const vh = (t) => `<span class="st-al-vh">${esc(t)}</span>`;
  const alClient = (view) => (view === "org" ? AP().client("org") : view === "member" ? AP().memberClient(al.member) : AP().client("me"));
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
  const alCell = (m, view, c, ch) => {
    const x = m.cells[c.key][ch.key], label = `${c.label}, ${ch.label}`, key = `${view}:${c.key}:${ch.key}`;
    const ids = `data-cat="${c.key}" data-ch="${ch.key}" data-al-key="${esc(key)}"`;
    let ctl;
    if (chLocked(ch.key) && x.cadence === "off") ctl = `<button type="button" class="st-al-fixed st-al-up" data-al-upgrade="${PLAN_CH[ch.key]}" data-al-key="${esc(key)}:up" aria-label="${esc(`${label}, upgrade to Pro`)}" title="Pro">${ui.icon("lock")}<span data-ui>Pro</span></button>`;
    else if (!editableBy(view, x)) ctl = alFixed(AP().CADENCE[x.cadence], x.orgLock ? AL_WHY.org : AL_WHY.admin);
    else if (ch.key === "in_app") {
      const on = x.cadence === "immediate";
      /* the inbox's own filter follows this switch (SG.alertState), so it carries that filter's event id */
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
    return `<td class="st-al-c"${state ? ` data-state="${state}"` : ""}><span class="st-al-chl" aria-hidden="true" data-ui>${esc(ch.label)}</span><span class="st-al-cc">${ctl}${blk}${dot}${lock}</span></td>`;
  };
  /* a channel's readiness beside its name: what stops it and the one action that fixes it */
  const alReady = (m, view, ch, where = "") => {
    const r = m.readiness;
    if (!r || view === "org" || ch.key === "in_app") return "";
    const act = (label, attr) => view === "me" ? ui.button(label, { kind: "quiet", size: "s", cls: "st-al-ra", attrs: `${attr} data-al-key="${view}:${attr}${where}"` }) : "";
    if (chLocked(ch.key) && !(ch.key === "sms" && r.sms.state === "ok")) return view === "me" ? `<span class="st-al-rd" data-al-ready="${ch.key}">${upBtn(PLAN_CH[ch.key], "Upgrade", where)}</span>` : "";
    if (ch.key === "email" && r.email.state === "suppressed") return `<span class="st-al-rd" data-al-ready="email"><span data-ui>Unsubscribed</span>${act("Resubscribe", "data-al-resub")}</span>`;
    const rd = (k, inner) => `<span class="st-al-rd" data-al-ready="${k}">${inner}</span>`;
    if (ch.key === "sms" && r.sms.state === "opted_out") return rd("sms", `<span data-ui>Opted out</span>${act("Re-enable SMS", "data-al-phone")}`);
    if (ch.key === "sms" && r.sms.state === "none") return rd("sms", view === "me" ? act("Add phone", "data-al-phone") : `<span data-ui>No phone</span>`);
    if (ch.key === "sms" && view === "me") return rd("sms", `${r.sms.masked ? `<span data-ui>${esc(r.sms.masked)}</span>` : ""}${act("Manage", "data-al-phone")}`);
    if (ch.key === "push" && r.push.state === "none") return rd("push", view === "me" ? act("Enable", "data-al-push") : `<span data-ui>No device</span>`);
    if (ch.key === "push" && view === "me") return rd("push", act(r.push.count === 1 ? "1 device" : `${r.push.count} devices`, "data-al-push"));
    return "";
  };
  /* on the phone each category is one row that names what reaches you and opens to its four channels */
  const alSummary = (m, c) => AP().CHANNELS.map((ch) => {
    const x = m.cells[c.key][ch.key].cadence;
    return x === "off" ? "" : ch.key === "in_app" ? ch.label : `${ch.label} ${AP().CADENCE[x].toLowerCase()}`;
  }).filter(Boolean).join(" · ") || "Off";
  const alRowHead = (m, view, c) => {
    const k = `${view}:${c.key}`, open = al.open.has(k), xs = AP().CHANNELS.map((ch) => m.cells[c.key][ch.key]);
    /* what the open row would show at a glance: a channel that cannot deliver, a locked cell, a change from the default */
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
    const CH = AP().CHANNELS;
    const heads = CH.map((ch) => `<th scope="col"><span class="st-al-chn" data-ui>${esc(ch.label)}</span>${alReady(m, view, ch)}</th>`).join("");
    const strip = CH.map((ch) => alReady(m, view, ch) ? `<li><span class="st-al-chn" data-ui>${esc(ch.label)}</span>${alReady(m, view, ch, ":strip")}</li>` : "").join("");
    return (strip ? `<ul class="st-al-rdm">${strip}</ul>` : "") +
      `<table class="st-al-mx" data-al-mx="${view}" aria-label="Alerts by category and channel"><thead><tr><th scope="col"><span class="st-al-vh">Category</span></th>${heads}</tr></thead><tbody>` +
      AP().CATEGORIES.map((c) => `<tr${al.open.has(`${view}:${c.key}`) ? " data-open" : ""}><th scope="row">${alRowHead(m, view, c)}</th>${CH.map((ch) => alCell(m, view, c, ch)).join("")}</tr>`).join("") + `</tbody></table>`;
  };
  const timeIn = (attr, value, label, dis) => `<input type="time" class="st-al-time" ${attr} data-al-key="${esc(attr)}" value="${esc(value)}" aria-label="${esc(label)}"${dis}>`;
  const alSched = (m, view) => {
    const s = m.schedule, fixed = !editableBy(view, s), dis = fixed ? " disabled" : "", k = (x) => `${view}:${x}`;
    const times = s.frequency === "hourly" ? "" : s.frequency === "twice_daily"
      ? timeIn(`data-al-time="0"`, s.times[0], "First digest time", dis) + timeIn(`data-al-time="1"`, s.times[1], "Second digest time", dis)
      : timeIn(`data-al-time="0"`, s.times[0], "Digest time", dis);
    const day = s.frequency === "weekly" ? ui.select(AP().WEEKDAYS, s.weekday, { ghost: true, label: "Digest day", disabled: fixed, cls: "st-al-sel", attrs: `data-al-weekday data-al-key="${k("weekday")}"` }) : "";
    const q = s.quiet_hours;
    const lock = view === "org" || (view === "member" && !s.orgLock)
      ? alLock(view, k("sched-lock"), "the digest schedule", view === "org" ? s.orgLock : s.memberLock, "data-al-slock")
      : fixed ? `<span class="st-al-fixed" title="Locked by organization admin">${ui.icon("lock")}${vh("Locked by organization admin")}</span>` : "";
    return `<div class="st-al-sch" data-al-sched role="group" aria-label="Digest schedule"${fixed ? ' data-state="locked"' : ""}>` +
      `<span class="st-al-sch-h" data-ui>Digest</span>` +
      `<span class="st-al-sch-f">${ui.select(AP().FREQUENCIES, s.frequency, { ghost: true, label: "Digest frequency", disabled: fixed, cls: "st-al-sel", attrs: `data-al-freq data-al-key="${k("freq")}"` })}${day}${times}</span>` +
      `<span class="st-al-sch-q">${ui.switch({ label: "Quiet hours", on: !!q.enabled, manual: true, disabled: fixed, attrs: `data-al-quiet data-al-key="${k("quiet")}"` })}` +
      (q.enabled ? timeIn(`data-al-qstart`, q.start, "Quiet hours start", dis) + timeIn(`data-al-qend`, q.end, "Quiet hours end", dis) : "") + `</span>${lock}</div>`;
  };
  const alOverrides = (m, view) => view !== "org" && (Object.values(m.cells).some((row) => Object.values(row).some((x) => /^(user_override|admin_set)$/.test(x.source) || (view === "member" && x.source === "admin_locked")))
    || /^(user_override|admin_set)$/.test(m.schedule.source) || (view === "member" && m.schedule.source === "admin_locked"));
  const alTop = (m, view) => {
    const push = !!(m.readiness && m.readiness.push.state === "ok");
    const reset = alOverrides(m, view) ? ui.button(m.inOrg || view === "member" ? "Reset to org defaults" : "Reset to defaults", { kind: "secondary", size: "s", cls: "st-al-reset", attrs: `data-al-reset data-al-key="${view}:reset"` }) : "";
    /* the preset strip under the scope tabs: named, so scope and cadence never read as two of the same control */
    return `<div class="st-al-top"><span class="st-al-k" aria-hidden="true" data-ui>Cadence preset</span>` +
      `${ui.seg(AP().PRESETS.map((p) => ({ value: p.key, label: p.label, attrs: `data-al-key="${view}:preset:${p.key}"` })), AP().presetOf(m.cells, { push }), { name: `al-preset:${view}`, aria: "Cadence preset" })}${reset}</div>`;
  };
  const alErr = (C) => `<p class="st-al-err" data-al-err role="alert" data-ui${C.error ? "" : " hidden"}>${esc(C.error || "")}</p>`;
  const alPolicy = (C, view) => {
    const m = C.model;
    if (!m) return `<p class="st-note" data-al-loading data-ui>${C.state === "loading" ? "Loading alerts" : "Alerts did not load."}</p>`;
    return `<div class="st-al-pol" data-al-view="${view}"${C.busy ? ' aria-busy="true"' : ""}>${alTop(m, view)}${alSched(m, view)}${alErr(C)}${alMatrix(m, view)}</div>`;
  };
  /* the Team tab: one row per member, their policy and what each channel can reach */
  const alPill = (k, label, p) => {
    const st = p.blocked ? "blocked" : p.ready ? "ok" : "none";
    const word = st === "ok" ? "ready" : st === "blocked" ? (k === "email" ? "suppressed" : "opted out") : "not set up";
    return `<span class="st-al-pill" data-state="${st}" title="${esc(`${label} ${word}`)}"><span data-ui>${esc(label)}</span>${vh(" " + word)}</span>`;
  };
  const alMemberRows = () => {
    const list = (al.members && al.members.members) || [];
    const q = al.q.trim().toLowerCase();
    const rows = list.filter((m) => !q || `${m.name} ${m.email} ${m.role}`.toLowerCase().includes(q));
    if (!rows.length) return `<li class="st-al-none" data-ui>${list.length ? "No matching members" : al.members ? "No members" : "Loading members"}</li>`;
    return rows.map((m) => `<li><button type="button" class="st-al-m" data-al-member="${esc(m.id)}" data-al-key="team:${esc(m.id)}" aria-haspopup="dialog">` +
      ui.initials({ id: m.id, name: m.name, initials: m.initials, src: m.src }, { size: "md" }) +
      `<span class="st-al-mt"><span class="st-al-mn"><span${tag(m.src)}>${esc(m.name)}</span>${m.me ? `<span class="tm-you" data-ui>You</span>` : ""}</span>` +
      (m.role ? `<span class="st-al-mr"${tag(m.src)}>${esc(m.role)}</span>` : "") + `</span>` +
      `<span class="st-al-badge" data-status="${esc(m.status)}" data-ui>${AL_BADGE[m.status]}</span>` +
      `<span class="st-al-pills">${alPill("email", "Email", m.channels.email)}${alPill("sms", "SMS", m.channels.sms)}${alPill("push", "Push", m.channels.push)}</span></button></li>`).join("");
  };
  const alTeam = () => `<div class="st-al-team" data-al-view="team">` +
    `<input type="search" class="sg-input st-al-q" data-al-search data-al-key="team:search" placeholder="Search members" aria-label="Search members" autocomplete="off" value="${esc(al.q)}">` +
    `<ul class="st-al-ml" data-al-ml aria-label="Members">${alMemberRows()}</ul></div>`;
  const alRoot = () => {
    if (!al || !SG.alertPolicy) return "";
    const tab = alTabNow();
    /* scope is the page's underline tabs (.pg-tabs); the tab pattern's keys come from SG.ui.tabs (arrows, Home, End) */
    const tabs = alCanOrg() ? `<div class="pg-tabrow st-al-tabs"><div class="pg-tabs" role="tablist" data-tabs aria-label="Alert settings">` +
      AL_TABS.map((x) => `<button type="button" class="pg-tab" role="tab" id="st-al-tab-${x.value}" data-tab="${x.value}" data-al-tab="${x.value}" data-al-key="tab:${x.value}"` +
        ` aria-selected="${x.value === tab}" aria-controls="st-al-panel" tabindex="${x.value === tab ? 0 : -1}" data-ui>${esc(x.label)}</button>`).join("") +
      `</div>${alDemo() ? `<div class="pg-tabs-end">${ui.flag("demo")}</div>` : ""}</div>` : "";
    const panel = tab === "team" ? alTeam() : alPolicy(tab === "org" ? AP().client("org") : al.me, tab === "org" ? "org" : "me");
    return tabs + (tabs ? `<div class="st-al-panel" id="st-al-panel" role="tabpanel" aria-labelledby="st-al-tab-${tab}">${panel}</div>` : panel);
  };
  /* the member drawer: that member's matrix and schedule, their consent blocks, and a way to the org lock that holds a cell */
  /* the member's own consent, read-only: an admin sees it and cannot change it. [state, channel, words] */
  const smsStatus = sms => sms.state === "opted_out" ? ["blocked", "Text", "SMS opted out (STOP)"] : sms.state === "ok" ? ["ok", "Text", sms.masked ? `Verified · ${sms.masked}` : "Verified"] : ["blocked", "Text", "No phone verified"];
  const CONSENT = (r) => [
    r.email.state === "suppressed" && ["blocked", "Email", "Email suppressed"],
    smsStatus(r.sms),
    r.push.state === "ok" ? ["ok", "Push", r.push.count === 1 ? "1 active device" : `${r.push.count} active devices`] : ["blocked", "Push", "No push device"],
  ].filter(Boolean);
  const alDrawer = (C, m) => {
    const who = `<div class="st-ald-h">${ui.initials({ id: m.id, name: m.name, initials: m.initials, src: m.src }, { size: "lg" })}<span class="st-ald-t"><span class="st-ald-n"><span${tag(m.src)}>${esc(m.name)}</span>${m.src && alDemo() ? ui.flag("demo") : ""}</span>` +
      (m.role ? `<span class="st-al-mr"${tag(m.src)}>${esc(m.role)}</span>` : "") + `</span><span class="st-al-badge" data-status="${esc(m.status)}" data-ui>${AL_BADGE[m.status]}</span></div>`;
    if (!C.model) return who + `<p class="st-note" data-ui>${C.state === "loading" ? "Loading alerts" : "Alerts did not load."}</p>`;
    const ready = C.model.readiness ? CONSENT(C.model.readiness) : [];
    const anyOrg = Object.values(C.model.cells).some((row) => Object.values(row).some((x) => x.orgLock)) || C.model.schedule.orgLock;
    return who + (ready.length ? `<ul class="st-ald-blk" aria-label="Channel readiness">${ready.map(([st, ch, w]) => `<li class="st-al-pill" data-state="${st}" data-ch="${ch.toLowerCase()}" title="${esc(`${ch}: ${w}`)}">${st === "ok" ? vh(ch + ": ") : ""}<span data-ui>${esc(w)}</span></li>`).join("")}</ul>` : "") +
      (anyOrg ? `<p class="st-ald-org">${ui.button("Change in Org defaults", { kind: "secondary", size: "s", icon: "lock", cls: "st-al-ra", attrs: 'data-al-jump-org data-al-key="member:jump"' })}</p>` : "") +
      alPolicy(C, "member");
  };
  const listRows = () => {
    const C = college();
    const mine = C ? C.lists().filter((l) => l.mine) : [];
    if (!mine.length) return "";
    return `<div class="st-al-sec"><h3 class="st-sub-h" data-ui>Per-watch-list overrides</h3><div class="st-rows">` + mine.map((l) =>
      SR({ icon: "list", label: l.name, labelSrc: l.src, sub: C.alertText(l.id), subAttrs: `data-ob-list-note${tag(l.src)}`, attrs: `data-ob-list="${esc(l.id)}"`,
        /* an organization's lists alert as the organization set them: a viewer reads the level, an editor changes it */
        seg: SG.canWrite() ? ui.seg([{ value: "All", label: "All" }, { value: "Major", label: "Major" }, { value: "Off", label: "Off" }], listLevel(C, l.id), { name: `list-alerts:${l.id}`, aria: `Alerts for ${l.name}`, wide: true }) : "" })).join("") + `</div></div>`;
  };
  const SYNC_LINE = {
    offline: "No connection.",
    unavailable: "Your account could not be reached.",
    error: "Your account could not be reached.",
  };
  /* in an organization (core/workspace.js): a plain line when something did not save, or what a viewer can do */
  const wsLine = () => {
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
      `<details class="st-x" data-st-diag><summary class="st-r"><span class="st-r-ic" aria-hidden="true">${ui.icon("lock")}</span>` +
      `<span class="st-r-t"><span class="st-r-l" data-ui>Access diagnostics</span></span>` +
      `<span class="st-r-v"><span class="st-r-go" aria-hidden="true">${ui.icon("chev")}</span></span></summary>` +
      `<div class="st-x-b"><div class="st-rows">${rows}</div></div></details></div>`;
  };

  const body = (L) => {
    const s = L.current();
    const me = db(() => SG.db.team.me, null), firm = db(() => SG.db.team.firm, null);
    const mates = db(() => SG.db.team.teammates, []) || [];
    const app = inApp();
    const acct = SG.account;
    const authOn = !!(SG.auth && SG.auth.available());
    /* Sign out shows only with a session to end, and not in the phone apps */
    const session = db(() => !!(SG.auth && typeof SG.auth.signedIn === "function" && SG.auth.signedIn()), false);
    const canOut = !app && session;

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

    /* Alerts: the level and what Major means, then (signed in) the inbox, email, the send log and each watch list */
    const W = SG.workspace, admin = !!(acctOn() && W && W.isOrg() && W.canAdmin());
    const n = acctOn() ? db(() => SG.inbox.unread(), 0) : 0;
    const delivery = acctOn()
      ? `<div data-ob-email>${emailRow()}</div><div data-ob-digest>${digestRow()}</div>` +
        SR({ icon: "doc", label: "Emails sent", value: "Delivery log", ob: "mail-log" }) +
        (can("alerts") ? `<div data-ob-acct>` + SR({ icon: "list", label: "Alerts inbox", value: n ? `${n} new` : "", valueSrc: n ? db(() => SG.inbox.countSrc(), null) : null, href: "#/alerts", attrs: "data-ob-inbox" }) + `</div>` : "") +
        (admin ? SR({ icon: "clock", label: "Activity log", ob: "audit-log" }) + SR({ icon: "download", label: "Export everything", ob: "org-export" }) : "")
      : app ? "" : SR({ icon: "bell", label: "Alerts go to", value: "In the app", flag: "demo", ob: "push" });
    const alerts = SEC("alerts", "Alerts",
      `<div class="st-prefs" data-mark-scope><div class="st-al" data-al-root>${alRoot()}</div><div class="st-al-mine" data-al-mine${alTabNow() !== "my" ? " hidden" : ""}>` +
      (delivery ? `<div class="st-al-sec"><h3 class="st-sub-h" data-ui>Delivery schedule</h3><div class="st-rows">${delivery}</div></div>` : "") +
      (can("alerts") ? hotTrack() : "") +
      (can("watch_lists") ? `<div data-ob-lists>${listRows()}</div>` : "") +
      (acctOn() ? `<p class="st-note" data-ob-sync data-ui${syncLine() ? "" : " hidden"}>${esc(syncLine())}</p>` : "") + `</div></div>`);
    /* Your seat: the seat (or the legislator), the ask, Local when there are local records, and setup again */
    const mem = acct && SG.member ? SG.member() : null;
    const ask = acct && SG.member && !mem && (s.id === "legislator" || !s.stored)
      ? SR({ icon: "person", label: "Are you a legislator?", ob: "member" }) : "";
    const seat = SEC("seat", "Your seat", `<div class="st-rows">` +
      (mem ? SR({ icon: "person", label: "Legislator", value: mem.display_name, valueSrc: mem.src, ob: "member" })
        : `<div class="st-x" data-st-x>${SR({ icon: "person", label: s.label, value: "Change", ob: "seat", expand: true })}` +
          /* the seats open in place under the row, so a change never stacks a second dialog over Settings */
          `<div class="st-x-b" id="st-x-seat" hidden><div class="ob-seatpick" role="group" aria-label="Seats" data-st-seats>${L.SEATS.map((x) => ui.onboardingSeat(x, { on: x.id === s.id })).join("")}</div></div></div>` + ask) +
      ((db(() => SG.db.local.bodies(), []) || []).length
        ? SR({ icon: "rooms", label: "Local", value: s.place ? s.place.name : "Off", valueSrc: s.place ? s.place.src : null, href: `#/onboarding?step=place&seat=${encodeURIComponent(s.id)}` })
        : "") +
      SR({ icon: "again", label: "Run setup again", href: "#/onboarding" }) + `</div>`);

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

    const connRows = (app || !can("connect_ai") ? "" : SR({ icon: "link", label: "Connect your AI", href: "#/connect" })) +
      (can("reports") ? SR({ icon: "report", label: "Reports and branding", href: "#/reports" }) : "");
    const connect = SEC("connect", "Connections", (connRows ? `<div class="st-rows">${connRows}</div>` : "") +
      `<h3 class="st-sub-h" id="st-ai-heading" data-ui>AI controls</h3><div class="st-rows" role="group" aria-labelledby="st-ai-heading">` +
      aiSwitch("hideSummaries", "Hide AI summaries") + aiSwitch("blockConnectors", "Block AI connectors") + `</div>` +
      `<p class="st-note" data-ai-local data-ui${acct?.org && SG.aiPolicy.deviceOnly() ? "" : " hidden"}>Applies on this device.</p>`);

    const help = SEC("help", "Help and about", `<div class="st-rows">` +
      /* signed in, with the Feedback button on (core/app-feedback.js), the row opens it; otherwise the inline form */
      SR({ icon: "feedback", label: "Send feedback", ob: "app-feedback", attrs: "data-app-feedback" }) +
      (canFeedback() ? `<div class="st-x" data-st-x data-app-feedback-off>${SR({ icon: "ask", label: "Send feedback", ob: "feedback", expand: true })}<div class="st-x-b" id="st-x-feedback" hidden>${feedbackForm()}</div></div>` : "") +
      SR({ icon: "lock", label: "Security and your data", href: "#/security" }) +
      `<div class="st-x" data-st-x>${SR({ icon: "sources", label: "Where this comes from", ob: "sources", expand: true })}<div class="st-x-b" id="st-x-sources" hidden>${STATEMENT()}</div></div>` +
      SR({ icon: "doc", label: "What's new", flag: "demo", ob: "news" }) + `</div>`);

    const out = canOut ? `<div class="st-out">${ui.button("Sign out", { kind: "secondary", attrs: 'data-ob="signout"' })}</div>` : "";
    /* Delete account sits apart at the foot of Account: a quiet bordered danger zone, never a row like the others */
    const danger = canDelete() ? `<div class="st-danger" data-st-danger><span class="st-danger-t"><h3 class="st-danger-h" data-ui>Danger zone</h3>` +
      `<span class="st-danger-s" data-ui>Delete your account, its watch lists and its alerts.</span></span>` +
      `<button type="button" class="st-danger-b" data-ob="delete-account" data-ui>Delete account</button></div>` : "";
    const account = meBlock || danger ? SEC("account", "Account", meBlock + danger) : "";
    return account + alerts + seat + team + display + connect + help + out;
  };
  /* the nav lists the sections the body drew, one pane each: a click shows that pane alone */
  const secsOf = (html) => [...String(html).matchAll(/data-st-sec="([a-z]+)"/g)].map((m) => m[1]);
  const navOf = (ids, cur) => NAV.filter((x) => ids.includes(x.id)).map((x) =>
    `<button type="button" class="st-nav-a" data-st-go="${x.id}" aria-controls="st-${x.id}"${x.id === cur ? ' aria-current="true"' : ""}>${ui.icon(x.icon)}<span data-ui>${esc(x.label)}</span></button>`).join("");

  SG.surface("settings", {
    routes: ["/settings"],
    render(route, root) {
      const L = SG.lane && SG.lane.onboarding;
      const token = ++seq;
      prefs = digest = null;
      prefsState = digestState = digestPv = "idle";
      al = SG.alertPolicy ? { tab: AL_TABS.some((x) => x.value === route.query.tab) ? route.query.tab : "my", member: route.query.member || null, q: "", members: null, me: SG.alertPolicy.client("me"), open: new Set() } : null;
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
      /* the phone sheet's header, once stuck under the status bar, shows the band that fills the bar above it (onboarding.css) */
      const head = layer.querySelector(".st-top");
      const stuck = () => {
        const cs = getComputedStyle(head), at = parseFloat(getComputedStyle(layer).paddingTop) + (parseFloat(cs.top) || 0);
        layer.toggleAttribute("data-st-stuck", layer.scrollTop > 0 && head.getBoundingClientRect().top - layer.getBoundingClientRect().top <= at + 0.5);
      };
      layer.addEventListener("scroll", stuck, { passive: true });
      stuck();
      const rec = { panel: layer };
      const set = layer.querySelector("[data-ob-set]");
      const nav = layer.querySelector("[data-st-nav]");
      /* show one pane: its section alone, its nav item current, the pane scrolled to its top; the address keeps ?section= */
      const showPane = (id, o = {}) => {
        if (!set) return;
        const secs = [...set.querySelectorAll("[data-st-sec]")];
        if (!secs.some((x) => x.getAttribute("data-st-sec") === id)) id = secs[0] ? secs[0].getAttribute("data-st-sec") : "";
        const moved = id !== pane;
        pane = id;
        set.setAttribute("data-st-pane", id);
        secs.forEach((x) => { x.hidden = x.getAttribute("data-st-sec") !== id; });
        if (nav) nav.querySelectorAll("[data-st-go]").forEach((a) => { if (a.getAttribute("data-st-go") === id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
        const cur = nav && nav.querySelector("[aria-current]");
        if (cur && cur.scrollIntoView && !SG.shell.isDesk()) try { cur.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (e) { /* old engines */ }
        if (moved || o.top) { set.scrollTop = 0; if (!SG.shell.isDesk()) layer.scrollTop = 0; }
        if (o.hash !== false && /^#\/settings\b/.test(location.hash)) {
          if (id === "alerts" && al) alHash();
          else { const h = `#/settings?section=${id}`; if (location.hash !== h) try { history.replaceState(history.state, "", h); } catch (e) { /* sandboxed */ } }
        }
      };
      const paint = () => {
        if (!L || !set) return;
        const open = [...set.querySelectorAll("[data-st-x] > [aria-expanded='true']")].map((b) => b.getAttribute("data-ob"));
        const html = body(L);
        set.innerHTML = html;
        if (nav) nav.innerHTML = navOf(secsOf(html), pane);
        open.forEach((k) => toggleX(k, true));
        showPane(pane, { hash: false });
      };
      const toggleX = (k, want) => {
        const b = set && set.querySelector(`[data-st-x] > [data-ob="${k}"]`), x = set && set.querySelector(`#st-x-${k}`);
        if (!b || !x) return;
        const on = want == null ? b.getAttribute("aria-expanded") !== "true" : want;
        b.setAttribute("aria-expanded", String(on));
        x.hidden = !on;
        b.parentElement.toggleAttribute("data-open", on);
      };
      /* ---------- Alerts: the policy clients, the tabs in the hash, the member drawer ---------- */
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
      let drawer = null;
      const memberOf = (id) => ((al && al.members && al.members.members) || []).find((m) => m.id === id) || null;
      const paintDrawer = () => {
        if (!drawer || !drawer.rec.panel.isConnected) return;
        const box = drawer.rec.panel.querySelector("[data-al-drawer]"), m = memberOf(drawer.id);
        if (!box || !m) return;
        const k = box.contains(document.activeElement) ? focusKey() : null;
        box.innerHTML = alDrawer(drawer.C, m);
        refocus(box, k);
      };
      const paintList = () => {
        const ml = set && set.querySelector("[data-al-ml]");
        if (!ml) return;
        const k = ml.contains(document.activeElement) ? focusKey() : null;
        ml.innerHTML = alMemberRows();
        refocus(ml, k);
      };
      const paintAl = () => {
        const el = set && set.querySelector("[data-al-root]");
        if (!el) return;
        const k = el.contains(document.activeElement) ? focusKey() : null;
        el.innerHTML = alRoot();
        const mine = set.querySelector("[data-al-mine]");
        if (mine) mine.hidden = alTabNow() !== "my";
        const phone = set.querySelector("[data-hot-phone]");
        if (phone) {
          const phoneKey = phone.contains(document.activeElement) ? focusKey() : null;
          phone.innerHTML = hotPhone();
          refocus(phone, phoneKey);
        }
        refocus(el, k);
        paintDrawer();
      };
      const watch = (C) => {
        if (C && !subbed.has(C)) { subbed.add(C); alOffs.push(C.on(() => { if (token === seq) paintAl(); })); }
        return C;
      };
      const alReload = (kind) => { if (kind === "me" && al && al.me) al.me.load(true); };
      const alLoadMembers = () => SG.alertPolicy.members().then((r) => { if (token !== seq) return r; al.members = r; paintList(); paintDrawer(); return r; });
      const closeDrawer = () => { if (drawer) { const d = drawer; drawer = null; ui.closeLayer(d.rec); } };
      const openDrawer = (id, from) => {
        const m = memberOf(id);
        if (!m) return;
        closeDrawer();
        al.member = id;
        alHash();
        const C = watch(SG.alertPolicy.memberClient(id));
        const rec2 = ui.sheet(`<div class="st-ald" data-al-drawer data-mark-scope>${alDrawer(C, m)}</div>`, {
          title: "Member alerts", label: `Alert settings for ${m.name}`, as: asNow(),
          from: from || set.querySelector(`[data-al-member="${CSS.escape(id)}"]`) || set,
          onClose: () => { if (drawer && drawer.rec === rec2) { drawer = null; al.member = null; if (token === seq) alHash(); } },
        });
        rec2.panel.classList.add("st-ald-p");
        rec2.panel.addEventListener("click", alClick);
        rec2.panel.addEventListener("change", alChange);
        drawer = { rec: rec2, C, id };
        C.load(true);
      };
      const setTab = (t) => {
        if (!al) return;
        al.tab = AL_TABS.some((x) => x.value === t) ? t : "my";
        if (al.tab !== "team") al.member = null;
        if (al.tab === "org") watch(SG.alertPolicy.client("org")).load(true);
        if (al.tab === "team" && !al.members) alLoadMembers();
        paintAl();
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
      /* a member's edit changes their badge in the list */
      const after = (C, view, op) => { const p = C.apply(op); if (view === "member" || view === "org") p.then(() => { if (token === seq && al.members) alLoadMembers(); }); return p; };
      const alSeg = (ev) => {
        if (!al) return false;
        if (ev.name === "al-tab") { setTab(ev.value); return true; }
        const m = /^al-preset:(me|org|member)$/.exec(ev.name || "");
        if (!m) return false;
        after(alClient(m[1]), m[1], { type: "preset", key: ev.value });
        return true;
      };
      const alClick = (e) => {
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
        const t = e.target.closest && e.target.closest("button[data-al-cell], button[data-al-quiet], [data-al-lock], [data-al-slock], [data-al-reset], [data-al-resub], [data-al-phone], [data-al-push], [data-al-member], [data-al-jump-org]");
        if (!t || !al) return false;
        e.preventDefault();
        const view = (t.closest("[data-al-view]") || {}).getAttribute?.("data-al-view") || "me";
        const C = view === "team" ? null : alClient(view);
        if (t.disabled) return true;
        if (t.hasAttribute("data-al-cell")) { haptic("selection"); after(C, view, { type: "cell", cat: t.dataset.cat, ch: t.dataset.ch, cadence: t.getAttribute("aria-checked") === "true" ? "off" : "immediate" }); }
        else if (t.hasAttribute("data-al-quiet")) {
          const s = C && C.model && C.model.schedule;
          if (s) { haptic("selection"); after(C, view, { type: "schedule", patch: { quiet_hours: { ...s.quiet_hours, enabled: t.getAttribute("aria-checked") !== "true" } } }); }
        }
        else if (t.hasAttribute("data-al-lock")) { haptic("selection"); after(C, view, { type: "lock", cat: t.dataset.cat, ch: t.dataset.ch, locked: t.getAttribute("aria-pressed") !== "true" }); }
        else if (t.hasAttribute("data-al-slock")) { haptic("selection"); after(C, view, { type: "scheduleLock", locked: t.getAttribute("aria-pressed") !== "true" }); }
        else if (t.hasAttribute("data-al-reset")) {
          after(C, view, { type: "reset" }).then(() => {
            const box = view === "member" && drawer ? drawer.rec.panel : set;
            const pre = box && box.querySelector(`[data-seg="al-preset:${view}"] button`);
            if (pre && document.activeElement === document.body) pre.focus({ preventScroll: true });
          });
        }
        else if (t.hasAttribute("data-al-resub")) al.me.resubscribe();
        else if (t.hasAttribute("data-al-phone")) smsSheet(t);
        else if (t.hasAttribute("data-al-push")) pushSheet(t);
        else if (t.hasAttribute("data-al-member")) openDrawer(t.getAttribute("data-al-member"), t);
        else if (t.hasAttribute("data-al-jump-org")) {
          closeDrawer();
          setTab("org");
          set.querySelector('[data-al-tab="org"]')?.focus({ preventScroll: true });
        }
        return true;
      };
      const alChange = (e) => {
        const t = e.target, pol = t && t.closest && t.closest("[data-al-view]");
        if (!pol || !al) return;
        const view = pol.getAttribute("data-al-view");
        if (view === "team") return;
        const C = alClient(view), s = C.model && C.model.schedule;
        let op = null;
        if (t.matches("select[data-al-cell]")) op = { type: "cell", cat: t.dataset.cat, ch: t.dataset.ch, cadence: t.value };
        else if (!s) return;
        else if (t.matches("[data-al-freq]")) op = { type: "schedule", patch: { frequency: t.value, times: t.value === "twice_daily" ? [s.times[0] || "07:30", s.times[1] || "17:30"] : s.times.length ? s.times : ["07:30"] } };
        else if (t.matches("[data-al-time]")) {
          if (!/^\d\d:\d\d$/.test(t.value)) return;
          const times = s.times.slice(); times[+t.getAttribute("data-al-time")] = t.value;
          op = { type: "schedule", patch: { times } };
        }
        else if (t.matches("[data-al-weekday]")) op = { type: "schedule", patch: { weekday: +t.value } };
        else if (t.matches("[data-al-qstart], [data-al-qend]")) {
          if (!/^\d\d:\d\d$/.test(t.value)) return;
          op = { type: "schedule", patch: { quiet_hours: { ...s.quiet_hours, [t.matches("[data-al-qstart]") ? "start" : "end"]: t.value } } };
        }
        if (!op) return;
        haptic("selection");
        after(C, view, op);
      };
      layer.addEventListener("change", alChange);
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
        if (alTabNow() === "org") SG.alertPolicy.client("org").load(true);
        if (alTabNow() === "team") alLoadMembers();
      };
      document.addEventListener("visibilitychange", onVis);
      alOffs.push(SG.on("alert-policy", (ev) => {
        if (!ev || ev.what !== "reset" || token !== seq || !al) return;
        closeDrawer();
        al.members = null;
        al.me = watch(SG.alertPolicy.client("me"));
        paintHot();
        loadHot();
        paintAl();
        al.me.load(true).then(() => {
          if (token !== seq) return;
          if (alTabNow() === "org") watch(SG.alertPolicy.client("org")).load(true);
          if (alTabNow() === "team") alLoadMembers();
          paintAl();
        });
      }));
      if (al && al.me) {
        watch(al.me);
        loadHot();
        al.me.load(true).then(() => {
          if (token !== seq) return;
          if (!alCanOrg()) { al.member = null; paintAl(); return; }
          if (al.tab === "org") watch(SG.alertPolicy.client("org")).load(true);
          paintAl();
          if (al.tab === "team") alLoadMembers().then(() => { if (token === seq && al.member && alTabNow() === "team") openDrawer(al.member, null); });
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
          const feedback = e.target.closest?.("[data-st-x]")?.querySelector(':is([data-ob="feedback"], [data-ob="seat"])[aria-expanded="true"]');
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
        const rows = L.SEATS.map((x) => `<div class="ob-link"><span class="ob-link-t"><a class="ob-link-l" href="#/onboarding?seat=${esc(x.id)}" data-ui>${esc(x.label)}</a></span>` +
          ui.button("Share", { kind: "secondary", size: "s", attrs: `data-ob-copy="${esc(x.id)}" aria-label="Share the ${esc(x.label.toLowerCase())} link"` }) + `</div>`).join("");
        const r = stack(`<div class="ob-card">${rows}</div>`, "Invite links", from);
        r.panel.addEventListener("click", (e) => {
          const b = e.target.closest && e.target.closest("[data-ob-copy]");
          if (!b) return;
          e.preventDefault();
          const x = L.seatOf(b.getAttribute("data-ob-copy"));
          const url = `${location.href.split("#")[0]}#/onboarding?seat=${x.id}`;
          const web = /^https?:/i.test(url);
          /* the share sheet in the apps and where the browser has one, else the clipboard; a file:// link travels as text */
          const said = (how) => {
            if (how === "copied") ui.toast("Link copied", { icon: "link", from: b, near: b });
            else if (how === "none") ui.toast("Sharing is blocked here. Press and hold the link instead.", { icon: "link", from: b, near: b });
          };
          const copy = () => (navigator.clipboard && navigator.clipboard.writeText
            ? navigator.clipboard.writeText(url).then(() => "copied", () => "none") : Promise.resolve("none"));
          try {
            const p = SG.native && typeof SG.native.share === "function"
              ? SG.native.share({ title: `StateGov setup: ${x.label}`, text: web ? `Set up StateGov as ${x.label.toLowerCase()}` : url, url: web ? url : "" })
              : copy();
            Promise.resolve(p).then(said, () => said("none"));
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
            if (!box.hidden && document.activeElement === document.body) box.firstElementChild.focus();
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
        if (k === "signout") { SG.auth.signOut(); return; } /* and back to the sample account */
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
        else if (k === "feedback" || k === "sources") {
          toggleX(k);
          if (k === "feedback" && b.getAttribute("aria-expanded") === "true") b.parentElement.scrollIntoView({ block: "nearest" });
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
        const open = !!slot.querySelector("[data-st-diag][open]");
        slot.innerHTML = accessRows();
        const d = slot.querySelector("[data-st-diag]");
        if (d && open) d.open = true;
      };
      const offFeatures = SG.on("features", paintAccess);
      const off = SG.on("seg", (ev) => { if (ev && alSeg(ev)) haptic("selection"); });

      /* signed in: the email switch and each list's level are the account's */
      const paintEmail = () => { const el = set && set.querySelector("[data-ob-email]"); if (el) el.innerHTML = emailRow(); };
      const paintAcct = () => {
        if (!acctOn() || !set) return;
        const ls = set.querySelector("[data-ob-lists]"); if (ls) ls.innerHTML = can("watch_lists") ? listRows() : "";
        const sy = set.querySelector("[data-ob-sync]"); if (sy) { sy.textContent = syncLine(); sy.hidden = !sy.textContent; }
        const ac = set.querySelector("[data-ob-acct]"), n = db(() => SG.inbox.unread(), 0);
        if (ac) ac.innerHTML = can("alerts") ? SR({ icon: "list", label: "Alerts inbox", value: n ? `${n} new` : "", valueSrc: n ? db(() => SG.inbox.countSrc(), null) : null, href: "#/alerts", attrs: "data-ob-inbox" }) : "";
      };
      const paintDigest = () => { const el = set && set.querySelector("[data-ob-digest]"); if (el) el.innerHTML = digestRow(); };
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
