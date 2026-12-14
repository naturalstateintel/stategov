/* Global Live Alerts, Dual-Mode Live Ping Cards, Quiet Per-Meeting Recaps, and Cited Meeting Recap Helpers.

   API contract (SG.platform, base ends with /api):
     GET    /hearing-coverage                 -> { items, auto_cover_tracked, live_alerts_enabled, topic_alerts_enabled,
                                                   default_channels, monitored_watch_lists, recent_pings }
     PATCH  /hearing-coverage/preferences     -> { live_alerts_enabled, auto_cover_tracked, topic_alerts_enabled, default_channels }
     PUT    /hearing-coverage/{hearing_key}   -> { committee_name, meeting_date, ping_bills, ping_any_tracked, deliver_recap, channels }
     DELETE /hearing-coverage/{hearing_key}
     GET    /hearing-coverage/pings?since=iso -> { pings, server_time }
     POST   /hearing-coverage/pings/{id}/dismiss

   Signed out or on 404/offline, optimistic local state persists cleanly in SG.store ("hearing_coverage_v1")
   with Live Alerts enabled by default and zero console errors. */
(function () {
  "use strict";
  const SG = window.SG;
  if (!SG) return;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const CV = ((SG.lane = SG.lane || {}).coverage = SG.lane.coverage || {});

  const STORE_KEY = "hearing_coverage_v1";
  const SCHEMA_VER = 2;
  const PING_POLL_MS = 30000;
  const CHANNELS = [
    { id: "in_app", label: "In-app" },
    { id: "email", label: "Email" },
  ];
  const VALID_CH = new Set(["in_app", "email", "push"]);
  const DEFAULT_CHANNELS = ["in_app", "email"];

  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; }
  };
  const signedIn = () => !!(SG.platform && typeof SG.platform.signedIn === "function" && SG.platform.signedIn());

  /* ---------- canonical key & hearing metadata helpers ---------- */
  const keyOf = (raw) => {
    if (!raw) return "";
    if (typeof raw === "string") return raw.replace(/^hearing:/, "").trim();
    return String(raw.hearing_key || raw.hearing_id || raw.hid || raw.ref || raw.id || "")
      .replace(/^hearing:/, "")
      .trim();
  };

  const resolveHearing = (raw) => {
    if (!raw) return null;
    if (typeof raw === "object" && (raw.title || raw.short || raw.committee_name)) return raw;
    const k = keyOf(raw);
    if (!k) return null;
    return db(() => SG.db.hearing(k), null) || { hearing_id: k, id: `hearing:${k}` };
  };

  const committeeNameOf = (h) => {
    if (!h) return "Committee meeting";
    if (h.committee_name) return String(h.committee_name).trim();
    const k = keyOf(h);
    const say = k && SG.say && typeof SG.say.text === "function" ? db(() => SG.say.text("room", k), "") : "";
    return String(say || h.short || h.title || "Committee meeting").replace(/\s+/g, " ").trim();
  };

  const meetingDateOf = (h) => {
    if (!h) return "";
    const d = h.meeting_date || h.date || (h.d && h.d.ymd) || "";
    if (/^\d{4}-\d{2}-\d{2}/.test(String(d))) return String(d).slice(0, 10);
    if (h.started_at) return db(() => SG.time.ymd(h.started_at), "");
    return "";
  };

  const billKeyOf = (raw) => {
    if (!raw) return "";
    if (typeof raw === "string") return raw.replace(/^bill:/, "").trim();
    return String(raw.key || raw.ref || raw.bill_key || raw.bill_id || raw.label || "").replace(/^bill:/, "").trim();
  };

  const billLabelOf = (raw) => {
    const k = billKeyOf(raw);
    if (!k) return "";
    return k.includes(":") ? k.split(":").pop().replace(/\s+/g, "").toUpperCase() : k.replace(/\s+/g, "").toUpperCase();
  };

  const formatBillCode = (raw) => {
    const lbl = billLabelOf(raw);
    if (!lbl) return "";
    return lbl.replace(/^([A-Z]+)(\d+)$/, "$1 $2");
  };

  const isBillTracked = (keyOrRef) => {
    const k = billKeyOf(keyOrRef);
    if (!k) return false;
    const T = SG.lane && SG.lane.track;
    if (T && typeof T.is === "function" && db(() => T.is(k), false)) return true;
    const Cl = SG.lane && SG.lane.college;
    if (Cl && typeof Cl.lists === "function") {
      const lbl = billLabelOf(k);
      for (const l of db(() => Cl.lists(), []) || []) {
        for (const lk of l.keys || []) {
          if (lk === k || billLabelOf(lk) === lbl) return true;
        }
      }
    }
    const lv = db(() => SG.db.followLevel(`bill:${k}`), null);
    return lv === "All" || lv === "Major";
  };

  const matchedBills = (hearingOrKey, extraBills) => {
    const h = resolveHearing(hearingOrKey);
    const full = h && keyOf(h) ? db(() => SG.db.hearing(keyOf(h)), h) : h;
    const seen = new Set();
    const out = [];
    const add = (raw, caption) => {
      if (!raw) return;
      const b = typeof raw === "object" && raw.ref ? raw : db(() => SG.db.bill(raw), null);
      const k = b ? billKeyOf(b.ref) : billKeyOf(raw);
      const lbl = b ? String(b.label || b.bill_id || billLabelOf(k)).toUpperCase() : billLabelOf(k);
      if (!lbl || seen.has(lbl)) return;
      seen.add(lbl);
      const title = (b && (b.title_plain || b.title)) || caption || "";
      const tracked = isBillTracked(k) || (b && b.ref && isBillTracked(b.ref));
      out.push({
        key: k || lbl,
        label: lbl,
        title: String(title || "").trim(),
        tracked: !!tracked,
      });
    };
    if (Array.isArray(extraBills)) {
      for (const x of extraBills) {
        if (x && x.b) add(x.b, x.it && (x.it.caption || x.it.subtitle || x.it.text));
        else add(x);
      }
    }
    const ag = full && full.agenda;
    if (ag && Array.isArray(ag.items)) {
      for (const it of ag.items) if (it && it.bill) add(it.bill, it.caption || it.subtitle || it.text);
    }
    if (full && Array.isArray(full.bills)) {
      for (const r of full.bills) add(r);
    }
    out.sort((a, b) => (a.tracked === b.tracked ? 0 : a.tracked ? -1 : 1));
    return out;
  };

  /* ---------- state normalization & persistence ---------- */
  const normChannels = (chs) => {
    const arr = Array.isArray(chs) ? chs.map((c) => String(c || "").toLowerCase()).filter((c) => VALID_CH.has(c)) : [];
    const uiCh = arr.filter((c) => c === "in_app" || c === "email");
    return uiCh.length ? [...new Set(uiCh)] : DEFAULT_CHANNELS.slice();
  };

  const normItem = (key, raw = {}) => {
    const k = keyOf(key || raw.hearing_key);
    if (!k) return null;
    return {
      hearing_key: k,
      committee_name: String(raw.committee_name || "").trim() || "Committee meeting",
      meeting_date: String(raw.meeting_date || "").slice(0, 10),
      ping_bills: Array.isArray(raw.ping_bills) ? [...new Set(raw.ping_bills.map((x) => String(x || "").trim()).filter(Boolean))] : [],
      ping_any_tracked: raw.ping_any_tracked !== false,
      deliver_recap: raw.deliver_recap !== false,
      channels: normChannels(raw.channels),
      updated_at: raw.updated_at || new Date().toISOString(),
    };
  };

  const normWatchList = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    const id = String(raw.id || raw.list_id || raw.watchlist_id || "").trim();
    const name = String(raw.name || raw.watchlist_name || "").trim();
    if (!name) return null;
    let goals = [];
    if (Array.isArray(raw.goals)) goals = raw.goals.map((g) => String(g || "").trim()).filter(Boolean);
    else if (Array.isArray(raw.goals_preview)) goals = raw.goals_preview.map((g) => String(g || "").trim()).filter(Boolean);
    else if (typeof raw.goal === "string" && raw.goal.trim()) goals = [raw.goal.trim()];
    else if (typeof raw.goals_preview === "string" && raw.goals_preview.trim()) goals = [raw.goals_preview.trim()];
    else if (typeof raw.rule_text === "string" && raw.rule_text.trim()) goals = [raw.rule_text.trim()];
    const billCount = Number.isFinite(Number(raw.bill_count))
      ? Number(raw.bill_count)
      : Array.isArray(raw.keys) ? raw.keys.length : 0;
    return { id, name, goals, bill_count: billCount };
  };

  const safeHref = (u) => {
    const s = String(u || "").trim();
    if (!s) return "";
    if (/^#\//.test(s) || /^https?:\/\//i.test(s)) return s;
    return "";
  };

  const normPing = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    const id = String(raw.id || "").trim();
    const hk = keyOf(raw.hearing_key || raw.hearing_id);
    if (!id || !hk) return null;
    const rawKind = String(raw.ping_kind || raw.kind || raw.event_type || "").toLowerCase();
    let pingKind = "bill_mention";
    if (rawKind === "topic_match" || rawKind === "topic") pingKind = "topic_match";
    else if (rawKind === "recap_ready" || rawKind === "hearing_recap_ready") pingKind = "recap_ready";

    let offsetSec = null;
    if (raw.hearing_offset_sec != null && Number.isFinite(Number(raw.hearing_offset_sec))) {
      offsetSec = Math.max(0, Math.floor(Number(raw.hearing_offset_sec)));
    } else if (raw.start_ms != null && Number.isFinite(Number(raw.start_ms))) {
      offsetSec = Math.max(0, Math.floor(Number(raw.start_ms) / 1000));
    }
    const createdAt = raw.created_at || raw.detected_at || new Date().toISOString();
    const dismissedAt = raw.dismissed_at || (raw.dismissed ? createdAt : null);
    const bKey = billKeyOf(raw.bill_key || raw.bill_id || "");
    const bId = billLabelOf(raw.bill_id || bKey);

    return {
      id,
      ping_kind: pingKind,
      kind: pingKind === "recap_ready" ? "recap_ready" : "bill_run",
      hearing_key: hk,
      committee_name: String(raw.committee_name || raw.committee || "Committee room").trim(),
      bill_id: bId,
      bill_key: bKey || bId,
      watchlist_id: String(raw.watchlist_id || "").trim(),
      watchlist_name: String(raw.watchlist_name || "").trim(),
      matched_topic: String(raw.matched_topic || "").trim(),
      match_reason: String(raw.match_reason || "").replace(/\s+/g, " ").trim(),
      source: String(raw.source || "transcript").trim().toLowerCase(),
      excerpt: String(raw.excerpt || raw.snippet || raw.text || "").replace(/\s+/g, " ").trim(),
      hearing_offset_sec: offsetSec,
      start_ms: offsetSec != null ? offsetSec * 1000 : null,
      live_url: safeHref(raw.live_url),
      created_at: createdAt,
      detected_at: createdAt,
      dismissed_at: dismissedAt,
      dismissed: !!(raw.dismissed || dismissedAt),
    };
  };

  const loadState = () => {
    const saved = SG.store.get(STORE_KEY, null);
    const items = {};
    if (saved && saved.items && typeof saved.items === "object") {
      for (const [k, v] of Object.entries(saved.items)) {
        const it = normItem(k, v);
        if (it) items[it.hearing_key] = it;
      }
    }
    const pings = Array.isArray(saved && saved.recent_pings)
      ? saved.recent_pings.map(normPing).filter(Boolean).slice(0, 50)
      : [];
    const serverLists = Array.isArray(saved && saved.monitored_watch_lists)
      ? saved.monitored_watch_lists.map(normWatchList).filter(Boolean)
      : [];
    /* Default ON cleanly on fresh install or v1 upgrade where live alerts were not explicitly toggled off */
    const isV2 = !!(saved && saved.v >= SCHEMA_VER);
    const liveOn = isV2 && typeof saved.live_alerts_enabled === "boolean" ? saved.live_alerts_enabled : true;
    const billsOn = isV2 && typeof saved.tracked_bills_enabled === "boolean" ? saved.tracked_bills_enabled : liveOn;
    const topicsOn = isV2 && typeof saved.topic_alerts_enabled === "boolean" ? saved.topic_alerts_enabled : true;
    return {
      v: SCHEMA_VER,
      items,
      live_alerts_enabled: liveOn,
      auto_cover_tracked: liveOn && billsOn,
      tracked_bills_enabled: billsOn,
      topic_alerts_enabled: topicsOn,
      default_channels: normChannels(saved && saved.default_channels),
      monitored_watch_lists: serverLists,
      recent_pings: pings,
    };
  };

  let state = loadState();
  let lastServerTime = null;
  let pollTimer = null;
  let hydrated = false;
  let activeSheet = null;
  const fixtureRecaps = new Map();

  const saveState = () => {
    SG.store.set(STORE_KEY, state);
  };

  const liveAlertsActive = () => !!(state.live_alerts_enabled && (state.tracked_bills_enabled || state.topic_alerts_enabled));

  const emitCoverage = (detail = {}) => {
    saveState();
    syncDom(document);
    SG.emit("coverage", {
      count: CV.count(),
      liveAlerts: liveAlertsActive(),
      autoCover: state.auto_cover_tracked,
      topicAlerts: state.topic_alerts_enabled,
      ...detail,
    });
  };

  const emitPings = (detail = {}) => {
    saveState();
    paintBanner();
    SG.emit("coverage:pings", { active: CV.activePings().length, ...detail });
  };

  /* ---------- server sync (W106P contract, graceful 404/signed-out fallback) ---------- */
  const mergeServerCoverage = (body) => {
    if (!body || typeof body !== "object") return;
    if (Array.isArray(body.items)) {
      const next = {};
      for (const raw of body.items) {
        const it = normItem(raw && raw.hearing_key, raw);
        if (it) next[it.hearing_key] = it;
      }
      state.items = next;
    } else if (body.items && typeof body.items === "object") {
      const next = {};
      for (const [k, raw] of Object.entries(body.items)) {
        const it = normItem(k, raw);
        if (it) next[it.hearing_key] = it;
      }
      state.items = next;
    }
    if (typeof body.auto_cover_tracked === "boolean") {
      state.auto_cover_tracked = body.auto_cover_tracked;
      state.tracked_bills_enabled = body.auto_cover_tracked;
    } else if (typeof body.live_alerts_enabled === "boolean") {
      state.auto_cover_tracked = body.live_alerts_enabled;
      state.tracked_bills_enabled = body.live_alerts_enabled;
    }
    if (typeof body.topic_alerts_enabled === "boolean") {
      state.topic_alerts_enabled = body.topic_alerts_enabled;
    }
    state.live_alerts_enabled = !!(state.tracked_bills_enabled || state.topic_alerts_enabled);
    if (Array.isArray(body.default_channels) && body.default_channels.length) {
      state.default_channels = normChannels(body.default_channels);
    }
    if (Array.isArray(body.monitored_watch_lists)) {
      state.monitored_watch_lists = body.monitored_watch_lists.map(normWatchList).filter(Boolean);
    }
    if (Array.isArray(body.recent_pings)) {
      mergePings(body.recent_pings, false);
    }
    emitCoverage({ from: "server" });
    paintBanner();
  };

  const mergePings = (incoming, emit = true) => {
    if (!Array.isArray(incoming) || !incoming.length) return false;
    const byId = new Map(state.recent_pings.map((p) => [p.id, p]));
    let changed = false;
    for (const raw of incoming) {
      const p = normPing(raw);
      if (!p) continue;
      const prev = byId.get(p.id);
      if (!prev) {
        byId.set(p.id, p);
        changed = true;
      } else {
        const dismissed = prev.dismissed || p.dismissed;
        const dismissedAt = prev.dismissed_at || p.dismissed_at;
        if (
          dismissed !== prev.dismissed ||
          prev.excerpt !== p.excerpt ||
          prev.match_reason !== p.match_reason ||
          prev.hearing_offset_sec !== p.hearing_offset_sec
        ) {
          byId.set(p.id, { ...prev, ...p, dismissed, dismissed_at: dismissedAt });
          changed = true;
        }
      }
    }
    if (changed) {
      state.recent_pings = [...byId.values()]
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 50);
      if (emit) emitPings({ from: "poll" });
    }
    return changed;
  };

  CV.refresh = async () => {
    if (!signedIn()) return false;
    const r = await SG.platform.get("/hearing-coverage", { timeout: 8000 });
    if (r && r.ok && r.body) {
      hydrated = true;
      mergeServerCoverage(r.body);
      return true;
    }
    return false;
  };

  const mutSeq = Object.create(null);
  const bumpSeq = (k) => { mutSeq[k] = (mutSeq[k] || 0) + 1; return mutSeq[k]; };

  const putCoverageApi = async (item, seq) => {
    if (!signedIn() || !item || !item.hearing_key) return { ok: false, status: 0, local: true };
    const payload = {
      committee_name: item.committee_name,
      meeting_date: item.meeting_date || null,
      ping_bills: item.ping_bills,
      ping_any_tracked: item.ping_any_tracked,
      deliver_recap: true,
      channels: item.channels,
    };
    const r = await SG.platform.put(`/hearing-coverage/${encodeURIComponent(item.hearing_key)}`, payload, { timeout: 8000 });
    if (r && r.ok && r.body && typeof r.body === "object") {
      if (seq != null && mutSeq[item.hearing_key] !== seq) return r;
      const merged = normItem(item.hearing_key, { ...item, ...r.body });
      if (merged) {
        state.items[merged.hearing_key] = merged;
        saveState();
      }
    }
    return r;
  };

  const deleteCoverageApi = async (hearingKey) => {
    if (!signedIn() || !hearingKey) return { ok: false, status: 0, local: true };
    return SG.platform.del(`/hearing-coverage/${encodeURIComponent(hearingKey)}`, { timeout: 8000 });
  };

  const patchPreferencesApi = async () => {
    if (!signedIn()) return { ok: false, status: 0, local: true };
    const billsOn = !!(state.live_alerts_enabled && state.tracked_bills_enabled);
    const topicsOn = !!(state.live_alerts_enabled && state.topic_alerts_enabled);
    return SG.platform.patch("/hearing-coverage/preferences", {
      live_alerts_enabled: billsOn,
      auto_cover_tracked: billsOn,
      topic_alerts_enabled: topicsOn,
      default_channels: state.default_channels,
    }, { timeout: 8000 });
  };

  /* Inspect SG.onair / live hearings whenever Live Alerts are ON */
  const inspectLiveRooms = () => {
    if (!state.live_alerts_enabled || !state.tracked_bills_enabled) return;
    const lv = db(() => SG.db.live(), null);
    const liveHearings = (lv && Array.isArray(lv.hearings) ? lv.hearings : []);
    if (!liveHearings.length) return;
    const added = [];
    for (const h of liveHearings) {
      const hk = keyOf(h);
      if (!hk) continue;
      const cov = state.items[hk] || null;
      const wanted = new Set(((cov && cov.ping_bills) || []).map(billLabelOf));
      const matchesBill = (billStr) => {
        const lbl = billLabelOf(billStr);
        if (!lbl) return false;
        if (wanted.has(lbl)) return true;
        return isBillTracked(billStr);
      };
      const cur = h.on_air && h.on_air.current;
      if (cur && cur.bill && matchesBill(cur.bill_ref || cur.bill)) {
        const lbl = billLabelOf(cur.bill_ref || cur.bill);
        added.push({
          id: `live:${hk}:${lbl}`,
          ping_kind: "bill_mention",
          hearing_key: hk,
          committee_name: (cov && cov.committee_name) || committeeNameOf(h),
          bill_id: lbl,
          bill_key: billKeyOf(cur.bill_ref || cur.bill),
          source: "agenda",
          excerpt: String(cur.label || `${formatBillCode(lbl)} called in committee`).trim(),
          created_at: cur.at || new Date().toISOString(),
        });
      }
      const sliq = h.on_air && h.on_air.sliq_content_id;
      const tx = sliq && SG.onair && typeof SG.onair.transcript === "function" ? SG.onair.transcript(sliq) : null;
      if (tx && Array.isArray(tx.lines) && tx.lines.length) {
        const recentLines = tx.lines.slice(-6);
        for (const ln of recentLines) {
          const m = /\b(HB|SB|HR|SR|HCR|SCR|HJR|SJR)\s*-?\s*(\d{1,5})\b/i.exec(ln.text || "");
          if (!m) continue;
          const lbl = `${m[1].toUpperCase()}${m[2]}`;
          if (!matchesBill(lbl)) continue;
          added.push({
            id: `livetx:${hk}:${lbl}`,
            ping_kind: "bill_mention",
            hearing_key: hk,
            committee_name: (cov && cov.committee_name) || committeeNameOf(h),
            bill_id: lbl,
            bill_key: lbl,
            source: "transcript",
            excerpt: String(ln.text || "").trim(),
            created_at: ln.at || new Date().toISOString(),
          });
        }
      }
    }
    if (added.length) mergePings(added, true);
  };

  CV.pollPings = async () => {
    inspectLiveRooms();
    if (!signedIn()) return false;
    const qs = lastServerTime ? `?since=${encodeURIComponent(lastServerTime)}` : "";
    const r = await SG.platform.get(`/hearing-coverage/pings${qs}`, { timeout: 8000 });
    if (r && r.ok && r.body) {
      if (r.body.server_time) lastServerTime = String(r.body.server_time);
      if (Array.isArray(r.body.pings)) mergePings(r.body.pings, true);
      return true;
    }
    return false;
  };

  /* ---------- Monitored watch lists helper (server first, local college.lists() fallback) ---------- */
  CV.monitoredWatchLists = () => {
    if (Array.isArray(state.monitored_watch_lists) && state.monitored_watch_lists.length) {
      return state.monitored_watch_lists.map((w) => ({ ...w, goals: w.goals.slice() }));
    }
    const Cl = SG.lane && SG.lane.college;
    const localLists = Cl && typeof Cl.lists === "function" ? db(() => Cl.lists(), []) || [] : [];
    return localLists.map((l) => normWatchList({
      id: l.id,
      name: l.name,
      goals: Array.isArray(l.goals) ? l.goals : (l.rule_text ? [l.rule_text] : []),
      bill_count: Array.isArray(l.keys) ? l.keys.length : 0,
    })).filter(Boolean);
  };

  /* ---------- public state API ---------- */
  CV.keyOf = keyOf;
  CV.isCovered = (hearingOrKey) => {
    const k = keyOf(hearingOrKey);
    return !!(k && state.items[k]);
  };
  CV.hasRecapQueued = CV.isCovered;
  CV.get = (hearingOrKey) => {
    const k = keyOf(hearingOrKey);
    return k && state.items[k] ? { ...state.items[k] } : null;
  };
  CV.list = () => Object.values(state.items).map((x) => ({ ...x }));
  CV.count = () => Object.keys(state.items).length;
  CV.matchedBills = matchedBills;
  CV.liveAlertsOn = () => liveAlertsActive();
  CV.autoCover = () => !!(state.live_alerts_enabled && state.tracked_bills_enabled);
  CV.topicAlertsOn = () => !!(state.live_alerts_enabled && state.topic_alerts_enabled);
  CV.defaultChannels = () => state.default_channels.slice();
  CV.prefs = () => ({
    live_alerts_enabled: state.live_alerts_enabled,
    auto_cover_tracked: state.live_alerts_enabled && state.tracked_bills_enabled,
    tracked_bills_enabled: state.tracked_bills_enabled,
    topic_alerts_enabled: state.topic_alerts_enabled,
    default_channels: state.default_channels.slice(),
  });

  CV.setLiveAlerts = (on, from) => {
    const next = !!on;
    if (state.live_alerts_enabled === next) return next;
    state.live_alerts_enabled = next;
    if (next && !state.tracked_bills_enabled && !state.topic_alerts_enabled) {
      state.tracked_bills_enabled = true;
      state.topic_alerts_enabled = true;
    }
    state.auto_cover_tracked = state.live_alerts_enabled && state.tracked_bills_enabled;
    emitCoverage({ what: "preferences" });
    patchPreferencesApi();
    if (ui && ui.toast) {
      ui.toast(next ? "Live alerts on" : "Live alerts paused", {
        icon: next ? "check" : "bell",
        from,
      });
    }
    return next;
  };

  CV.setAutoCover = (on, from) => {
    const next = !!on;
    state.tracked_bills_enabled = next;
    if (next) state.live_alerts_enabled = true;
    else if (!state.topic_alerts_enabled) state.live_alerts_enabled = false;
    state.auto_cover_tracked = state.live_alerts_enabled && state.tracked_bills_enabled;
    emitCoverage({ what: "preferences" });
    patchPreferencesApi();
    return state.auto_cover_tracked;
  };

  CV.setTopicAlerts = (on) => {
    const next = !!on;
    state.topic_alerts_enabled = next;
    if (next) state.live_alerts_enabled = true;
    else if (!state.tracked_bills_enabled) state.live_alerts_enabled = false;
    state.auto_cover_tracked = state.live_alerts_enabled && state.tracked_bills_enabled;
    emitCoverage({ what: "preferences" });
    patchPreferencesApi();
    return state.topic_alerts_enabled;
  };

  CV.setDefaultChannels = (channels) => {
    state.default_channels = normChannels(channels);
    emitCoverage({ what: "preferences" });
    patchPreferencesApi();
    return state.default_channels.slice();
  };

  CV.setPrefs = (patch = {}, from) => {
    if (!patch || typeof patch !== "object") return CV.prefs();
    if (typeof patch.live_alerts_enabled === "boolean") {
      state.live_alerts_enabled = patch.live_alerts_enabled;
      if (state.live_alerts_enabled && !state.tracked_bills_enabled && !state.topic_alerts_enabled) {
        state.tracked_bills_enabled = true;
        state.topic_alerts_enabled = true;
      }
    }
    if (typeof patch.auto_cover_tracked === "boolean") {
      state.tracked_bills_enabled = patch.auto_cover_tracked;
      if (patch.auto_cover_tracked) state.live_alerts_enabled = true;
    } else if (typeof patch.tracked_bills_enabled === "boolean") {
      state.tracked_bills_enabled = patch.tracked_bills_enabled;
      if (patch.tracked_bills_enabled) state.live_alerts_enabled = true;
    }
    if (typeof patch.topic_alerts_enabled === "boolean") {
      state.topic_alerts_enabled = patch.topic_alerts_enabled;
      if (patch.topic_alerts_enabled) state.live_alerts_enabled = true;
    }
    if (!state.tracked_bills_enabled && !state.topic_alerts_enabled) {
      state.live_alerts_enabled = false;
    }
    if (Array.isArray(patch.default_channels) && patch.default_channels.length) {
      state.default_channels = normChannels(patch.default_channels);
    }
    state.auto_cover_tracked = state.live_alerts_enabled && state.tracked_bills_enabled;
    emitCoverage({ what: "preferences" });
    patchPreferencesApi();
    if (from && ui && ui.toast && typeof patch.toast === "string" && patch.toast) {
      ui.toast(patch.toast, { icon: "check", from });
    }
    return CV.prefs();
  };

  CV.save = (hearingOrKey, patch = {}) => {
    const h = resolveHearing(hearingOrKey);
    const k = keyOf(hearingOrKey);
    if (!k) return null;
    const prev = state.items[k] || null;
    const bills = matchedBills(h);
    const trackedKeys = bills.filter((b) => b.tracked).map((b) => b.key);
    const next = normItem(k, {
      committee_name: (prev && prev.committee_name) || committeeNameOf(h),
      meeting_date: (prev && prev.meeting_date) || meetingDateOf(h),
      ping_bills: prev ? prev.ping_bills : trackedKeys,
      ping_any_tracked: prev ? prev.ping_any_tracked : true,
      deliver_recap: true,
      channels: prev ? prev.channels : state.default_channels,
      ...patch,
      updated_at: new Date().toISOString(),
    });
    if (!next) return null;
    const seq = bumpSeq(k);
    state.items[k] = next;
    emitCoverage({ what: "put", key: k });
    putCoverageApi(next, seq);
    return { ...next };
  };

  CV.remove = (hearingOrKey, from, opts = {}) => {
    const k = keyOf(hearingOrKey);
    if (!k || !state.items[k]) return false;
    const prev = { ...state.items[k] };
    bumpSeq(k);
    delete state.items[k];
    emitCoverage({ what: "delete", key: k });
    deleteCoverageApi(k);
    if (!opts.silent && ui && ui.toast) {
      ui.toast("Recap canceled", {
        icon: "doc",
        from,
        undo: () => {
          const seq = bumpSeq(k);
          state.items[k] = prev;
          emitCoverage({ what: "put", key: k });
          putCoverageApi(prev, seq);
        },
      });
    }
    return true;
  };

  CV.toggle = (hearingOrKey, from) => {
    const h = resolveHearing(hearingOrKey);
    const k = keyOf(hearingOrKey);
    if (!k) return false;
    if (state.items[k]) {
      CV.remove(k, from);
      return false;
    }
    const item = CV.save(h || k, { deliver_recap: true });
    if (item && ui && ui.toast) {
      ui.toast(`Recap queued for ${item.committee_name}`, {
        icon: "check",
        from,
        undo: () => { CV.remove(k, from, { silent: true }); },
      });
    }
    return true;
  };

  CV.activePings = () => state.recent_pings
    .filter((p) => (p.ping_kind === "bill_mention" || p.ping_kind === "topic_match") && !p.dismissed)
    .map((p) => ({ ...p }));

  CV.livePings = (opts = {}) => state.recent_pings
    .filter((p) => (p.ping_kind === "bill_mention" || p.ping_kind === "topic_match") && (!opts.activeOnly || !p.dismissed))
    .map((p) => ({ ...p }));

  CV.allPings = () => state.recent_pings.map((p) => ({ ...p }));

  CV.dismissPing = (id) => {
    const pid = String(id || "").trim();
    if (!pid) return false;
    const p = state.recent_pings.find((x) => x.id === pid);
    if (!p) return false;
    p.dismissed = true;
    p.dismissed_at = new Date().toISOString();
    emitPings({ what: "dismiss", id: pid });
    if (signedIn() && !/^demo-|^live:|^livetx:/.test(pid)) {
      SG.platform.post(`/hearing-coverage/pings/${encodeURIComponent(pid)}/dismiss`, {}, { timeout: 8000 });
    }
    return true;
  };

  /* Preview a live ping on demand (?demo-ping=1 or explicit call for QA/demos; never shown unasked) */
  CV.previewPing = (opts = {}) => {
    const hs = db(() => SG.db.hearings({}), []) || [];
    const target = hs.find((x) => x && x.status === "live") || hs.find((x) => x && x.status === "upcoming") || hs[0] || {};
    const hk = keyOf(opts.hearing_key || target.hearing_id || "demo-hearing");
    const kind = opts.ping_kind || (opts.kind === "topic_match" ? "topic_match" : "bill_mention");
    const base = kind === "topic_match"
      ? {
          id: opts.id || `demo-topic-${Date.now()}`,
          ping_kind: "topic_match",
          hearing_key: hk,
          committee_name: opts.committee_name || committeeNameOf(target) || "Senate Judiciary",
          watchlist_id: opts.watchlist_id || "wl-corrections",
          watchlist_name: opts.watchlist_name || "Corrections & Prison Siting",
          matched_topic: opts.matched_topic || "Prison siting & land sale",
          match_reason: opts.match_reason || "Committee members are debating county approval rules for state facility land acquisitions.",
          source: opts.source || "transcript",
          excerpt: opts.excerpt || "...before any parcel transfer for a correctional facility moves forward, the local quorum court would hold a public hearing...",
          hearing_offset_sec: opts.hearing_offset_sec != null ? opts.hearing_offset_sec : 754,
          live_url: opts.live_url || "",
          created_at: opts.created_at || new Date().toISOString(),
          dismissed: false,
        }
      : {
          id: opts.id || `demo-ping-${Date.now()}`,
          ping_kind: "bill_mention",
          hearing_key: hk,
          committee_name: opts.committee_name || committeeNameOf(target) || "Senate Judiciary",
          bill_id: opts.bill_id || "SB10",
          bill_key: opts.bill_key || "2027R:SB10",
          source: opts.source || "transcript",
          excerpt: opts.excerpt || "...moving to Senate Bill 10 on the Franklin County property transfer and local matching requirements...",
          hearing_offset_sec: opts.hearing_offset_sec != null ? opts.hearing_offset_sec : 754,
          live_url: opts.live_url || "",
          created_at: opts.created_at || new Date().toISOString(),
          dismissed: false,
        };
    const p = normPing(base);
    if (!p) return null;
    state.recent_pings = [p, ...state.recent_pings.filter((x) => x.id !== p.id)].slice(0, 50);
    emitPings({ what: "preview", id: p.id });
    return { ...p };
  };

  /* Register/read optional fixture recap for QA or offline demos */
  CV.setRecapFixture = (hearingKey, recap) => {
    const k = keyOf(hearingKey);
    if (!k) return;
    if (!recap) fixtureRecaps.delete(k);
    else fixtureRecaps.set(k, recap);
  };
  CV.recapFixture = (hearingKey) => fixtureRecaps.get(keyOf(hearingKey)) || null;

  /* ---------- Time & Formatting Helpers ---------- */
  const fmtOffset = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h
      ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
      : `${m}:${String(r).padStart(2, "0")}`;
  };

  const fmtTs = (ms) => fmtOffset(Math.floor((Number(ms) || 0) / 1000));

  const relTime = (iso) => {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "Just now";
    const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (diffSec < 60) return "Just now";
    const m = Math.floor(diffSec / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return db(() => SG.time.clock(iso), "Earlier");
  };

  const highlightBillInExcerpt = (excerpt, billId) => {
    const text = String(excerpt || "");
    if (!text) return "";
    const code = billLabelOf(billId);
    const m = /^([A-Z]+)(\d+)$/.exec(code);
    if (!m) return esc(text);
    const [, pref, num] = m;
    const names = {
      SB: "Senate\\s+Bill",
      HB: "House\\s+Bill",
      SR: "Senate\\s+Resolution",
      HR: "House\\s+Resolution",
      SCR: "Senate\\s+Concurrent\\s+Resolution",
      HCR: "House\\s+Concurrent\\s+Resolution",
      SJR: "Senate\\s+Joint\\s+Resolution",
      HJR: "House\\s+Joint\\s+Resolution",
    };
    const longForm = names[pref] ? `|${names[pref]}\\s+${num}` : "";
    const re = new RegExp(`\\b(${pref}\\s*-?\\s*${num}${longForm})\\b`, "gi");
    let out = "";
    let last = 0;
    let hit;
    while ((hit = re.exec(text))) {
      out += esc(text.slice(last, hit.index)) + `<mark class="cv-pcard-hl">${esc(hit[0])}</mark>`;
      last = hit.index + hit[0].length;
    }
    return out + esc(text.slice(last));
  };

  const SPARK_SVG = '<svg class="sg-i cv-spark-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>' +
    '<path d="M16.24 7.76a6 6 0 0 1 0 8.48M7.76 16.24a6 6 0 0 1 0-8.48"/>' +
    '<path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/></svg>';

  /* ---------- UI Markup Builders ---------- */
  const dataAttrsFor = (hearingOrKey) => {
    const h = resolveHearing(hearingOrKey);
    const k = keyOf(hearingOrKey);
    const cmte = committeeNameOf(h);
    const dt = meetingDateOf(h);
    return `data-cv-key="${esc(k)}" data-cv-cmte="${esc(cmte)}"${dt ? ` data-cv-date="${esc(dt)}"` : ""}`;
  };

  /* Global "Live alerts" Status Control for Calendar, Hearings, On Air, and Alerts headers */
  CV.statusPillHtml = (opts = {}) => {
    const on = liveAlertsActive();
    const cls = opts.cls ? ` ${opts.cls}` : "";
    const label = on ? "Live alerts" : "Live alerts · Paused";
    const aria = on ? "Live alerts on. Open live alert settings" : "Live alerts paused. Open live alert settings";
    return `<button type="button" class="cv-alerts-pill${cls}" data-cv-alerts-btn data-live-on="${on}" aria-haspopup="dialog" aria-label="${esc(aria)}" data-ui>` +
      `<span class="cv-alerts-dot" aria-hidden="true"></span>` +
      `<span class="cv-alerts-lbl">${esc(label)}</span></button>`;
  };

  /* Quiet per-meeting "Get recap" / "Recap queued" control for Calendar rows, Hearings rows, & On Air cards */
  CV.pillHtml = (hearingOrKey, opts = {}) => {
    const k = keyOf(hearingOrKey);
    if (!k) return "";
    const on = CV.isCovered(k);
    const cmte = committeeNameOf(resolveHearing(hearingOrKey));
    const xs = opts.size === "xs";
    const attrs = dataAttrsFor(hearingOrKey);
    const label = on ? "Recap queued" : "Get recap";
    const aria = on ? `Recap queued for ${cmte}. Click to cancel` : `Get recap for ${cmte}`;
    const btn = `<button type="button" class="cv-pill${xs ? " cv-pill--xs" : ""}" data-cv-toggle ${attrs} aria-pressed="${on}" aria-label="${esc(aria)}" data-ui>` +
      `${ui.icon(on ? "check" : "doc")}<span>${label}</span></button>`;
    return `<span class="cv-pill-wrap${xs ? " cv-pill-wrap--xs" : ""}" data-cv-wrap="${esc(k)}" data-cv-mode="${xs ? "pill-xs" : "pill"}" data-queued="${on}">${btn}</span>`;
  };

  /* Quiet "Get recap" / "Recap queued" button for Upcoming & Live Hearing detail heroes */
  CV.heroControlHtml = (hearingOrKey, opts = {}) => {
    const k = keyOf(hearingOrKey);
    if (!k) return "";
    const on = CV.isCovered(k);
    const cmte = committeeNameOf(resolveHearing(hearingOrKey));
    const pillStyle = !!opts.pill;
    const attrs = dataAttrsFor(hearingOrKey);
    const label = on ? "Recap queued" : "Get recap";
    const aria = on ? `Recap queued for ${cmte}. Click to cancel` : `Get recap for ${cmte}`;
    const btn = `<button type="button" class="cv-hero-btn" data-cv-toggle ${attrs} aria-pressed="${on}" aria-label="${esc(aria)}" data-ui>` +
      `${ui.icon(on ? "check" : "doc")}<span>${label}</span></button>`;
    return `<span class="cv-hero-ctl${pillStyle ? " cv-hero-ctl--pill" : ""}" data-cv-wrap="${esc(k)}" data-cv-mode="${pillStyle ? "hero-pill" : "hero"}" data-queued="${on}">${btn}</span>`;
  };

  /* Calm confidence chip under Upcoming / Live Hearing hero when Live Alerts are monitoring */
  CV.heroMetaHtml = (hearingOrKey, opts = {}) => {
    const on = liveAlertsActive();
    if (!on) return "";
    const h = resolveHearing(hearingOrKey);
    const bills = matchedBills(h, opts.bills);
    const trackedCount = bills.filter((b) => b.tracked).length;
    const bits = ["Watching live"];
    if (trackedCount > 0 && state.tracked_bills_enabled) {
      bits.push(`${trackedCount} tracked ${trackedCount === 1 ? "bill" : "bills"}`);
    } else if (state.tracked_bills_enabled && state.topic_alerts_enabled) {
      bits.push("Bills & topics");
    } else if (state.topic_alerts_enabled) {
      bits.push("Watch-list topics");
    } else {
      bits.push("Tracked bills");
    }
    return `<button type="button" class="cv-hero-meta" data-cv-alerts-btn aria-haspopup="dialog" data-ui>` +
      `<span class="cv-hero-meta-dot" aria-hidden="true"></span>` +
      `<span class="cv-hero-meta-t">${esc(bits.join(" · "))}</span>` +
      `${ui.icon("settings")}</button>`;
  };

  /* Retired legacy strip (replaced by the header Live alerts pill) */
  CV.stripHtml = () => "";

  /* Sync rendered buttons & header status pills in place across any surface without full re-render */
  const syncDom = (root = document) => {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-cv-wrap]").forEach((wrap) => {
      const k = wrap.getAttribute("data-cv-wrap");
      const mode = wrap.getAttribute("data-cv-mode") || "pill";
      const btn = wrap.querySelector("[data-cv-toggle]");
      const cmte = (btn && btn.getAttribute("data-cv-cmte")) || "";
      const dt = (btn && btn.getAttribute("data-cv-date")) || "";
      const h = { hearing_key: k, committee_name: cmte, meeting_date: dt };
      let html = "";
      if (mode === "hero") html = CV.heroControlHtml(h);
      else if (mode === "hero-pill") html = CV.heroControlHtml(h, { pill: true, compact: true });
      else if (mode === "pill-xs") html = CV.pillHtml(h, { size: "xs" });
      else html = CV.pillHtml(h);
      if (html) {
        const next = SG.h(html);
        if (next && wrap.parentNode) wrap.parentNode.replaceChild(next, wrap);
      }
    });
    root.querySelectorAll("[data-cv-meta-slot]").forEach((slot) => {
      const k = slot.getAttribute("data-cv-meta-slot");
      slot.innerHTML = CV.heroMetaHtml(k);
    });
    const on = liveAlertsActive();
    root.querySelectorAll(".cv-alerts-pill[data-cv-alerts-btn]").forEach((btn) => {
      btn.setAttribute("data-live-on", String(on));
      btn.setAttribute("aria-label", on ? "Live alerts on. Open live alert settings" : "Live alerts paused. Open live alert settings");
      const lbl = btn.querySelector(".cv-alerts-lbl");
      if (lbl) lbl.textContent = on ? "Live alerts" : "Live alerts · Paused";
    });
    root.querySelectorAll("[data-cv-row-watch]").forEach((el) => {
      el.hidden = !on;
    });
  };
  CV.syncDom = syncDom;

  /* ---------- Redesigned Global Live Alerts Sheet ---------- */
  CV.openAlertsSheet = (from) => {
    const asNow = SG.shell && SG.shell.isDesk && SG.shell.isDesk() ? "dialog" : "sheet";

    const renderBody = () => {
      const masterOn = liveAlertsActive();
      const billsOn = state.tracked_bills_enabled;
      const topicsOn = state.topic_alerts_enabled;
      const wls = CV.monitoredWatchLists();
      const queued = CV.list().sort((a, b) => String(a.meeting_date || "").localeCompare(String(b.meeting_date || "")));

      const masterSwitch = ui.switch({
        label: "",
        aria: "Live committee alerts",
        on: masterOn,
        name: "cv-master",
        manual: true,
        attrs: "data-cv-master",
      });
      const billsSwitch = ui.switch({
        label: "",
        aria: "Tracked bills alerts",
        on: masterOn && billsOn,
        name: "cv-tracked-bills",
        manual: true,
        attrs: "data-cv-tracked-bills",
      });
      const topicsSwitch = ui.switch({
        label: "",
        aria: "Watch-list topic alerts",
        on: masterOn && topicsOn,
        name: "cv-topic-alerts",
        manual: true,
        attrs: "data-cv-topic-alerts",
      });

      const statusSub = masterOn
        ? (wls.length ? `Active · Monitoring ${wls.length} ${wls.length === 1 ? "watch list" : "watch lists"}` : "Active")
        : "Paused";

      const wlRows = wls.length
        ? `<ul class="cv-wl-list" aria-label="Monitored watch lists">${wls.map((wl) => {
            const href = wl.id ? `#/list/${encodeURIComponent(wl.id)}` : "#/lists";
            const hasGoals = wl.goals && wl.goals.length > 0;
            const preview = hasGoals ? wl.goals.join(" · ") : "";
            const active = masterOn && (hasGoals || wl.bill_count > 0);
            const billsMeta = wl.bill_count > 0 ? `<span class="cv-wl-cnt" data-ui>${wl.bill_count} ${wl.bill_count === 1 ? "bill" : "bills"}</span>` : "";
            const trail = hasGoals
              ? `<a class="cv-wl-go" href="${esc(href)}" data-cv-close-nav aria-label="${esc(`Open ${wl.name}`)}" data-ui>${ui.icon("chev-r")}</a>`
              : `<a class="cv-wl-add" href="${esc(href)}" data-cv-close-nav data-ui>Add goals</a>`;
            return `<li class="cv-wl-row" data-active="${active}">` +
              `<span class="cv-wl-dot" aria-hidden="true"></span>` +
              `<div class="cv-wl-main">` +
                `<div class="cv-wl-top"><a class="cv-wl-name" href="${esc(href)}" data-cv-close-nav>${esc(wl.name)}</a>${billsMeta}</div>` +
                (preview ? `<p class="cv-wl-goal" data-ui>${esc(preview)}</p>` : "") +
              `</div>` +
              trail +
            `</li>`;
          }).join("")}</ul>`
        : `<div class="cv-sheet-empty" data-ui><span>No watch lists yet.</span> <a class="cv-wl-add" href="#/lists" data-cv-close-nav>Create watch list</a></div>`;

      const chBtns = CHANNELS.map((c) => {
        const on = state.default_channels.includes(c.id);
        return `<button type="button" class="cv-ch-btn" data-cv-pref-ch="${esc(c.id)}" aria-pressed="${on}" data-ui>` +
          `${on ? ui.icon("check") : ""}` +
          `<span>${esc(c.label)}</span></button>`;
      }).join("");

      const queuedSec = queued.length
        ? `<section class="cv-sheet-sec" aria-label="Queued recaps">` +
            `<div class="cv-sheet-sec-h"><h3 class="cv-sheet-h" data-ui>Queued recaps</h3><span class="cv-sheet-badge" data-ui>${queued.length}</span></div>` +
            `<ul class="cv-queued-list">${queued.map((it) => {
              const dtTxt = it.meeting_date ? db(() => SG.time.date(`${it.meeting_date}T12:00:00-06:00`), it.meeting_date) : "";
              return `<li class="cv-queued-row">` +
                `<a class="cv-queued-link" href="#/hearing/${encodeURIComponent(it.hearing_key)}" data-cv-close-nav>` +
                  `<span class="cv-queued-name">${esc(it.committee_name)}</span>` +
                  (dtTxt ? `<span class="cv-queued-dt" data-ui>${esc(dtTxt)}</span>` : "") +
                `</a>` +
                `<button type="button" class="cv-queued-rm" data-cv-remove-recap="${esc(it.hearing_key)}" aria-label="${esc(`Cancel recap for ${it.committee_name}`)}" data-ui>${ui.icon("x")}</button>` +
              `</li>`;
            }).join("")}</ul>` +
          `</section>`
        : "";

      return `<div class="cv-sheet" data-cv-alerts-sheet>` +
        `<div class="cv-master-card" data-live-on="${masterOn}">` +
          `<div class="cv-master-l">` +
            `<span class="cv-alerts-dot cv-alerts-dot--lg" aria-hidden="true"></span>` +
            `<div class="cv-sheet-row-t">` +
              `<span class="cv-master-title" data-ui>Live committee alerts</span>` +
              `<span class="cv-master-sub" data-ui>${esc(statusSub)}</span>` +
            `</div>` +
          `</div>` +
          masterSwitch +
        `</div>` +
        `<section class="cv-sheet-sec" aria-label="Alert sources">` +
          `<div class="cv-group-card" data-dim="${!masterOn}">` +
            `<div class="cv-group-row">` +
              `<div class="cv-sheet-row-t">` +
                `<span class="cv-sheet-row-l" data-ui>Tracked bills</span>` +
                `<span class="cv-sheet-row-d" data-ui>Instant ping when a watched bill is called in committee</span>` +
              `</div>` +
              billsSwitch +
            `</div>` +
            `<div class="cv-group-row">` +
              `<div class="cv-sheet-row-t">` +
                `<span class="cv-sheet-row-l" data-ui>Watch-list topics</span>` +
                `<span class="cv-sheet-row-d" data-ui>AI monitoring of live transcripts against your goals</span>` +
              `</div>` +
              topicsSwitch +
            `</div>` +
          `</div>` +
        `</section>` +
        `<section class="cv-sheet-sec" aria-label="Monitored watch lists">` +
          `<div class="cv-sheet-sec-h"><h3 class="cv-sheet-h" data-ui>Monitored watch lists</h3>` +
          (wls.length ? `<span class="cv-sheet-badge" data-ui>${wls.length}</span>` : "") + `</div>` +
          wlRows +
        `</section>` +
        `<section class="cv-sheet-sec" aria-label="Delivery channels">` +
          `<h3 class="cv-sheet-h" data-ui>Delivery</h3>` +
          `<div class="cv-ch-row cv-ch-row--two" role="group" aria-label="Delivery channels">${chBtns}</div>` +
        `</section>` +
        queuedSec +
        `<div class="cv-sheet-foot">` +
          `<a class="cv-sheet-all-link" href="#/settings?section=alerts" data-cv-close-nav data-cv-all-settings data-ui>` +
            `<span>All notification settings</span>${ui.icon("chev-r")}` +
          `</a>` +
          ui.button("Done", { kind: "primary", size: "s", attrs: "data-close" }) +
        `</div></div>`;
    };

    const rec = ui.sheet(renderBody(), {
      title: "Live alerts",
      label: "Live alerts settings",
      as: asNow,
      from,
      onClose: () => { activeSheet = null; },
    });
    activeSheet = rec;
    if (!rec || !rec.panel) return rec;

    const panel = rec.panel;
    const repaint = () => {
      const body = panel.querySelector(".sg-sheet-b");
      if (body) body.innerHTML = renderBody();
    };

    panel.addEventListener("click", (e) => {
      const nav = e.target && e.target.closest ? e.target.closest("[data-cv-close-nav]") : null;
      if (nav) {
        ui.closeLayer(rec);
        return;
      }
      const t = e.target && e.target.closest
        ? e.target.closest("[data-cv-master],[data-cv-tracked-bills],[data-cv-topic-alerts],[data-cv-pref-ch],[data-cv-remove-recap]")
        : null;
      if (!t) return;
      if (t.hasAttribute("data-cv-master")) {
        CV.setLiveAlerts(!liveAlertsActive(), t);
        repaint();
        return;
      }
      if (t.hasAttribute("data-cv-tracked-bills")) {
        CV.setAutoCover(!(liveAlertsActive() && state.tracked_bills_enabled), t);
        repaint();
        return;
      }
      if (t.hasAttribute("data-cv-topic-alerts")) {
        CV.setTopicAlerts(!(liveAlertsActive() && state.topic_alerts_enabled));
        repaint();
        return;
      }
      if (t.hasAttribute("data-cv-pref-ch")) {
        const ch = t.getAttribute("data-cv-pref-ch");
        const set = new Set(state.default_channels);
        if (set.has(ch) && set.size > 1) set.delete(ch);
        else set.add(ch);
        CV.setDefaultChannels([...set]);
        repaint();
        return;
      }
      if (t.hasAttribute("data-cv-remove-recap")) {
        const key = t.getAttribute("data-cv-remove-recap");
        CV.remove(key, t, { silent: false });
        repaint();
      }
    });

    return rec;
  };
  CV.openSheet = (_hearingOrKey, from) => CV.openAlertsSheet(from);

  /* ---------- Dual-Mode Live Ping Card Builder (Floating Banner, Inbox, On Air) ---------- */
  const pingJumpInfo = (p) => {
    const hasOff = p.hearing_offset_sec != null && Number.isFinite(p.hearing_offset_sec);
    const href = hasOff
      ? `#/hearing/${encodeURIComponent(p.hearing_key)}?t=${p.hearing_offset_sec}`
      : (p.live_url || `#/hearing/${encodeURIComponent(p.hearing_key)}?live=1`);
    const label = hasOff ? `Jump to ${fmtOffset(p.hearing_offset_sec)}` : "Watch live";
    const external = /^https?:\/\//i.test(href);
    return { href, label, external };
  };

  CV.pingCardHtml = (ping, opts = {}) => {
    const p = normPing(ping);
    if (!p || p.ping_kind === "recap_ready") return "";
    const isTopic = p.ping_kind === "topic_match";
    const variant = opts.floating ? "float" : (opts.compact ? "compact" : "inline");
    const jump = pingJumpInfo(p);
    const rel = relTime(p.created_at);
    const jumpAttrs = `${jump.external ? ' target="_blank" rel="noopener"' : ""} ${opts.floating ? `data-cv-ping-watch="${esc(p.id)}"` : ""}`;
    const dismissBtn = opts.dismissible !== false
      ? `<button type="button" class="cv-pcard-x" data-cv-ping-dismiss="${esc(p.id)}" aria-label="${esc(`Dismiss ${isTopic ? "topic match" : "bill"} ping`)}" data-ui>${ui.icon("x")}</button>`
      : "";

    if (isTopic) {
      const wlName = p.watchlist_name || "Watch list";
      const topic = p.matched_topic || "Topic match";
      const wlHref = p.watchlist_id ? `#/list/${encodeURIComponent(p.watchlist_id)}` : "#/lists";
      return `<article class="cv-pcard cv-pcard--topic cv-pcard--${variant}" data-cv-ping="${esc(p.id)}" data-ping-kind="topic_match" data-ui>` +
        `<div class="cv-pcard-top">` +
          `<div class="cv-pcard-id">` +
            `<span class="cv-pcard-badge cv-pcard-badge--topic">${SPARK_SVG}<span>${esc(wlName)}</span></span>` +
            `<span class="cv-pcard-topic">${esc(topic)}</span>` +
          `</div>` +
          `<div class="cv-pcard-r"><span class="cv-pcard-time">${esc(rel)}</span>${dismissBtn}</div>` +
        `</div>` +
        `<div class="cv-pcard-body">` +
          `<p class="cv-pcard-cmte-line">${esc(p.committee_name)}</p>` +
          (p.match_reason ? `<p class="cv-pcard-reason">${esc(p.match_reason)}</p>` : "") +
          (p.excerpt ? `<blockquote class="cv-pcard-quote">&ldquo;${esc(p.excerpt.replace(/^[“"]+|[”"]+$/g, ""))}&rdquo;</blockquote>` : "") +
        `</div>` +
        `<div class="cv-pcard-acts">` +
          `<a class="cv-pcard-jump cv-pcard-jump--topic" href="${esc(jump.href)}"${jumpAttrs}>${ui.icon("play")}<span>${esc(jump.label)}</span></a>` +
          `<a class="cv-pcard-sec" href="${esc(wlHref)}">Open watch list</a>` +
          (opts.moreCount > 0 ? `<a class="cv-pcard-more" href="#/alerts">+${opts.moreCount} more</a>` : "") +
        `</div>` +
      `</article>`;
    }

    const billCode = formatBillCode(p.bill_id || p.bill_key) || "Tracked bill";
    const billHref = p.bill_key ? `#/bill/${p.bill_key}` : (p.bill_id ? `#/bill/${p.bill_id}` : "");
    const badgeLabel = p.source === "agenda" ? "Agenda" : "Bill called";
    return `<article class="cv-pcard cv-pcard--bill cv-pcard--${variant}" data-cv-ping="${esc(p.id)}" data-ping-kind="bill_mention" data-ui>` +
      `<div class="cv-pcard-top">` +
        `<div class="cv-pcard-id">` +
          `<span class="cv-pcard-badge cv-pcard-badge--bill"><span class="cv-live-dot" aria-hidden="true"></span><span>${esc(badgeLabel)}</span></span>` +
          `<span class="cv-pcard-bill">${esc(billCode)}</span>` +
          `<span class="cv-pcard-cmte">${esc(p.committee_name)}</span>` +
        `</div>` +
        `<div class="cv-pcard-r"><span class="cv-pcard-time">${esc(rel)}</span>${dismissBtn}</div>` +
      `</div>` +
      `<div class="cv-pcard-body">` +
        (p.excerpt ? `<blockquote class="cv-pcard-quote">&ldquo;${highlightBillInExcerpt(p.excerpt.replace(/^[“"]+|[”"]+$/g, ""), p.bill_id || p.bill_key)}&rdquo;</blockquote>` : "") +
      `</div>` +
      `<div class="cv-pcard-acts">` +
        `<a class="cv-pcard-jump cv-pcard-jump--bill" href="${esc(jump.href)}"${jumpAttrs}>${ui.icon("play")}<span>${esc(jump.label)}</span></a>` +
        (billHref ? `<a class="cv-pcard-sec" href="${esc(billHref)}">Open bill</a>` : "") +
        (opts.moreCount > 0 ? `<a class="cv-pcard-more" href="#/alerts">+${opts.moreCount} more</a>` : "") +
      `</div>` +
    `</article>`;
  };

  /* ---------- Floating Live Ping Banner Host ---------- */
  const pingHost = () => {
    const sh = document.querySelector(".sg-shell") || document.body;
    if (!sh) return null;
    let host = sh.querySelector(":scope > .cv-ping-host");
    if (!host) {
      host = SG.h('<div class="cv-ping-host" role="region" aria-label="Live committee alerts" aria-live="polite" data-cv-ping-host></div>');
      sh.appendChild(host);
    }
    return host;
  };

  const paintBanner = () => {
    const host = pingHost();
    if (!host) return;
    const active = CV.activePings();
    if (!active.length) {
      host.innerHTML = "";
      return;
    }
    const narrow = typeof window !== "undefined" && window.innerWidth < 600;
    const maxVisible = narrow ? 1 : 2;
    const shown = active.slice(0, maxVisible);
    const more = Math.max(0, active.length - shown.length);
    host.innerHTML = `<div class="cv-ping-stack">${shown.map((p, i) =>
      CV.pingCardHtml(p, { floating: true, moreCount: i === shown.length - 1 ? more : 0 })
    ).join("")}</div>`;
  };
  CV.paintBanner = paintBanner;

  /* ---------- Editorial Meeting Recap Card Helpers ---------- */
  const normalizeRecap = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    if (raw.status === "pending" || raw.status === "generating") {
      return { status: "pending", sentences: [], bills_discussed: [] };
    }
    const rawSents = Array.isArray(raw.sentences)
      ? raw.sentences
      : Array.isArray(raw.summary_sentences)
        ? raw.summary_sentences
        : Array.isArray(raw.takeaways)
          ? raw.takeaways
          : [];
    const sentences = rawSents
      .map((s) => {
        if (!s || typeof s !== "object") return null;
        const text = String(s.text || s.sentence || "").trim();
        if (!text) return null;
        const cits = (Array.isArray(s.citations) ? s.citations : [])
          .map((c) => {
            if (!c || typeof c !== "object") return null;
            const ms = Number(c.start_ms != null ? c.start_ms : (c.start_s != null ? c.start_s * 1000 : NaN));
            if (!Number.isFinite(ms) || ms < 0) return null;
            return {
              start_ms: Math.round(ms),
              segment_idx: c.segment_idx != null ? Number(c.segment_idx) : null,
              label: c.label ? String(c.label) : fmtTs(ms),
            };
          })
          .filter(Boolean);
        return {
          text,
          citations: cits,
          bills: Array.isArray(s.bills) ? s.bills.map(billLabelOf).filter(Boolean) : [],
        };
      })
      .filter(Boolean);

    if (!sentences.length) return null;

    const billMap = new Map();
    const rawBills = Array.isArray(raw.bills_discussed) ? raw.bills_discussed : (Array.isArray(raw.bills) ? raw.bills : []);
    for (const b of rawBills) {
      if (!b) continue;
      const lbl = typeof b === "string" ? billLabelOf(b) : billLabelOf(b.bill_id || b.bill_key || b.bill);
      if (!lbl || billMap.has(lbl)) continue;
      const key = typeof b === "object" && (b.bill_key || b.ref) ? billKeyOf(b.bill_key || b.ref) : lbl;
      const ms = typeof b === "object" && Number.isFinite(Number(b.start_ms)) ? Math.max(0, Math.round(Number(b.start_ms))) : 0;
      const tracked = (typeof b === "object" && b.tracked === true) || isBillTracked(key) || isBillTracked(lbl);
      billMap.set(lbl, { bill_id: lbl, bill_key: key, start_ms: ms, tracked });
    }
    for (const s of sentences) {
      const ms = s.citations[0] ? s.citations[0].start_ms : 0;
      const refs = s.bills.slice();
      const re = /\b(HB|SB|HR|SR|HCR|SCR|HJR|SJR)\s*-?\s*(\d{1,5})\b/gi;
      let m;
      while ((m = re.exec(s.text))) refs.push(`${m[1].toUpperCase()}${m[2]}`);
      let hasTracked = false;
      for (const lbl of refs) {
        if (!billMap.has(lbl)) {
          billMap.set(lbl, { bill_id: lbl, bill_key: lbl, start_ms: ms, tracked: isBillTracked(lbl) });
        }
        const entry = billMap.get(lbl);
        if ((entry && entry.tracked) || isBillTracked(lbl)) hasTracked = true;
      }
      s.tracked = hasTracked;
    }
    return {
      status: "ready",
      sentences,
      bills_discussed: [...billMap.values()],
      generated_at: raw.generated_at || null,
    };
  };
  CV.normalizeRecap = normalizeRecap;

  CV.formatRecapText = (hearing, recap) => {
    const norm = normalizeRecap(recap);
    if (!norm || !norm.sentences.length) return "";
    const h = resolveHearing(hearing);
    const hk = keyOf(hearing);
    const name = committeeNameOf(h);
    const dt = meetingDateOf(h);
    const appBase = String((window.SG_CONFIG && window.SG_CONFIG.appUrl) || "https://app.stategov.io/").replace(/\/+$/, "");
    const lines = [`Meeting Recap: ${name}${dt ? ` (${dt})` : ""}`];
    const tracked = norm.bills_discussed.filter((b) => b.tracked);
    if (tracked.length) {
      lines.push(`Tracked bills: ${tracked.map((b) => `${formatBillCode(b.bill_id)} (${fmtTs(b.start_ms)})`).join(", ")}`);
    }
    lines.push("");
    for (const s of norm.sentences) {
      const first = s.citations[0];
      const ts = s.citations.map((c) => `[${fmtTs(c.start_ms)}]`).join(" ");
      const url = first && hk ? ` ${appBase}/#/hearing/${encodeURIComponent(hk)}?t=${Math.floor(first.start_ms / 1000)}` : "";
      lines.push(`- ${s.text}${ts ? ` ${ts}` : ""}${url}`);
    }
    return lines.join("\n");
  };

  const RECAP_FOLD_THRESHOLD = 8;
  const RECAP_FOLD_VISIBLE = 6;
  CV.recapMoreLabel = (expanded, hiddenCount) =>
    expanded ? "Show fewer takeaways" : `Show ${hiddenCount} more takeaways`;

  CV.recapCardHtml = (hearing, recap, opts = {}) => {
    const norm = normalizeRecap(recap);
    if (!norm) return "";
    if (norm.status === "pending") return CV.recapPendingHtml(hearing);
    const collapsed = !!opts.collapsed;
    // Never fold a bullet that mentions a user's tracked bill; fill remaining visible slots in order.
    const visibleIdx = new Set();
    if (norm.sentences.length > RECAP_FOLD_THRESHOLD) {
      norm.sentences.forEach((s, idx) => {
        if (s.tracked) visibleIdx.add(idx);
      });
      for (let idx = 0; idx < norm.sentences.length && visibleIdx.size < RECAP_FOLD_VISIBLE; idx++) {
        visibleIdx.add(idx);
      }
    }
    const candidateHidden = norm.sentences.length > RECAP_FOLD_THRESHOLD
      ? norm.sentences.length - visibleIdx.size
      : 0;
    const hasFold = candidateHidden >= 2;
    const expanded = hasFold && !!opts.expanded;
    const hiddenCount = hasFold ? candidateHidden : 0;
    const tracked = norm.bills_discussed.filter((b) => b.tracked);
    const trackedStrip = tracked.length
      ? `<div class="cv-recap-bills" data-cv-recap-bills>` +
          `<span class="cv-recap-bills-k" data-ui>Tracked bills discussed</span>` +
          `<div class="cv-recap-bills-row">${tracked.map((b) =>
            `<button type="button" class="cv-bill-chip" data-recap-seek="${b.start_ms}" data-recap-bill="${esc(b.bill_id)}" aria-label="${esc(`${formatBillCode(b.bill_id)} ${fmtTs(b.start_ms)}, jump to timestamp`)}" data-ui>` +
              `<i class="tk tk--sm" aria-hidden="true"></i>` +
              `<span>${esc(formatBillCode(b.bill_id))}</span>` +
              `<span aria-hidden="true">·</span>` +
              `<span class="cv-bill-chip-t">${esc(fmtTs(b.start_ms))}</span>` +
            `</button>`).join("")}</div>` +
        `</div>`
      : "";

    const bullets = norm.sentences.map((s, idx) => {
      const chips = s.citations.length
        ? `<span class="cv-recap-chips">${s.citations.map((c, ci) =>
            `<button type="button" class="cv-ts-chip" data-recap-seek="${c.start_ms}"${c.segment_idx != null ? ` data-recap-seg="${c.segment_idx}"` : ""} data-recap-chip="${idx}:${ci}" aria-label="${esc(`Jump to ${fmtTs(c.start_ms)} in recording`)}" data-ui>` +
              `${ui.icon("play")}<span>${esc(fmtTs(c.start_ms))}</span></button>`).join("")}</span>`
        : "";
      const extra = hasFold && !visibleIdx.has(idx) ? ` data-recap-extra${expanded ? "" : " hidden"}` : "";
      return `<li class="cv-recap-item"${extra}><span data-ui>${esc(s.text)}</span>${chips}</li>`;
    }).join("");

    const foldBtn = hasFold
      ? `<button type="button" class="cv-recap-more" data-cv-recap-more data-hidden-count="${hiddenCount}" aria-expanded="${expanded}" aria-controls="cv-recap-list" data-ui>` +
          `<span data-cv-recap-more-label>${CV.recapMoreLabel(expanded, hiddenCount)}</span>` +
          `${ui.icon("chev")}` +
        `</button>`
      : "";

    return `<section class="cv-recap" id="recap" aria-labelledby="cv-recap-h" data-cv-recap-card data-collapsed="${collapsed}"${hasFold ? ` data-expanded="${expanded}"` : ""}>` +
      `<header class="cv-recap-head">` +
        `<div class="cv-recap-hl">` +
          `<h2 class="cv-recap-title" id="cv-recap-h" data-ui>Meeting Recap</h2>` +
          `<span class="cv-recap-cite" data-ui>· Cited to transcript</span>` +
        `</div>` +
        `<div class="cv-recap-acts">` +
          `<button type="button" class="cv-recap-copy" data-cv-recap-copy data-ui>${ui.icon("copy")}<span>Copy brief</span></button>` +
          `<button type="button" class="cv-recap-toggle" data-cv-recap-toggle aria-expanded="${!collapsed}" aria-controls="cv-recap-body" aria-label="${collapsed ? "Expand meeting recap" : "Collapse meeting recap"}" data-ui>${ui.icon("chev")}</button>` +
        `</div>` +
      `</header>` +
      `<div class="cv-recap-body" id="cv-recap-body"${collapsed ? " hidden" : ""}>` +
        trackedStrip +
        `<ul class="cv-recap-list" id="cv-recap-list">${bullets}</ul>` +
        foldBtn +
      `</div>` +
    `</section>`;
  };

  CV.recapPendingHtml = () =>
    `<div class="cv-recap-pending" role="status" data-cv-recap-pending data-ui>` +
      `<span class="cv-pending-dot" aria-hidden="true"></span>` +
      `<span>Recap generating · we'll send it when ready</span>` +
    `</div>`;

  /* ---------- Global Delegated Event Handlers ---------- */
  const hearingFromEl = (el) => ({
    hearing_key: el.getAttribute("data-cv-key") || "",
    committee_name: el.getAttribute("data-cv-cmte") || "",
    meeting_date: el.getAttribute("data-cv-date") || "",
  });

  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest
      ? e.target.closest("[data-cv-toggle],[data-cv-alerts-btn],[data-cv-sheet],[data-cv-ping-dismiss],[data-cv-ping-watch]")
      : null;
    if (!t) return;
    if (t.hasAttribute("data-cv-toggle")) {
      e.preventDefault();
      e.stopPropagation();
      CV.toggle(hearingFromEl(t), t);
      return;
    }
    if (t.hasAttribute("data-cv-alerts-btn") || t.hasAttribute("data-cv-sheet")) {
      e.preventDefault();
      e.stopPropagation();
      CV.openAlertsSheet(t);
      return;
    }
    if (t.hasAttribute("data-cv-ping-dismiss")) {
      e.preventDefault();
      CV.dismissPing(t.getAttribute("data-cv-ping-dismiss"));
      return;
    }
    if (t.hasAttribute("data-cv-ping-watch")) {
      const pid = t.getAttribute("data-cv-ping-watch");
      if (pid) CV.dismissPing(pid);
    }
  });

  /* ---------- Lifecycle: boot, demo-ping check, 30s polling, onair hook ---------- */
  const hasDemoPingFlag = () => {
    try {
      const qs = new URLSearchParams(location.search);
      if (qs.get("demo-ping") === "1") return true;
      const hashParts = String(location.hash || "").split("?");
      if (hashParts[1] && new URLSearchParams(hashParts[1]).get("demo-ping") === "1") return true;
    } catch (e) { /* ignore */ }
    return false;
  };

  const boot = () => {
    paintBanner();
    if (hasDemoPingFlag()) CV.previewPing();
    if (signedIn()) {
      CV.refresh().then(() => CV.pollPings());
    } else {
      inspectLiveRooms();
    }
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        if (!document.hidden) CV.pollPings();
      }, PING_POLL_MS);
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (signedIn() && !hydrated) CV.refresh();
    CV.pollPings();
  });

  SG.on("onair", () => inspectLiveRooms());
  SG.on("route", () => {
    paintBanner();
    if (hasDemoPingFlag() && !CV.activePings().length) CV.previewPing();
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else setTimeout(boot, 0);
})();
