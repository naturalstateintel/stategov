/* SG.onair: which meetings are on air right now, in Present only.
   Polls the platform's live feed (GET /api/live/hearings, public) about every 20 seconds while the page is visible and
   hands it to SG.db.setOnAir, so a meeting in session reads live on every surface before its recording lands. A change in
   what is on air, or in the agenda item the room is on, repaints through the clock tick.
   The live transcript is a second feed: the hosted capture service (stategov_live in its public read-only mode, Railway
   live-transcript), or another one named in this browser (localStorage sg1:live_feed), is polled for the meeting a page
   asks about. Its words are machine text, provisional until final, and are registered as their own source. */
(function () {
  "use strict";
  const SG = window.SG;
  const CFG = window.SG_CONFIG || {};
  const O = (SG.onair = {});
  const PATH = "/live/hearings";
  const EVERY = 20e3, TX_EVERY = 4e3;
  const FEED = "sg1:live_feed";
  /* on the live site the endpoint is fixed; a test server named in localStorage counts only off the hosted wall host */
  const LIVE = (() => { try { return !!(CFG.authWallHost && location.hostname.replace(/\.$/, "").toLowerCase() === String(CFG.authWallHost).toLowerCase()); } catch (e) { return false; } })();
  const HOSTED = typeof CFG.liveFeedApi === "string" ? CFG.liveFeedApi.replace(/\/+$/, "") : "";
  const P = () => (window.__PROV__ = window.__PROV__ || {});

  let timer = null, busy = false, last = "", ok = null, settle = null;
  const first = new Promise((res) => { settle = res; });
  const key = (ids) => ids.map((id) => { const a = SG.db.onAir(id) || {}; return `${id}@${a.current ? a.current.idx : ""}`; }).join(",");
  const repaint = () => { const t = Date.now(); SG.emit("onair", {}); SG.emit("tick", { prev: t, now: t }); };

  O.poll = async () => {
    if (busy) return;
    if (!SG.platform || !SG.platform.base || !SG.platform.base() || !SG.db || !SG.db.setOnAir) {
      ok = false;
      settle();
      return;
    }
    busy = true;
    try {
      const r = await SG.platform.get(PATH, { anonymous: true });
      ok = r.ok;
      if (!r.ok || !r.body) return;
      const ids = SG.db.setOnAir(r.body, { url: SG.platform.base() + PATH, pulled_at: SG.time.iso(Date.now()) });
      const k = key(ids);
      if (k !== last) { last = k; repaint(); }
    } finally { busy = false; settle(); }
  };
  /* resolves once the first read of the feed has answered or failed */
  O.ready = () => first;
  /* true when the last poll answered, false when it failed, null before the first */
  O.ok = () => ok;

  const start = () => {
    if (timer) return;
    O.poll();
    timer = setInterval(() => { if (!document.hidden) O.poll(); }, EVERY);
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) O.poll(); });

  /* ---------- the live transcript (a capture service named in this browser) ---------- */
  O.feed = () => {
    if (!LIVE) try { const v = localStorage.getItem(FEED); if (v && /^https?:\/\/[^\s]+$/.test(v)) return v.replace(/\/+$/, ""); } catch (e) { /* no storage */ }
    return HOSTED;
  };
  const TX = {};
  /* {lines: [{id, text, final, at, src}], at, status, src} for a SLIQ content id, or null when no feed is named */
  O.transcript = (sliq) => (sliq && TX[sliq]) || null;
  const txPoll = async (sliq) => {
    const base = O.feed();
    if (!base || !sliq) return false;
    let j = null;
    try {
      const r = await fetch(`${base}/api/state?hearing_id=${encodeURIComponent(sliq)}`, { credentials: "omit", cache: "no-store" });
      if (r.ok) j = await r.json();
    } catch (e) { j = null; }
    if (!j || !Array.isArray(j.segments)) return false;
    const sid = `livetx:${sliq}`;
    const p = P();
    const hx = (j.hearings || []).find((x) => String(x.id) === String(sliq)) || {};
    p[sid] = { kind: "record", title: `${hx.title || "Meeting"}: automatic live transcript, uncorrected`, tool: "stategov_live capture", url: hx.source_url || undefined, pulled_at: SG.time.iso(Date.now()) };
    /* one line a turn: the latest revision wins, a final replaces its partials */
    const turns = new Map();
    for (const s of j.segments) {
      if (!s || String(s.hearing_id) !== String(sliq) || !s.text) continue;
      const k = `${s.connection_id || ""}:${s.turn_id}`, prev = turns.get(k);
      if (!prev || (s.is_final && !prev.is_final) || (s.is_final === prev.is_final && (s.revision || 0) >= (prev.revision || 0))) turns.set(k, s);
    }
    const lines = [...turns.values()].sort((a, b) => Date.parse(a.received_at) - Date.parse(b.received_at))
      .map((s) => ({ id: s.id, text: String(s.text).trim(), final: !!s.is_final, at: s.received_at, src: [sid] }));
    const prev = TX[sliq];
    TX[sliq] = { lines, at: j.server_time || null, status: hx.audio_status || hx.status || null, src: [sid] };
    const tail = (l) => (l.length ? `${l[l.length - 1].final}:${l[l.length - 1].text}` : "");
    return !prev || prev.lines.length !== lines.length || tail(prev.lines) !== tail(lines);
  };
  /* follow one meeting's transcript while a page shows it; onChange runs when a line lands or grows. Returns the stop */
  O.follow = (sliq, onChange) => {
    if (!sliq || !O.feed()) return () => {};
    let stopped = false, t = null;
    const run = async () => {
      if (stopped) return;
      if (!document.hidden && (await txPoll(sliq)) && !stopped) onChange(O.transcript(sliq));
      if (!stopped) t = setTimeout(run, TX_EVERY);
    };
    run();
    return () => { stopped = true; clearTimeout(t); };
  };

  /* the clock starts with the router; the feed starts with it */
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else setTimeout(start, 0);
})();
