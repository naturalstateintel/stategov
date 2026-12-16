/* SG.alertPolicy: one alert policy for every channel (docs/specs/unified-alert-control.md, sections 1 and 2).

   Seven categories by four channels; each cell holds one cadence (off, immediate or digest; in-app has no digest).
   One digest schedule per policy. Precedence per cell, and for the schedule as a unit: an org lock, then an admin
   lock on the member, then the member's own value (set by the member or by an admin), then the org default, then the
   system default (Daily Brief). Consent beats every lock: a suppressed address, an unverified or STOPped phone and a
   reader with no push device keep their cadence but are reported deliverable: false with a blocked_reason.

   AP.resolve(orgPolicy, memberPolicy, consent) is the pure resolver. AP.client(subject) is the hydrated policy for
   "me", "org" or one member (GET and PATCH /me/alert-policy, /org/alert-policy, /org/members/{id}/alert-policy), with
   an account and organization scoped cache, optimistic edits, and a rollback to the last committed state on a 403
   rule_locked_by_org or a failed write. A server without the routes (404) or the sample account keeps the policy in
   SG.store; the sample account's organization and members are demo records. Signed in without the routes, the email
   column reads and writes /me/preferences (its per-event cadences) and in-app drives SG.alertState for the inbox. */
(function () {
  "use strict";
  const SG = window.SG;
  const AP = (SG.alertPolicy = {});
  const clone = (x) => JSON.parse(JSON.stringify(x == null ? null : x));
  const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
  const db = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };

  /* ---------- the domain ---------- */
  AP.CATEGORIES = [
    { key: "agendas", label: "Agendas", types: ["agenda_published", "agenda_revised", "agenda_changed"], legacy: "agenda" },
    { key: "hearings", label: "Hearings", types: ["hearing_scheduled"], legacy: "agenda" },
    { key: "bill_moves", label: "Bill movement", types: ["status_changed", "important_action", "vote_recorded", "recommended_for_study"], legacy: "status" },
    { key: "amendments", label: "Amendments", types: ["amendment_filed", "agenda_amendment"], legacy: "amend" },
    { key: "documents", label: "Documents", types: ["document_added", "document_removed", "document_revised"], legacy: "agenda" },
    { key: "watchlist_additions", label: "New bills on your watch lists", types: ["watchlist_bill_added"], legacy: "list_add" },
    { key: "topics", label: "Watchlist topics", types: ["topic_match"], legacy: "bill" },
    { key: "new_bills", label: "Every new bill filed", types: ["new_bill_filed"], legacy: "new_bill" },
    { key: "team", label: "Team & reviews", types: ["review_comment", "guest_review_comment", "review_nudge"], legacy: "review" },
  ];
  const CORE_CATS = ["agendas", "hearings", "bill_moves", "amendments", "documents", "topics", "team"];
  AP.CHANNELS = [
    { key: "in_app", label: "In-app", cadences: ["off", "immediate"] },
    { key: "email", label: "Email", cadences: ["off", "immediate", "digest"] },
    { key: "sms", label: "Text", cadences: ["off", "immediate", "digest"] },
    { key: "push", label: "Push", cadences: ["off", "immediate", "digest"] },
  ];
  AP.CADENCE = { off: "Off", immediate: "Now", digest: "Digest" };
  AP.FREQUENCIES = [
    { value: "hourly", label: "Hourly" }, { value: "twice_daily", label: "Twice daily" },
    { value: "daily", label: "Daily" }, { value: "weekly", label: "Weekly" },
  ];
  AP.WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((label, i) => ({ value: i + 1, label }));
  AP.BLOCKED = { email_suppressed: "Email suppressed", sms_opted_out: "SMS opted out", no_verified_phone: "No phone verified", no_push_device: "No push device", plan_required: "Pro plan" };
  AP.PRESETS = [{ key: "session_live", label: "Session Live" }, { key: "daily_brief", label: "Daily Brief" }, { key: "quiet", label: "Quiet" }];
  AP.SOURCES = ["org_locked", "admin_locked", "admin_set", "user_override", "org_default", "system_default"];
  const CATS = AP.CATEGORIES.map((c) => c.key), CHS = AP.CHANNELS.map((c) => c.key);
  const chOf = (k) => AP.CHANNELS.find((c) => c.key === k);
  AP.validCadence = (ch, v) => !!chOf(ch) && chOf(ch).cadences.includes(v);
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  /* email and text ride a paid plan (SG.can("alerts_email"), SG.can("alerts_sms")); in-app and push are on every plan */
  const PLAN_KEY = { email: "alerts_email", sms: "alerts_sms" };
  AP.planAllows = (ch) => !PLAN_KEY[ch] || typeof SG.can !== "function" || SG.can(PLAN_KEY[ch]);
  AP.SYSTEM_SCHEDULE = { frequency: "daily", times: ["17:30"], weekday: 1, timezone: "America/Chicago", quiet_hours: { enabled: false, start: "21:00", end: "07:00" } };

  /* a schedule as the spec writes it, every field checked; anything unknown falls back to the system schedule */
  AP.schedule = (s) => {
    const x = obj(s) || {}, d = AP.SYSTEM_SCHEDULE;
    const frequency = AP.FREQUENCIES.some((f) => f.value === x.frequency) ? x.frequency : d.frequency;
    let times = Array.isArray(x.times) ? x.times.filter((t) => HHMM.test(t)) : [];
    const want = frequency === "twice_daily" ? 2 : frequency === "hourly" ? 0 : 1;
    if (want === 2 && times.length < 2) times = [times[0] || "07:30", times[1] || "17:30"];
    if (want === 1 && !times.length) times = d.times.slice();
    times = times.slice(0, want || times.length);
    const q = obj(x.quiet_hours) || {};
    return {
      frequency, times, weekday: Number.isInteger(x.weekday) && x.weekday >= 1 && x.weekday <= 7 ? x.weekday : d.weekday,
      timezone: typeof x.timezone === "string" && x.timezone ? x.timezone : d.timezone,
      quiet_hours: { enabled: !!q.enabled, start: HHMM.test(q.start) ? q.start : d.quiet_hours.start, end: HHMM.test(q.end) ? q.end : d.quiet_hours.end },
    };
  };
  const schedOnly = (s) => { const x = AP.schedule(s); return { frequency: x.frequency, times: x.times, weekday: x.weekday, timezone: x.timezone, quiet_hours: x.quiet_hours }; };

  /* ---------- presets: { category: { channel: cadence } } ---------- */
  AP.presetRules = (key, o = {}) => {
    const out = {};
    for (const c of CATS) {
      if (c === "new_bills") {
        out[c] = { in_app: "off", email: "off", sms: "off", push: "off" };
        continue;
      }
      const row = (out[c] = { in_app: "immediate", email: "off", sms: "off", push: "off" });
      if (key === "session_live") {
        if (c === "topics") { row.email = "digest"; continue; }
        row.email = "immediate";
        if (o.push) row.push = "immediate";
      } else if (key === "daily_brief") {
        row.email = c === "topics" ? "digest" : "immediate";
      }
      for (const ch of ["email", "sms"]) if (!AP.planAllows(ch)) row[ch] = "off";
    }
    return out;
  };
  AP.systemDefault = () => AP.presetRules("daily_brief");
  /* the preset every cell already matches, or "" */
  AP.presetOf = (cells, o = {}) => (AP.PRESETS.find(({ key }) => {
    const r = AP.presetRules(key, o);
    return CATS.every((c) => CHS.every((ch) => (cells[c] && cells[c][ch] && cells[c][ch].cadence) === r[c][ch]));
  }) || {}).key || "";

  /* ---------- consent: why a channel cannot deliver, whatever the policy says ---------- */
  AP.blockedReason = (ch, consent) => {
    const k = obj(consent) || {};
    if (!AP.planAllows(ch)) return "plan_required";
    if (ch === "email") return obj(k.email) && k.email.suppressed ? "email_suppressed" : null;
    if (ch === "sms") {
      const s = obj(k.sms) || {};
      if (s.opted_out) return "sms_opted_out";
      return s.verified ? null : "no_verified_phone";
    }
    if (ch === "push") return (obj(k.push) && Number(k.push.device_count) > 0) ? null : "no_push_device";
    return null;
  };

  /* ---------- the phone and push devices ---------- */
  /* a US number as +1 and ten digits (area code and exchange never start with 0 or 1), or null */
  AP.normalizePhone = (raw) => {
    const s = String(raw == null ? "" : raw).trim();
    if (!/^\+?[\d\s().-]+$/.test(s)) return null;
    let d = s.replace(/\D/g, "");
    if (d.length === 11 && d[0] === "1") d = d.slice(1);
    return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+1" + d : null;
  };
  /* the last four digits only, as every screen shows a number: •••-4821 */
  AP.maskPhone = (x) => { const d = String(x == null ? "" : x).replace(/\D/g, ""); return d.length >= 4 ? "•••-" + d.slice(-4) : ""; };
  AP.PLATFORMS = { ios: "iOS", android: "Android", web: "Web" };
  /* the sample account's preview code (no text is sent) */
  AP.DEMO_CODE = "123456";
  const browserLabel = () => {
    const ua = db(() => navigator.userAgent, "") || "";
    const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return os ? `${b} on ${os}` : b;
  };
  /* this device's push token. The apps hand one over (SG.native.pushToken, when the installed shell has it); a browser
     with a push subscription (a service worker and SG_CONFIG.webPushKey) asks for permission first. Answers
     { token, platform, label } or { why: "denied" | "dismissed" | "unsupported" | "app_update" | "failed" } */
  AP.pushToken = async () => {
    const N = SG.native;
    if (N && N.available) {
      if (typeof N.pushToken !== "function") return { why: "app_update" };
      try {
        const t = await N.pushToken();
        const platform = N.platform === "ios" ? "ios" : "android";
        if (t && t.token) return { token: String(t.token), platform, label: String(t.label || (platform === "ios" ? "iPhone" : "Android phone")) };
        return { why: t && t.denied ? "denied" : "failed" };
      } catch (e) { return { why: "failed" }; }
    }
    if (typeof Notification === "undefined" || typeof Notification.requestPermission !== "function") return { why: "unsupported" };
    if (Notification.permission === "denied") return { why: "denied" };
    const key = db(() => window.SG_CONFIG.webPushKey, "");
    const sw = db(() => navigator.serviceWorker, null);
    if (!key || !sw || typeof sw.getRegistration !== "function" || typeof PushManager === "undefined") return { why: "unsupported" };
    /* asked while the tap still counts as the reader's own */
    const asked = Notification.requestPermission();
    let p;
    try { p = await asked; } catch (e) { p = "default"; }
    if (p !== "granted") return { why: p === "denied" ? "denied" : "dismissed" };
    try {
      const reg = await sw.getRegistration();
      if (!reg || !reg.pushManager) return { why: "unsupported" };
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      return { token: JSON.stringify(sub), platform: "web", label: browserLabel() };
    } catch (e) { return { why: "failed" }; }
  };
  AP.browserLabel = browserLabel;

  /* ---------- the resolver (spec section 2) ---------- */
  const orgCell = (p, c, ch) => { const r = obj(p) && obj(p.rules) && obj(p.rules[c]) && obj(p.rules[c][ch]); return r || null; };
  AP.resolve = (orgPolicy, memberPolicy, consent) => {
    const sys = AP.systemDefault(), rules = {};
    for (const c of CATS) {
      rules[c] = {};
      for (const ch of CHS) {
        const o = orgCell(orgPolicy, c, ch), m = orgCell(memberPolicy, c, ch);
        const oOk = o && AP.validCadence(ch, o.cadence), mOk = m && AP.validCadence(ch, m.cadence);
        const base = oOk ? o.cadence : sys[c][ch];
        let cell;
        if (oOk && o.locked) cell = { cadence: o.cadence, source: "org_locked", locked: true };
        else if (mOk && m.locked_by_admin) cell = { cadence: m.cadence, source: "admin_locked", locked: true };
        else if (mOk) cell = { cadence: m.cadence, source: m.set_by === "admin" ? "admin_set" : "user_override", locked: false };
        else if (oOk) cell = { cadence: o.cadence, source: "org_default", locked: false };
        else cell = { cadence: sys[c][ch], source: "system_default", locked: false };
        const why = AP.blockedReason(ch, consent);
        cell.deliverable = !why;
        cell.blocked_reason = why;
        cell.inherited = base;
        rules[c][ch] = cell;
      }
    }
    const os = obj(orgPolicy) && obj(orgPolicy.digest_schedule), ms = obj(memberPolicy) && obj(memberPolicy.digest_schedule);
    let digest;
    if (os && os.locked) digest = { ...schedOnly(os), source: "org_locked", locked: true };
    else if (ms && memberPolicy.digest_schedule_locked_by_admin) digest = { ...schedOnly(ms), source: "admin_locked", locked: true };
    else if (ms) digest = { ...schedOnly(ms), source: memberPolicy.digest_schedule_set_by === "admin" ? "admin_set" : "user_override", locked: false };
    else if (os) digest = { ...schedOnly(os), source: "org_default", locked: false };
    else digest = { ...schedOnly(null), source: "system_default", locked: false };
    return { rules, digest_schedule: digest };
  };

  /* ---------- the model a screen draws ---------- */
  /* cells: { cat: { ch: { cadence, source, locked, deliverable, blocked_reason, orgLock, memberLock, overridden } } } */
  const decorate = (cell, inOrg) => ({
    ...cell,
    orgLock: cell.source === "org_locked",
    memberLock: cell.source === "admin_locked",
    overridden: !!inOrg && /^(user_override|admin_set|admin_locked)$/.test(cell.source) && (cell.inherited == null || cell.inherited !== cell.cadence),
  });
  const readinessOf = (consent) => {
    const k = obj(consent) || {};
    const e = obj(k.email) || {}, s = obj(k.sms) || {}, p = obj(k.push) || {};
    return {
      email: { state: e.suppressed ? "suppressed" : "ok", address: typeof e.address === "string" ? e.address : "" },
      sms: { state: s.opted_out ? "opted_out" : s.verified ? "ok" : "none", masked: AP.maskPhone(s.masked) },
      push: { state: Number(p.device_count) > 0 ? "ok" : "none", count: Number(p.device_count) || 0 },
    };
  };
  /* GET /me/alert-policy (and a member's): every cell resolved by the server, plus readiness */
  const fromServer = (b, kind) => {
    const x = obj(b);
    const rules = x && (obj(x.rules) || obj(x.effective));
    if (!rules || !CORE_CATS.every((c) => obj(rules[c]) && CHS.every((ch) => obj(rules[c][ch]) && AP.validCadence(ch, rules[c][ch].cadence)))) return null;
    const ready = obj(x.channels) || obj(x.channel_readiness) || obj(x.readiness) || {};
    const consent = {
      email: { suppressed: !!(obj(ready.email) ? ready.email.suppressed : false), address: obj(ready.email) ? ready.email.address || "" : typeof ready.email === "string" ? ready.email : "" },
      sms: obj(ready.sms) ? { verified: !!ready.sms.verified, opted_out: !!ready.sms.opted_out, masked: ready.sms.masked || ready.sms.phone || "" } : { verified: false },
      push: { device_count: Number(x.push_device_count != null ? x.push_device_count : obj(ready.push) ? ready.push.device_count : 0) || 0 },
    };
    const inOrg = x.in_org != null ? !!x.in_org : !!(SG.account && SG.account.org);
    const sys = AP.systemDefault();
    const cells = {};
    for (const c of CATS) {
      cells[c] = {};
      for (const ch of CHS) {
        const r = obj(rules[c]) && obj(rules[c][ch]) && AP.validCadence(ch, rules[c][ch].cadence) ? rules[c][ch] : null;
        if (!r) {
          const why = AP.blockedReason(ch, consent);
          cells[c][ch] = decorate({ cadence: sys[c][ch], source: "system_default", locked: false, deliverable: !why, blocked_reason: why, inherited: sys[c][ch] }, inOrg);
          continue;
        }
        const source = AP.SOURCES.includes(r.source) ? r.source : r.locked ? "org_locked" : "org_default";
        const why = !AP.planAllows(ch) ? "plan_required" : r.deliverable === false ? (AP.BLOCKED[r.blocked_reason] ? r.blocked_reason : AP.blockedReason(ch, consent)) : null;
        cells[c][ch] = decorate({ cadence: r.cadence, source, locked: !!r.locked || source === "org_locked" || source === "admin_locked",
          deliverable: !why, blocked_reason: why, inherited: AP.validCadence(ch, r.inherited) ? r.inherited : AP.validCadence(ch, r.org_cadence) ? r.org_cadence : null }, inOrg);
      }
    }
    const ds = obj(x.digest_schedule) || {};
    const dsrc = AP.SOURCES.includes(ds.source) ? ds.source : ds.locked ? "org_locked" : "org_default";
    return {
      kind, mode: "live", cells, readiness: readinessOf(consent), consent, inOrg,
      schedule: { ...schedOnly(ds), source: dsrc, locked: !!ds.locked || dsrc === "org_locked" || dsrc === "admin_locked", orgLock: dsrc === "org_locked", memberLock: dsrc === "admin_locked" },
      canManageOrg: !!x.can_manage_org, revision: Number(x.revision) || 0,
      reviewPreviousAlerts: kind === "me" && x.user_id === SG.account?.id &&
        x.tenant_key === (SG.account?.org ? "org:" + SG.account.org : null) && x.review_previous_alerts === true,
    };
  };
  /* GET /org/alert-policy: the org defaults and their lock flags */
  const initialsOf = (n) => String(n || "").split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const fromOrg = (b) => {
    const x = obj(b);
    if (!x || !obj(x.rules)) return null;
    const pol = { rules: obj(x.rules) || {}, digest_schedule: obj(x.digest_schedule) };
    const m = orgModel(pol);
    m.mode = "live";
    m.revision = Number(x.revision) || 0;
    return m;
  };
  /* the org defaults as cells: an org cell is never blocked by one reader's consent */
  const orgModel = (pol) => {
    const sys = AP.systemDefault(), cells = {};
    for (const c of CATS) {
      cells[c] = {};
      for (const ch of CHS) {
        const o = orgCell(pol, c, ch), ok = o && AP.validCadence(ch, o.cadence);
        cells[c][ch] = { cadence: ok ? o.cadence : sys[c][ch], source: ok ? "org_default" : "system_default", locked: !!(o && o.locked && ok),
          orgLock: !!(o && o.locked && ok), memberLock: false, deliverable: true, blocked_reason: null, overridden: false };
      }
    }
    const ds = obj(pol.digest_schedule);
    return { kind: "org", cells, readiness: null, inOrg: true,
      schedule: { ...schedOnly(ds), source: ds ? "org_default" : "system_default", locked: !!(ds && ds.locked), orgLock: !!(ds && ds.locked), memberLock: false } };
  };
  const localModel = (kind, org, member, consent, inOrg) => {
    const r = AP.resolve(org, member, consent), cells = {};
    for (const c of CATS) { cells[c] = {}; for (const ch of CHS) cells[c][ch] = decorate(r.rules[c][ch], inOrg); }
    const ds = r.digest_schedule;
    return { kind, cells, readiness: readinessOf(consent), consent, inOrg,
      schedule: { ...ds, orgLock: ds.source === "org_locked", memberLock: ds.source === "admin_locked" } };
  };

  /* ---------- the local policy (the sample account, or a server without the routes) ---------- */
  const signedIn = () => db(() => SG.platform.signedIn(), false);
  AP.hotBills = {
    load: () => signedIn() ? SG.platform.get("/me/hot-bills") : null,
    pin(ref, hot) {
      if (!signedIn()) return null;
      const path = "/me/hot-bills/" + encodeURIComponent(ref);
      return hot ? SG.platform.put(path) : SG.platform.del(path);
    },
    setOnly: only => signedIn() ? SG.platform.patch("/me/sms/preferences", { hot_bills_only: only }) : null,
  };
  const scope = () => (SG.account ? `${SG.account.id}|${SG.account.org || "-"}` : "sample");
  const KEY = () => "alert_policy:" + ((SG.account && SG.account.org) || "personal");
  const sampleFirm = () => !SG.account && !!db(() => SG.db.team.firm, null);
  AP.demo = () => !signedIn();
  /* the sample organization: realistic roles, watch-list assignments, channels and live coverage prefs (demo records) */
  const DEMO_ROLES = ["Admin", "Editor", "Team Leader", "Team Leader"];
  const DEMO_LISTS = [
    [],
    ["Higher ed appropriations", "Tax and revenue"],
    ["Higher ed policy", "Health workforce"],
    ["Procurement and contracts"],
  ];
  const DEMO_EMAILS = [
    "nadia.ferrante@larkspur.example",
    "owen.pace@larkspur.example",
    "june.halvorsen@larkspur.example",
    "grant.whitlow@larkspur.example",
  ];
  const normLive = (raw) => {
    const o = obj(raw) || {};
    const billsOn = typeof o.auto_cover_tracked === "boolean"
      ? o.auto_cover_tracked
      : typeof o.tracked_bills_enabled === "boolean"
        ? o.tracked_bills_enabled
        : typeof o.live_alerts_enabled === "boolean" ? o.live_alerts_enabled : true;
    const topicsOn = typeof o.topic_alerts_enabled === "boolean" ? o.topic_alerts_enabled : true;
    return { live_alerts_enabled: !!(billsOn || topicsOn), auto_cover_tracked: !!billsOn, topic_alerts_enabled: !!topicsOn };
  };
  const seed = () => {
    const firm = sampleFirm();
    const mates = firm ? (db(() => SG.db.team.teammates, []) || []) : [];
    const me = db(() => SG.db.team.me, null);
    const others = mates.filter((m) => !me || m.id !== me.id);
    const members = {}, consent = { me: { email: { suppressed: false, address: DEMO_EMAILS[0] }, sms: { verified: false }, push: { device_count: 0 } } };
    const live = { me: { live_alerts_enabled: true, auto_cover_tracked: true, topic_alerts_enabled: true } };
    others.forEach((m, i) => {
      members[m.id] = i === 0
        ? { rules: { new_bills: { in_app: { cadence: "immediate", set_by: "user" }, email: { cadence: "digest", set_by: "user" } }, agendas: { email: { cadence: "digest", set_by: "admin", locked_by_admin: true } } } }
        : i === 1
          ? { rules: { watchlist_additions: { in_app: { cadence: "immediate", set_by: "admin" }, email: { cadence: "immediate", set_by: "admin" }, sms: { cadence: "immediate", set_by: "admin" } }, topics: { email: { cadence: "immediate", set_by: "user" } } } }
          : { rules: { bill_moves: { email: { cadence: "digest", set_by: "user" } }, amendments: { email: { cadence: "digest", set_by: "user" } }, agendas: { email: { cadence: "digest", set_by: "user" } }, hearings: { email: { cadence: "digest", set_by: "user" } }, documents: { email: { cadence: "digest", set_by: "user" } } } };
      consent[m.id] = i === 0
        ? { email: { suppressed: false, address: DEMO_EMAILS[1] }, sms: { verified: false }, push: { device_count: 0 } }
        : i === 1
          ? { email: { suppressed: false, address: DEMO_EMAILS[2] }, sms: { verified: true, opted_out: false, masked: "2914" }, push: { device_count: 0 } }
          : { email: { suppressed: false, address: DEMO_EMAILS[3] }, sms: { verified: false }, push: { device_count: 0 } };
      live[m.id] = i === 2
        ? { live_alerts_enabled: true, auto_cover_tracked: true, topic_alerts_enabled: false }
        : { live_alerts_enabled: true, auto_cover_tracked: true, topic_alerts_enabled: true };
    });
    const org = firm ? { rules: { bill_moves: { email: { cadence: "immediate", locked: true } }, hearings: { email: { cadence: "immediate" } } }, digest_schedule: null } : { rules: {}, digest_schedule: null };
    return { v: 2, org, me: {}, members, consent, live };
  };
  const readLocal = () => {
    const v = db(() => SG.store.get(KEY(), null), null);
    if (v && (v.v === 1 || v.v === 2) && obj(v.org) && obj(v.members) && obj(v.consent)) {
      if (!obj(v.live)) v.live = seed().live;
      return v;
    }
    return seed();
  };
  const writeLocal = (v) => db(() => SG.store.set(KEY(), v), null);

  /* ---------- legacy: in-app drives the inbox (SG.alertState), email rides /me/preferences ---------- */
  AP.syncInbox = (cells) => {
    if (!SG.alertState || typeof SG.alertState.setMatrix !== "function" || !cells) return;
    const want = {};
    for (const c of AP.CATEGORIES) want[c.legacy] = want[c.legacy] || (cells[c.key] && cells[c.key].in_app.cadence === "immediate");
    const changes = {};
    for (const [id, on] of Object.entries(want)) if (db(() => SG.alertState.inApp(id), null) !== on) changes[id] = { app: on };
    if (Object.keys(changes).length) db(() => SG.alertState.setMatrix(changes), null);
  };
  const emailFromPrefs = (prefs, c) => {
    if (!prefs || !prefs.email_enabled) return "off";
    const map = obj(prefs.email_event_cadences);
    if (!map) return "immediate";
    const vs = c.types.map((t) => map[t]);
    if (vs.some((v) => v === "immediate")) return "immediate";
    if (vs.some((v) => v === "daily" || v === "weekly")) return "digest";
    return "off";
  };

  /* ---------- the client: one per subject, cached per account and organization ---------- */
  const clients = new Map();
  const ERR = { locked: "Locked by your organization. Change not saved.", offline: "No connection. Change not saved.", failed: "Change not saved. Try again." };
  AP.client = (kind, id) => {
    const key = `${scope()}|${kind}|${id || ""}`;
    if (clients.has(key)) return clients.get(key);
    const subs = new Set();
    const C = { kind, id: id || null, state: "idle", model: null, committed: null, error: "", mode: "", busy: false, prefs: null };
    const emit = () => subs.forEach((f) => { try { f(C); } catch (e) { console.error(e); } });
    C.on = (f) => { subs.add(f); return () => subs.delete(f); };
    const path = () => kind === "me" ? "/me/alert-policy" : kind === "org" ? "/org/alert-policy" : `/org/members/${encodeURIComponent(id)}/alert-policy`;
    const local = () => {
      const L = readLocal();
      const inOrg = sampleFirm() || !!(SG.account && SG.account.org);
      if (kind === "org") return orgModel(L.org);
      if (kind === "member") return localModel("member", L.org, L.members[id] || {}, L.consent[id] || {}, true);
      const m = localModel("me", L.org, L.me || {}, L.consent.me || {}, inOrg);
      if (C.prefs) {
        for (const c of AP.CATEGORIES) {
          const cell = m.cells[c.key].email;
          const v = emailFromPrefs(C.prefs, c);
          if (!cell.locked && v !== cell.cadence) { cell.cadence = v; cell.source = "user_override"; cell.overridden = inOrg; }
        }
      }
      return m;
    };
    const setModel = (m, mode) => { m.mode = mode; C.model = m; C.mode = mode; if (kind === "me") AP.syncInbox(m.cells); };
    /* a signed-in reader without the routes: seed the local in-app column from the inbox's own settings, once */
    const adoptInbox = () => {
      const L = readLocal();
      if (L.me && L.me.adopted) return;
      L.me = L.me || {}; L.me.rules = L.me.rules || {};
      const sys = AP.resolve(L.org, L.me, {}).rules;
      for (const c of AP.CATEGORIES) {
        const on = db(() => SG.alertState.inApp(c.legacy), true);
        const want = on ? (sys[c.key].in_app.cadence === "off" && c.legacy === "agenda" && c.key !== "agendas" ? "off" : "immediate") : "off";
        if (want !== sys[c.key].in_app.cadence) (L.me.rules[c.key] = L.me.rules[c.key] || {}).in_app = { cadence: want, set_by: "user" };
      }
      L.me.adopted = true;
      writeLocal(L);
    };
    let loading = null;
    C.load = (force) => {
      if (loading) return loading;
      if (C.state === "ok" && !force) return Promise.resolve(C);
      loading = fetchModel().finally(() => { loading = null; });
      return loading;
    };
    const fetchModel = async () => {
      C.state = "loading"; emit();
      if (!signedIn()) {
        if (kind === "me") adoptInbox();
        setModel(local(), "demo"); C.committed = clone(C.model); C.state = "ok"; emit(); return C;
      }
      const r = await SG.platform.get(path());
      const m = r.ok ? (kind === "org" ? fromOrg(r.body) : fromServer(r.body, kind)) : null;
      if (m) { setModel(m, "live"); C.committed = clone(m); C.state = "ok"; C.error = ""; emit(); return C; }
      if (r.status === 0 && C.committed) { C.model = clone(C.committed); C.state = "ok"; C.error = ERR.offline; emit(); return C; }
      /* 404, an answer of another shape, or offline with nothing kept: the local policy */
      if (kind === "me") {
        const p = await SG.platform.get("/me/preferences");
        C.prefs = p.ok && p.body && typeof p.body.email_enabled === "boolean" ? p.body : null;
        adoptInbox();
      }
      setModel(local(), "local"); C.committed = clone(C.model); C.state = "ok"; emit();
      return C;
    };

    /* ---------- edits ---------- */
    const pushOn = () => !!(C.model && C.model.readiness && C.model.readiness.push.state === "ok");
    /* what an edit looks like before the server answers */
    const optimistic = (m, op) => {
      const admin = kind === "member";
      const setCell = (c, ch, v) => {
        const cell = m.cells[c][ch];
        if (kind !== "org" && (cell.orgLock || (cell.memberLock && kind === "me"))) return;
        cell.cadence = v;
        if (kind !== "org") { cell.source = cell.memberLock ? "admin_locked" : admin ? "admin_set" : "user_override"; cell.overridden = m.inOrg && (cell.inherited == null || cell.inherited !== v); }
      };
      if (op.type === "cell") setCell(op.cat, op.ch, op.cadence);
      if (op.type === "cells" && Array.isArray(op.changes)) {
        for (const chg of op.changes) if (m.cells[chg.cat] && m.cells[chg.cat][chg.ch] && AP.validCadence(chg.ch, chg.cadence)) setCell(chg.cat, chg.ch, chg.cadence);
      }
      if (op.type === "lock") {
        const cell = m.cells[op.cat][op.ch];
        if (kind === "org") { cell.locked = cell.orgLock = op.locked; }
        else if (!cell.orgLock) { cell.memberLock = op.locked; cell.locked = op.locked; cell.source = op.locked ? "admin_locked" : "admin_set"; }
      }
      /* presets write unlocked cells only */
      if (op.type === "preset") { const r = AP.presetRules(op.key, { push: pushOn() }); for (const c of CATS) for (const ch of CHS) if (!m.cells[c][ch].locked) setCell(c, ch, r[c][ch]); }
      if (op.type === "schedule" && !(m.schedule.orgLock || (m.schedule.memberLock && kind === "me"))) Object.assign(m.schedule, schedOnly({ ...m.schedule, ...op.patch }));
      if (op.type === "scheduleLock") { if (kind === "org") m.schedule.locked = m.schedule.orgLock = op.locked; else if (!m.schedule.orgLock) m.schedule.locked = m.schedule.memberLock = op.locked; }
      for (const c of CATS) for (const ch of CHS) { const cell = m.cells[c][ch]; const why = m.readiness ? AP.blockedReason(ch, m.consent) : null; cell.deliverable = !why; cell.blocked_reason = why; }
      return m;
    };
    const body = (op) => {
      if (op.type === "cell") return { rules: { [op.cat]: { [op.ch]: { cadence: op.cadence } } } };
      if (op.type === "cells" && Array.isArray(op.changes)) {
        const rules = {};
        for (const chg of op.changes) {
          if (!AP.validCadence(chg.ch, chg.cadence)) continue;
          (rules[chg.cat] = rules[chg.cat] || {})[chg.ch] = { cadence: chg.cadence };
        }
        return { rules };
      }
      if (op.type === "lock") return { rules: { [op.cat]: { [op.ch]: kind === "org" ? { locked: op.locked } : { cadence: C.model.cells[op.cat][op.ch].cadence, locked_by_admin: op.locked } } } };
      if (op.type === "preset") return { preset: op.key };
      if (op.type === "reset") return { reset: true };
      if (op.type === "schedule") return { digest_schedule: schedOnly({ ...C.model.schedule, ...op.patch }) };
      if (op.type === "scheduleLock") return kind === "org" ? { digest_schedule: { ...schedOnly(C.model.schedule), locked: op.locked } } : { digest_schedule: schedOnly(C.model.schedule), digest_schedule_locked_by_admin: op.locked };
      return {};
    };
    /* the local policy takes the same edit, resolved exactly */
    const applyLocal = (op) => {
      const L = readLocal();
      const admin = kind === "member";
      const pol = kind === "org" ? L.org : kind === "me" ? (L.me = L.me || {}) : (L.members[id] = L.members[id] || {});
      pol.rules = pol.rules || {};
      const now = C.model.cells;
      const put = (c, ch, v, extra) => { (pol.rules[c] = pol.rules[c] || {})[ch] = { ...(pol.rules[c][ch] || {}), cadence: v, ...(kind === "org" ? {} : { set_by: admin ? "admin" : "user" }), ...(extra || {}) }; };
      const editable = (c, ch) => kind === "org" || (!now[c][ch].orgLock && (kind !== "me" || !now[c][ch].memberLock));
      if (op.type === "cell" && editable(op.cat, op.ch)) put(op.cat, op.ch, op.cadence, kind === "member" ? { locked_by_admin: !!now[op.cat][op.ch].memberLock } : null);
      if (op.type === "cells" && Array.isArray(op.changes)) {
        for (const chg of op.changes) {
          if (now[chg.cat] && now[chg.cat][chg.ch] && AP.validCadence(chg.ch, chg.cadence) && editable(chg.cat, chg.ch)) {
            put(chg.cat, chg.ch, chg.cadence, kind === "member" ? { locked_by_admin: !!now[chg.cat][chg.ch].memberLock } : null);
          }
        }
      }
      if (op.type === "lock") {
        if (kind === "org") put(op.cat, op.ch, now[op.cat][op.ch].cadence, { locked: op.locked });
        else if (!now[op.cat][op.ch].orgLock) put(op.cat, op.ch, now[op.cat][op.ch].cadence, { locked_by_admin: op.locked });
      }
      if (op.type === "preset") {
        const r = AP.presetRules(op.key, { push: pushOn() });
        for (const c of CATS) for (const ch of CHS) if (!now[c][ch].locked) put(c, ch, r[c][ch]);
      }
      if (op.type === "reset" && kind !== "org") {
        for (const c of Object.keys(pol.rules)) for (const ch of Object.keys(pol.rules[c] || {})) if (kind === "me" ? !pol.rules[c][ch].locked_by_admin : true) delete pol.rules[c][ch];
        if (kind === "member" || !pol.digest_schedule_locked_by_admin) { if (kind === "member") pol.digest_schedule_locked_by_admin = false; pol.digest_schedule = null; }
      }
      const sch = C.model.schedule;
      if (op.type === "schedule" && !(sch.orgLock || (kind === "me" && sch.memberLock))) {
        const next = schedOnly({ ...sch, ...op.patch });
        if (kind === "org") pol.digest_schedule = { ...next, locked: !!sch.orgLock };
        else { pol.digest_schedule = next; pol.digest_schedule_set_by = admin ? "admin" : "user"; }
      }
      if (op.type === "scheduleLock") {
        if (kind === "org") pol.digest_schedule = { ...schedOnly(sch), locked: op.locked };
        else if (!sch.orgLock) { pol.digest_schedule = schedOnly(sch); pol.digest_schedule_set_by = "admin"; pol.digest_schedule_locked_by_admin = op.locked; }
      }
      writeLocal(L);
    };
    /* the email column without the routes: the account's per-event cadences, re-read first (the API replaces the map) */
    const legacyEmail = async (cats, want) => {
      const latest = await SG.platform.get("/me/preferences");
      if (!latest.ok || !latest.body || typeof latest.body.email_enabled !== "boolean") return { ok: false, status: latest.status };
      const map = { ...(obj(latest.body.email_event_cadences) || {}) };
      for (const c of cats) for (const t of c.types) {
        const v = want[c.key];
        if (v === "immediate") map[t] = "immediate";
        else if (v === "digest") map[t] = "daily";
        else delete map[t];
      }
      const patch = { email_event_cadences: map };
      if (Object.values(want).some((v) => v !== "off") && !latest.body.email_enabled) patch.email_enabled = true;
      const r = await SG.platform.patch("/me/preferences", patch);
      if (r.ok && r.body && typeof r.body.email_enabled === "boolean") C.prefs = r.body;
      return r;
    };
    let chain = Promise.resolve();
    C.apply = (op) => (chain = chain.then(() => run(op)).catch((e) => { console.error(e); }));
    const run = async (op) => {
      if (!C.model) return;
      C.error = "";
      const before = clone(C.committed || C.model);
      C.model = optimistic(clone(C.model), op);
      if (kind === "me") AP.syncInbox(C.model.cells);
      C.busy = true; emit();
      if (C.mode === "live") {
        const r = await SG.platform.patch(path(), body(op));
        const m = r.ok ? (kind === "org" ? fromOrg(r.body) : fromServer(r.body, kind)) : null;
        C.busy = false;
        if (m) { setModel(m, "live"); C.committed = clone(m); emit(); return true; }
        C.model = before; if (kind === "me") AP.syncInbox(before.cells);
        C.error = r.code === "rule_locked_by_org" || r.status === 403 ? ERR.locked : r.status === 0 ? ERR.offline : ERR.failed;
        emit(); return false;
      }
      /* local and demo: the stored policy, then (signed in, email column) the account's preferences */
      const emailCats = C.mode === "local" && kind === "me" ? AP.CATEGORIES.filter((c) => {
        if (op.type === "cell") return op.ch === "email" && op.cat === c.key;
        if (op.type === "cells" && Array.isArray(op.changes)) return op.changes.some((x) => x.ch === "email" && x.cat === c.key);
        return op.type === "preset" || op.type === "reset";
      }) : [];
      let failed = null;
      if (emailCats.length && C.prefs) {
        const after = optimistic(clone(C.model), { type: "noop" });
        const want = {};
        if (op.type === "reset") { const L = readLocal(); const r0 = AP.resolve(L.org, {}, {}).rules; emailCats.forEach((c) => { want[c.key] = r0[c.key].email.cadence; }); }
        else emailCats.forEach((c) => { want[c.key] = after.cells[c.key].email.cadence; });
        const r = await legacyEmail(emailCats, want);
        if (!r.ok) failed = r.status === 0 ? ERR.offline : ERR.failed;
      }
      C.busy = false;
      if (failed) { C.model = before; if (kind === "me") AP.syncInbox(before.cells); C.error = failed; emit(); return false; }
      applyLocal(op);
      setModel(local(), C.mode);
      C.committed = clone(C.model);
      emit();
      return true;
    };
    /* Resubscribe (email): the account's own switch; the local policy marks it at once */
    C.resubscribe = async () => {
      if (C.mode === "live" || C.mode === "local") {
        const r = await SG.platform.patch("/me/preferences", { email_enabled: true });
        if (!r.ok) { C.error = r.status === 0 ? ERR.offline : ERR.failed; emit(); return false; }
        if (C.mode === "live") return C.load(true).then(() => true);
      }
      const L = readLocal(); const k = kind === "member" ? id : "me";
      L.consent[k] = { ...(L.consent[k] || {}), email: { suppressed: false } }; writeLocal(L);
      setModel(local(), C.mode); C.committed = clone(C.model); emit(); return true;
    };
    /* ---------- the reader's own phone and push devices (the "me" client) ----------
       POST /me/sms/start { phone }, POST /me/sms/verify { code }, POST /me/sms/opt-out, DELETE /me/sms;
       GET, POST /me/push-devices { platform, token, label }, DELETE /me/push-devices/{id}. Each answers { ok: true } or
       { ok: false, why }; a server without the routes (404) is why: "unavailable", and nothing is faked. Live, the
       policy reloads so the Text and Push cells turn deliverable at once; without the policy routes the local policy
       takes the new consent; the sample account runs a local preview (Demo) whose code is AP.DEMO_CODE */
    const fail = (r, map) => ({ ok: false, why: r.status === 404 ? "unavailable" : r.status === 0 ? "offline" : r.status === 429 ? "rate_limited" : (map && map(r)) || "failed" });
    const setConsent = (ch, v) => {
      const L = readLocal(); L.consent.me = { ...(L.consent.me || {}), [ch]: v }; writeLocal(L);
      setModel(local(), C.mode); C.committed = clone(C.model); emit();
    };
    const smsNow = () => ({ ...((readLocal().consent.me || {}).sms || {}) });
    let pending = "";
    const after = (ch, v) => (C.mode === "live" ? C.load(true) : Promise.resolve(setConsent(ch, v))).then(() => ({ ok: true }));
    C.sms = {
      start: async (raw) => {
        const phone = AP.normalizePhone(raw);
        if (!phone) return { ok: false, why: "invalid_phone" };
        if (C.mode !== "demo") {
          const r = await SG.platform.post("/me/sms/start", { phone });
          if (!r.ok) return fail(r, (x) => (x.status === 400 || x.status === 422 ? "invalid_phone" : ""));
        }
        pending = phone;
        return { ok: true, masked: AP.maskPhone(phone), demo: C.mode === "demo" };
      },
      verify: async (raw) => {
        const code = String(raw == null ? "" : raw).replace(/\s/g, "");
        if (!/^\d{6}$/.test(code)) return { ok: false, why: "bad_code" };
        if (C.mode === "demo") { if (code !== AP.DEMO_CODE) return { ok: false, why: "bad_code" }; }
        else {
          const r = await SG.platform.post("/me/sms/verify", { code });
          if (!r.ok) return fail(r, (x) => (x.status === 400 || x.status === 410 || x.status === 422 ? (/expir/.test(String(x.code || "")) || x.status === 410 ? "expired" : "bad_code") : ""));
        }
        const masked = AP.maskPhone(pending);
        pending = "";
        return after("sms", { verified: true, opted_out: false, masked });
      },
      optOut: async () => {
        if (C.mode !== "demo") { const r = await SG.platform.post("/me/sms/opt-out", {}); if (!r.ok) return fail(r); }
        return after("sms", { ...smsNow(), verified: true, opted_out: true });
      },
      remove: async () => {
        if (C.mode !== "demo") { const r = await SG.platform.del("/me/sms"); if (!r.ok) return fail(r); }
        return after("sms", { verified: false, opted_out: false, masked: "" });
      },
    };
    const devOf = (d) => (obj(d) && d.id != null ? { id: String(d.id), platform: AP.PLATFORMS[d.platform] ? d.platform : "web", label: String(d.label || AP.PLATFORMS[d.platform] || "Device") } : null);
    const demoDevices = () => ((((readLocal().consent.me || {}).push || {}).devices) || []).map(devOf).filter(Boolean);
    const pushAfter = async (list) => {
      if (C.mode === "live") { await C.load(true); return; }
      setConsent("push", { device_count: list.length, ...(C.mode === "demo" ? { devices: list } : {}) });
    };
    C.push = {
      list: async () => {
        if (C.mode === "demo") return { ok: true, devices: demoDevices() };
        const r = await SG.platform.get("/me/push-devices");
        if (!r.ok) return fail(r);
        const raw = Array.isArray(r.body) ? r.body : obj(r.body) && Array.isArray(r.body.devices) ? r.body.devices : [];
        return { ok: true, devices: raw.map(devOf).filter(Boolean) };
      },
      add: async (d) => {
        if (C.mode === "demo") {
          const list = demoDevices().concat([{ id: "demo-" + Date.now().toString(36), platform: d.platform, label: d.label }]);
          await pushAfter(list);
          return { ok: true, devices: list };
        }
        const r = await SG.platform.post("/me/push-devices", { platform: d.platform, token: d.token, label: d.label });
        if (!r.ok) return fail(r);
        const now = await C.push.list();
        if (now.ok) await pushAfter(now.devices);
        return now;
      },
      remove: async (id) => {
        if (C.mode === "demo") { const list = demoDevices().filter((x) => x.id !== String(id)); await pushAfter(list); return { ok: true, devices: list }; }
        const r = await SG.platform.del(`/me/push-devices/${encodeURIComponent(id)}`);
        if (!r.ok) return fail(r);
        const now = await C.push.list();
        if (now.ok) await pushAfter(now.devices);
        return now;
      },
    };
    C.dismissError = () => { C.error = ""; emit(); };
    clients.set(key, C);
    return C;
  };

  /* the Team tab: active members with their policy status, assigned watch lists, live prefs and channel readiness */
  const normRoleLabel = (raw, tier) => {
    const s = String(tier || raw || "").toLowerCase();
    if (/owner|admin/.test(s)) return "Admin";
    if (/editor/.test(s)) return "Editor";
    if (/leader|viewer|member/.test(s)) return "Team Leader";
    return raw ? String(raw) : "Team Leader";
  };
  const memberLiveCache = new Map();
  AP.memberLivePrefs = (id) => {
    if (!id) return normLive(null);
    if (memberLiveCache.has(id)) return { ...memberLiveCache.get(id) };
    if (!signedIn()) {
      const L = readLocal();
      const meId = AP.sampleMeId();
      const k = id === meId ? "me" : id;
      if (id === meId && SG.lane && SG.lane.coverage && typeof SG.lane.coverage.prefs === "function") {
        return normLive(SG.lane.coverage.prefs());
      }
      return normLive(L.live && L.live[k]);
    }
    return normLive(null);
  };
  AP.setMemberLivePrefs = async (id, patch) => {
    const prev = AP.memberLivePrefs(id);
    const p = obj(patch) || {};
    const merged = { ...prev, ...p };
    if (typeof p.live_alerts_enabled === "boolean" && p.auto_cover_tracked === undefined && p.topic_alerts_enabled === undefined) {
      if (!p.live_alerts_enabled) {
        merged.auto_cover_tracked = false;
        merged.topic_alerts_enabled = false;
      } else if (!merged.auto_cover_tracked && !merged.topic_alerts_enabled) {
        merged.auto_cover_tracked = true;
        merged.topic_alerts_enabled = true;
      }
    }
    const next = normLive(merged);
    memberLiveCache.set(id, next);
    if (!signedIn()) {
      const meId = AP.sampleMeId();
      if (id === meId && SG.lane && SG.lane.coverage && typeof SG.lane.coverage.setPrefs === "function") {
        SG.lane.coverage.setPrefs(next);
      } else {
        const L = readLocal();
        L.live = obj(L.live) || {};
        L.live[id === meId ? "me" : id] = next;
        writeLocal(L);
      }
      return { ok: true, prefs: next };
    }
    const r = await SG.platform.patch(`/org/members/${encodeURIComponent(id)}/hearing-coverage/preferences`, {
      live_alerts_enabled: next.auto_cover_tracked,
      auto_cover_tracked: next.auto_cover_tracked,
      topic_alerts_enabled: next.topic_alerts_enabled,
    });
    if (r && r.ok) {
      const saved = normLive(obj(r.body) || next);
      memberLiveCache.set(id, saved);
      return { ok: true, prefs: saved };
    }
    memberLiveCache.set(id, prev);
    return { ok: false, prefs: prev, error: r && r.status === 0 ? ERR.offline : ERR.failed };
  };
  AP.members = async () => {
    if (signedIn()) {
      const r = await SG.platform.get("/org/members/alert-policies");
      const list = r.ok && obj(r.body) && Array.isArray(r.body.members) ? r.body.members : r.ok && Array.isArray(r.body) ? r.body : null;
      if (list) return { mode: "live", members: list.filter((m) => obj(m) && m.user_id).map((m) => {
        const ch = obj(m.channels) || {};
        const rules = obj(m.rules) || null;
        const ruleActive = (k) => rules ? CATS.some((c) => rules[c] && rules[c][k] && rules[c][k].cadence && rules[c][k].cadence !== "off" && rules[c][k].deliverable !== false) : null;
        const pill = (k) => {
          const v = ch[k];
          const o = obj(v) || {};
          const fromRules = ruleActive(k);
          const ready = obj(v) ? !!o.ready : !!v;
          const active = fromRules !== null ? fromRules : (obj(v) && typeof o.active === "boolean" ? o.active : ready);
          return { ready, active, blocked: !!(o.blocked || m[k + "_blocked"]) };
        };
        const id = String(m.user_id);
        const liveRaw = obj(m.hearing_coverage) || obj(m.live_alerts) || null;
        if (liveRaw) memberLiveCache.set(id, normLive(liveRaw));
        const rawLists = Array.isArray(m.assigned_lists) ? m.assigned_lists : Array.isArray(m.watch_lists) ? m.watch_lists : Array.isArray(m.assigned_watch_lists) ? m.assigned_watch_lists : Array.isArray(m.lists) ? m.lists : [];
        const watchLists = rawLists.map((x) => (typeof x === "string" ? x : obj(x) && (x.name || x.label) ? String(x.name || x.label) : "")).filter(Boolean);
        return {
          id, name: m.name || m.email || "Member", initials: initialsOf(m.name || m.email || ""), email: m.email || "",
          role: normRoleLabel(m.role, m.tier), rawRole: m.role || "", tier: m.tier || "",
          me: !!(SG.account && SG.account.id && String(SG.account.id) === id),
          watchLists,
          live: memberLiveCache.has(id) ? { ...memberLiveCache.get(id) } : normLive(liveRaw),
          resolved: rules ? { rules, digest_schedule: AP.schedule(m.digest_schedule) } : null,
          summary: obj(m.summary) || null,
          status: /^(inheriting|custom|admin_set)$/.test(m.status) ? m.status : "inheriting",
          locked: Number(m.locked_count) || 0,
          channels: { in_app: { ready: true, active: ruleActive("in_app") !== null ? ruleActive("in_app") : (ch.in_app ? (obj(ch.in_app) ? ch.in_app.active !== false : !!ch.in_app) : true), blocked: false }, email: pill("email"), sms: pill("sms"), push: pill("push") },
          src: null,
        };
      }) };
      return { mode: r.status === 404 || r.ok ? "none" : "failed", members: [] };
    }
    if (!sampleFirm()) return { mode: "none", members: [] };
    const L = readLocal();
    const mates = db(() => SG.db.team.teammates, []) || [];
    const me = db(() => SG.db.team.me, null);
    return { mode: "demo", members: mates.map((m, idx) => {
      const mine = me && m.id === me.id;
      const pol = mine ? L.me || {} : L.members[m.id] || {}, k = (mine ? L.consent.me : L.consent[m.id]) || {};
      const resolved = AP.resolve(L.org, pol, k);
      const cells = [];
      for (const c of CATS) for (const ch of CHS) { const x = pol.rules && pol.rules[c] && pol.rules[c][ch]; if (x && AP.validCadence(ch, x.cadence)) cells.push(x); }
      const status = cells.some((x) => x.set_by === "admin") || pol.digest_schedule_set_by === "admin" ? "admin_set" : cells.length || pol.digest_schedule ? "custom" : "inheriting";
      const chActive = (chKey) => CATS.some((c) => resolved.rules[c][chKey].cadence !== "off" && resolved.rules[c][chKey].deliverable);
      const emailReady = !(k.email && k.email.suppressed);
      const smsReady = !!(k.sms && k.sms.verified && !k.sms.opted_out);
      const pushReady = !!(k.push && k.push.device_count > 0);
      return {
        id: m.id, name: m.name, initials: m.initials || initialsOf(m.name),
        email: (k.email && k.email.address) || DEMO_EMAILS[idx] || "",
        role: DEMO_ROLES[idx] || "Team Leader",
        rawRole: m.role || "",
        watchLists: DEMO_LISTS[idx] || [],
        live: AP.memberLivePrefs(m.id),
        resolved,
        status, locked: cells.filter((x) => x.locked_by_admin).length, src: m.src, me: !!mine,
        channels: {
          in_app: { ready: true, active: chActive("in_app"), blocked: false },
          email: { ready: emailReady, active: emailReady && chActive("email"), blocked: !!(k.email && k.email.suppressed) },
          sms: { ready: smsReady, active: smsReady && chActive("sms"), blocked: !!(k.sms && k.sms.opted_out) },
          push: { ready: pushReady, active: pushReady && chActive("push"), blocked: false },
        },
      };
    }) };
  };
  /* the sample account's own member id, so the Team tab opens "me" on the same drawer */
  AP.sampleMeId = () => db(() => SG.db.team.me.id, null);
  /* a demo member is "me" for the sample account; their client is the "me" client */
  AP.memberClient = (id) => (!signedIn() && id === AP.sampleMeId() ? AP.client("me") : AP.client("member", id));
  /* the org switch or another account: drop every cached client */
  /* a new account or organization: every client starts over, and a surface holding one picks up its successor */
  AP.reset = () => { clients.clear(); memberLiveCache.clear(); if (SG.emit) SG.emit("alert-policy", { what: "reset" }); };
  if (SG.on) { SG.on("workspace", (p) => { if (p && p.what === "me") AP.reset(); }); }
})();
