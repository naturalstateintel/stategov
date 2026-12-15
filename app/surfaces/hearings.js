/* Watch's Hearings tab (#/watch?tab=live, #/hearings): the hearings record, live and archived, on the B redesign
   (design/redesign-2026-11-16/hearings/hearings.html). Head: one row of tools (search over hearing names and spoken
   words, the chamber filter, the committee and session pickers). Today leads only when a meeting is on air or has
   finished today. The archive follows: every recorded hearing, the day's record merged with the media service's
   archive (GET {mediaApi}/hearings, deduplicated by hearing id, the day's record winning), one row each, grouped by day,
   newest first, a page at a time behind Load older hearings. While searching (2+ chars): hearings whose names match,
   then verbatim transcript matches from the day's record and the archive (GET {mediaApi}/transcripts/search), each
   intersected with the filters and never attributed to a speaker or marked data-quote. Re-paints on the clock and as
   archive pages arrive without disturbing the search input, focus, query or filters. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const pe = (x) => (typeof ui.prose === "function" ? ui.prose(x) : esc(x));
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a cross-feature link the reader's plan walls off reads as plain text */
  const linkOr = (href, attrs, inner) => (allow(href) ? `<a href="${esc(href)}"${attrs}>${inner}</a>` : `<span${attrs}>${inner}</span>`);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("hearings:", e && e.message); return fallback; }
  };
  const CLOCK = "derived:clock-calibration";
  const CH = { H: "House", S: "Senate", J: "Joint" };
  const CHAMBERS = ["All", "House", "Senate", "Joint"];
  const SEARCH_LIMIT = 60;
  const MIN_QUERY = 2;

  const normChamber = (raw) => {
    if (!raw) return "All";
    const v = String(raw).trim();
    const upper = v.toUpperCase();
    if (CH[upper]) return CH[upper];
    return CHAMBERS.find((c) => c.toLowerCase() === v.toLowerCase()) || "All";
  };

  /* highlight matched character ranges inside a transcript excerpt without quoting or attributing */
  const markRanges = (s, rs) => {
    let out = "", i = 0;
    for (const [a, b] of rs) {
      if (b <= i) continue;
      const x = Math.max(a, i);
      out += pe(s.slice(i, x)) + `<mark class="hrs-hit-mk">${pe(s.slice(x, b))}</mark>`;
      i = b;
    }
    return out + pe(s.slice(i));
  };

  const snippetHtml = (text, ranges, focus) => {
    const s = String(text || ""), len = 220, lead = 56;
    const rs = Array.isArray(ranges) ? ranges : [];
    const at = focus != null ? rs.find((r) => r[1] > focus) : null;
    const r0 = at || (rs.length ? rs[0] : [0, 0]);
    let start = Math.max(0, r0[0] - lead);
    if (start > 0) {
      const sp = s.indexOf(" ", start);
      if (sp >= 0 && sp < r0[0]) start = sp + 1;
    }
    let onSentence = false;
    if (start > 0) {
      const from = Math.max(0, r0[0] - lead - 64);
      let best = -1;
      const re = /[.?!]["\u201D]?\s+(?=[A-Z])/g;
      re.lastIndex = from;
      for (let m; (m = re.exec(s)) && m.index + m[0].length <= r0[0];) best = m.index + m[0].length;
      if (best >= 0) { start = best; onSentence = true; }
      else if (r0[0] - lead - 64 <= 0) start = 0;
    }
    let end = Math.min(s.length, Math.max(start + len, r0[1] + 28));
    if (end < s.length) {
      const sp = s.lastIndexOf(" ", end);
      if (sp > r0[1]) end = sp;
    }
    const inside = rs
      .filter(([a, b]) => b > start && a < end)
      .map(([a, b]) => [Math.max(a, start) - start, Math.min(b, end) - start]);
    return { start, html: (start > 0 && !onSentence ? "\u2026" : "") + markRanges(s.slice(start, end), inside) + (end < s.length ? "\u2026" : "") };
  };

  /* ---------- the archive: every recorded hearing the media service holds ----------
     GET {mediaApi}/hearings pages newest first ({ total, hearings: [{ hearing_id, title, date, duration_ms,
     content_duration_ms, has_transcript, transcript_provisional }] }). The list carries no chamber or committee, so both
     come from the printed title. One store per page load: the first page on the first mount, the rest right behind it,
     so the filters and the counts span the whole archive. Out of reach: the day's record alone, silently. */
  const ARC_PAGE = 200;
  const ARC_MAX_PAGES = 15;
  const mediaBase = () => (window.SG_CONFIG && typeof window.SG_CONFIG.mediaApi === "string" ? window.SG_CONFIG.mediaApi : "").replace(/\/+$/, "");
  const pulledAt = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const prov = (id, rec) => { const P = (window.__PROV__ = window.__PROV__ || {}); if (!P[id]) P[id] = rec; return id; };
  const tidy = (t) => {
    const A = SG.lane && SG.lane.ask;
    return A && typeof A.tidy === "function" ? A.tidy(t) : String(t || "").replace(/\s+/g, " ").trim();
  };
  const words = (t) => String(t || "").toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9]+/g, " ").replace(/\b(?:AND )+/g, "AND ").trim();
  /* the chamber a printed title names: both chambers, or a joint body, is Joint */
  const chamberOf = (t) => {
    const u = ` ${words(t)} `;
    const house = / HOUSE /.test(u), senate = / SENATE /.test(u);
    if ((house && senate) || / (?:JOINT|JOINTLY|ALC|JBC|JPR) /.test(u) || / LEGISLATIVE COUNCIL /.test(u)) return "J";
    if (house) return "H";
    if (senate) return "S";
    return null;
  };
  /* one committee however the clerk spelled it ("ALC-PEER", "ALC - PEER"; "&" or "and"; with or without commas) */
  const cmteKey = (t) => words(t).toLowerCase().replace(/ /g, "-");
  const ARC = { base: "", items: new Map(), total: null, next: 0, loading: null, done: false, ver: 0, subs: new Set() };
  const arcNotify = () => { ARC.ver += 1; ARC.subs.forEach((fn) => { try { fn(); } catch (e) { console.warn("hearings:", e && e.message); } }); };
  const arcHearing = (x, base) => {
    const hid = String((x && x.hearing_id) || "");
    const date = String((x && x.date) || "").slice(0, 10);
    if (!hid || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (x.has_transcript === false && !(Number(x.segment_count) > 0)) return null;
    const printed = String(x.title || "").replace(/\s+/g, " ").trim();
    const name = tidy(printed) || "Hearing";
    const pid = prov(`media-list:${hid}`, { kind: "record", title: `${name}, ${date}: recording and transcript on file`,
      tool: "media-api GET /api/modules/media/hearings", url: `${base}/hearings`, pulled_at: pulledAt() });
    return {
      id: `hearing:${hid}`, hearing_id: hid, title: name, short: name, title_printed: printed, date, status: "done",
      chamber: chamberOf(printed), route: `#/hearing/${encodeURIComponent(hid)}`, src: [pid],
      archive: { duration_ms: Number(x.content_duration_ms || x.duration_ms) || 0, provisional: !!x.transcript_provisional },
    };
  };
  const arcLoad = () => {
    const base = mediaBase();
    if (!base) { ARC.done = true; return; }
    if (ARC.base !== base) Object.assign(ARC, { base, items: new Map(), total: null, next: 0, loading: null, done: false });
    if (ARC.loading || ARC.done) return;
    ARC.loading = (async () => {
      try {
        for (let n = 0; n < ARC_MAX_PAGES && !ARC.done; n++) {
          const r = await fetch(`${base}/hearings?limit=${ARC_PAGE}&offset=${ARC.next}`, { credentials: "omit" });
          if (!r.ok) break;
          const d = await r.json();
          const list = Array.isArray(d && d.hearings) ? d.hearings : [];
          if (Number.isFinite(Number(d && d.total))) ARC.total = Number(d.total);
          list.forEach((x) => { const h = arcHearing(x, base); if (h) ARC.items.set(h.hearing_id, h); });
          ARC.next += list.length;
          if (!list.length || ARC.total == null || ARC.next >= ARC.total) ARC.done = true;
          arcNotify();
        }
      } catch (e) { /* out of reach: the day's record stands alone */ }
      ARC.done = true;
      ARC.loading = null;
      arcNotify();
    })();
  };

  /* GET {mediaApi}/transcripts/search?q=: case-insensitive substring over every segment on file, newest hearing first */
  const REM = new Map();
  const rangesOf = (text, q) => {
    const s = String(text || "").toLowerCase(), n = String(q || "").toLowerCase();
    const out = [];
    if (!n) return out;
    for (let i = s.indexOf(n); i >= 0; i = s.indexOf(n, i + n.length)) out.push([i, i + n.length]);
    return out;
  };

  const PAGE_ROWS = 40;
  const TITLE_ROWS = 4;

  const mountHearings = (route, root, opts = {}) => {
      const L = SG.lane && SG.lane.hearing;
      const baseHash = opts.baseHash || "#/hearings";
      const pageTitle = opts.title || "Watch";
      const tabsHtml = typeof opts.tabsHtml === "function" ? opts.tabsHtml : () => "";
      if (!opts.embedded && SG.shell && SG.shell.back) SG.shell.back(can("watch") ? "#/watch" : "#/today");
      if (!L) {
        root.innerHTML = ui.empty({ icon: "hearings", title: pageTitle, body: "The hearings record did not load." });
        return { title: pageTitle, tab: opts.tab || "watch" };
      }
      const rq = (route && route.query) || {};
      let last = "";
      let lastState = null;
      let lastSearchSig = "";
      let chamber = normChamber(rq.ch);
      let query = typeof rq.q === "string" ? rq.q : "";
      let limit = PAGE_ROWS;
      let titlesOpen = false;
      /* W106A: the Session picker Bills and Amendments share; a meeting belongs to the session sitting on its day, else the
         interim after it (SG.sessions.of). "all" or a code, kept in the address as ?session= */
      let session = rq.session ? SG.sessions.code(rq.session) || "all" : "all";
      /* the committee, kept in the address as ?cmte=<key> */
      let cmte = typeof rq.cmte === "string" && rq.cmte ? cmteKey(rq.cmte.replace(/-/g, " ")) || "all" : "all";
      const sessOf = (h) => SG.sessions.of(h && h.date);
      const cmteOf = (h) => cmteKey((h && (h.title_printed || h.title)) || "");
      const chOf = (h) => CH[(h || {}).chamber] || "Other";
      const passCh = (h) => chamber === "All" || chOf(h) === chamber;
      const passCmte = (h) => cmte === "all" || cmteOf(h) === cmte;
      const passSess = (h) => session === "all" || sessOf(h) === session;
      const filtered = () => chamber !== "All" || cmte !== "all" || session !== "all";
      const srcA = (...xs) => { const ids = ui.ids(...xs); return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui"; };
      const stillsOf = (h) => (db(() => SG.db.stills(h.hearing_id), []) || [])
        .filter((s) => s.file && !s.pre_roll && s.in_session !== false && !/slate|title|seal|exterior/i.test(String(s.kind || "")))
        .sort((a, b) => a.t_ms - b.t_ms);
      const dayLabel = (ymd, n) => {
        const ms = Date.parse(SG.time.at(ymd, "12:00:00"));
        const d = SG.time.date(ms);
        return String(ymd).slice(0, 4) === SG.time.ymd(n).slice(0, 4) ? d : `${d}, ${String(ymd).slice(0, 4)}`;
      };
      const fmtN = (x) => Number(x || 0).toLocaleString("en-US");

      const syncUrl = () => {
        const isBase = baseHash === "#/hearings"
          ? /^#\/hearings(?:$|\?)/.test(location.hash)
          : /^#\/watch(?:$|\?)/.test(location.hash);
        if (!isBase) return;
        const p = new URLSearchParams();
        if (baseHash !== "#/hearings" && opts.tabParam) p.set("tab", opts.tabParam);
        const q = query.trim();
        if (q) p.set("q", q);
        if (chamber && chamber !== "All") p.set("ch", chamber);
        if (session !== "all") p.set("session", session);
        if (cmte !== "all") p.set("cmte", cmte);
        const qs = p.toString();
        const next = qs ? `${baseHash}?${qs}` : baseHash;
        if (location.hash === next) return;
        try {
          history.replaceState({ ...history.state, hearingsView: true }, "", next);
          SG._current = next;
        } catch (e) { /* address stays */ }
      };

      const state = () => {
        const n = SG.clock.now();
        const today = SG.time.ymd(n);
        const lv = db(() => SG.db.live(), null) || {};
        const live = lv.hearings || [];
        const pendingRooms = lv.pending || [];
        const rooms = live.concat(pendingRooms);
        const liveIds = new Set(rooms.map((h) => h.hearing_id));
        const all = (db(() => SG.db.hearings({ to: new Date(n).toISOString() }), []) || []);
        const known = new Set(all.map((h) => h.hearing_id));
        const arc = [...ARC.items.values()].filter((h) => !known.has(h.hearing_id) && !liveIds.has(h.hearing_id) && h.date <= today);
        /* the day's record first (its rows carry the stills and the times), then the archive; oldest first, stable */
        const done = all.filter((h) => h.status === "done" || (h.status === "live" && !liveIds.has(h.hearing_id))).concat(arc)
          .map((h, i) => [h, i]).sort((a, b) => (a[0].date < b[0].date ? -1 : a[0].date > b[0].date ? 1 : a[1] - b[1])).map((x) => x[0]);
        /* every committee on record, A to Z, each under its newest spelling */
        const cmtes = new Map();
        for (let i = done.length - 1; i >= 0; i--) { const k = cmteOf(done[i]); if (k && !cmtes.has(k)) cmtes.set(k, tidy(done[i].title_printed || done[i].title)); }
        const settled = ARC.done || !mediaBase();
        if (cmte !== "all" && settled && !cmtes.has(cmte)) cmte = "all";
        /* the sessions on record; a session named in a link with none falls back to All */
        const every = {};
        done.forEach((h) => { const c = sessOf(h); if (c) every[c] = (every[c] || 0) + 1; });
        if (session !== "all" && settled && !every[session]) session = "all";
        const base = done.filter((h) => passCh(h) && passCmte(h));
        const counts = {};
        base.forEach((h) => { const c = sessOf(h); if (c) counts[c] = (counts[c] || 0) + 1; });
        const shown = base.filter(passSess);
        /* a session that is not sitting today has no Today: its record is what the archive lists */
        const nowIn = session === "all" || sessOf({ date: today }) === session;
        const stills = shown.reduce((k, h) => k + (h.archive ? 0 : (db(() => SG.db.stills(h.hearing_id), []) || []).length), 0);
        const moments = live.map((h) => (db(() => SG.db.moments({ hearing: h.hearing_id }), []) || []).length).join(",");
        /* the archive's total before every page is in: what is here plus what the service still holds */
        const pending = !settled && ARC.total != null ? Math.max(0, ARC.total - ARC.next) : 0;
        const key = [today, JSON.stringify(rooms.map((h) => SG.onair?.signature?.(h.on_air) || h.hearing_id)), SG.onair?.ok(), lv.headline || "", all.map((h) => h.status).join(""), stills, moments, ARC.ver].join("~");
        return { n, today, live: nowIn ? live : [], rooms: nowIn ? rooms : [], liveIds, all, done, base, shown, counts, cmtes, nowIn, settled,
          total: shown.length + (filtered() ? 0 : pending), key: `${key}~${session}~${chamber}~${cmte}` };
      };

      /* one recorded meeting: thumb, time and length, name over chamber and room, chevron; the whole row opens the hearing */
      const row = (h, o = {}) => (h.archive ? arcRow(h, o) : dayRow(h, o));
      /* o.day: the row stands outside a day group (search), so it names its day */
      const dayLine = (h, o) => (o.day && h.date ? `<span class="hrs-p"${srcA(h.src)}>${esc(dayLabel(h.date, SG.clock.now()))}</span>` : "");
      const dayRow = (h, o = {}) => {
        const full = L.full(h.hearing_id) || {};
        const st = stillsOf(h);
        const thumb = st[Math.floor(st.length / 2)] || st[0];
        const crop = L.crop(h, thumb);
        const p = L.posted(h);
        const len = full.duration_ms > 60000 ? L.lenLabel(full.duration_ms) : "";
        let status = "";
        if (!full.video_url && (full.transcript_provisional || !len)) status = "Video pending";
        else if (full.transcript_provisional) status = "Provisional transcript";
        let tile = "";
        if (thumb) tile = `<span class="hrs-thumb">${ui.still(thumb, { crop, pos: "50% 0%", as: "span", alt: "", lazy: true })}</span>`;
        else if (full.transcript_provisional || !full.video_url) tile = `<span class="hrs-thumb hrs-thumb--provisional" aria-hidden="true">${ui.icon("doc")}</span>`;
        const parent = h.location || L.place(h.location_record) || "";
        const name = SG.say("room", h.hearing_id || h.id) || esc(h.short || h.title);
        return `<div class="hrs-row" data-ch="${esc(chOf(h))}" data-hid="${esc(h.hearing_id)}"${tile ? "" : " data-bare"}>` +
          `<a class="hrs-row-b" href="${esc(h.route)}">` +
          tile +
          `<span class="hrs-w">${when(h, p, full)}${len ? `<span${srcA(h.src, full.t0 && full.t0.src)}>${esc(len)}</span>` : ""}</span>` +
          `<span class="hrs-n"><b${srcA(h.src)}>${name}</b>${dayLine(h, o)}${parent ? `<span class="hrs-p"${srcA(h.src)}>${esc(parent)}</span>` : ""}` +
          (status ? `<span class="hrs-p"${srcA(full.t0 && full.t0.src, h.src)}>${status}</span>` : "") + `</span>` +
          `<span class="hrs-tag"${srcA(h.src)}>${esc(CH[h.chamber] || h.chamber_name || "")}</span>${ui.icon("chev", "hrs-chev")}</a></div>`;
      };
      /* an archive meeting: no stills or posted time on file, so the length leads */
      const arcRow = (h, o = {}) => {
        const a = h.archive || {};
        const len = a.duration_ms > 60000 ? L.lenLabel(a.duration_ms) : "";
        return `<div class="hrs-row" data-ch="${esc(chOf(h))}" data-hid="${esc(h.hearing_id)}" data-arc data-bare>` +
          `<a class="hrs-row-b" href="${esc(h.route)}">` +
          `<span class="hrs-w"><b${srcA(h.src)}>${esc(len || "Recorded")}</b></span>` +
          `<span class="hrs-n"><b${srcA(h.src)}>${esc(h.short || h.title)}</b>${dayLine(h, o)}` +
          (a.provisional ? `<span class="hrs-p"${srcA(h.src)}>Provisional transcript</span>` : "") + `</span>` +
          `<span class="hrs-tag"${srcA(h.src)}>${esc(CH[h.chamber] || "")}</span>${ui.icon("chev", "hrs-chev")}</a></div>`;
      };
      /* the time as posted; a posted time in words ("15 min after the House adjourns") gives way to the video's start */
      const when = (h, p, full) => {
        const clockLike = /^\d{1,2}:\d{2}\s?[AP]M$/i.test(String(p.label || ""));
        const lbl = p.label && !/^time not posted$/i.test(String(p.label)) ? p.label : "TBA";
        if (clockLike || !(full.t0 && full.t0.at)) return `<b${srcA(p.src)}>${esc(lbl)}</b>`;
        return `<b${srcA(full.t0.src, h.src)}>${esc(L.clock(full.t0.at))}</b>`;
      };

      const hitWhen = (h, seg, at, cutStart, n) => {
        const parts = [];
        if (h && h.date) {
          const dms = Date.parse(SG.time.at(h.date, "12:00:00"));
          if (Number.isFinite(dms)) parts.push(dayLabel(h.date, n));
        }
        const ms = at ? SG.time.ms(at) : NaN;
        if (Number.isFinite(ms)) {
          const dur = (Number(seg && seg.end_ms) || 0) - (Number(seg && seg.start_ms) || 0);
          const a = SG.time.clock(ms);
          if (cutStart > 0 && dur > 0) {
            const b = SG.time.clock(ms + dur);
            parts.push(a !== b ? `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} to ${b}` : a);
          } else {
            parts.push(a);
          }
        } else if (seg && seg.at && typeof L.secClock === "function") {
          parts.push(L.secClock(seg.at));
        }
        return parts.join(" · ");
      };

      /* the archive search for the words as typed: one request per query, the stale one aborted */
      let remTimer = 0;
      let remCtl = null;
      const remLimit = () => (filtered() ? 200 : SEARCH_LIMIT);
      const remKey = (q) => `${q.toLowerCase()}|${remLimit()}`;
      const remFetch = (q) => {
        clearTimeout(remTimer);
        const base = mediaBase();
        if (!base || q.length < MIN_QUERY || REM.has(remKey(q))) return;
        remTimer = setTimeout(() => {
          if (remCtl) remCtl.abort();
          const ctl = (remCtl = typeof AbortController === "function" ? new AbortController() : null);
          const k = remKey(q);
          REM.set(k, { pending: true });
          fetch(`${base}/transcripts/search?q=${encodeURIComponent(q)}&limit=${remLimit()}`, { credentials: "omit", signal: ctl ? ctl.signal : undefined })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              REM.set(k, { hits: Array.isArray(d && d.hits) ? d.hits : [], total: Number(d && d.total) || 0, base });
              if (query.trim() === q) paintBody(state());
            })
            .catch((e) => {
              if (e && e.name === "AbortError") { REM.delete(k); return; }
              REM.set(k, { hits: [], total: 0, base });
              if (query.trim() === q) paintBody(state());
            });
        }, 250);
      };

      const runSearch = (q, s) => {
        const ask = SG.lane && SG.lane.ask;
        const pass = (h) => passCh(h) && passCmte(h) && passSess(h);
        const r = ask && typeof ask.said === "function" ? db(() => ask.said(q, { limit: 0 }), null) || { hits: [] } : { hits: [] };
        const local = (r.hits || []).filter((x) => pass(x.hearing || {}));
        const keyOf = (hid, seg) => `${hid}:${seg.idx != null ? seg.idx : (/:(\d+)$/.exec(String(seg.id || "")) || [])[1]}`;
        const seen = new Set(local.map((x) => keyOf((x.hearing || {}).hearing_id, x.seg || {})));
        const rem = REM.get(remKey(q));
        const byId = new Map((s ? s.done : []).map((h) => [h.hearing_id, h]));
        const remote = [];
        if (rem && rem.hits) {
          for (const y of rem.hits) {
            const hid = String(y.hearing_id || "");
            const idx = Number(y.segment_idx);
            const day = String(y.hearing_date || "").slice(0, 10);
            if (!hid || !Number.isFinite(idx) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || (s && day > s.today)) continue;
            const k = `${hid}:${idx}`;
            if (seen.has(k)) continue;
            seen.add(k);
            const h = byId.get(hid) || ARC.items.get(hid) || arcHearing({ hearing_id: hid, title: y.hearing_title, date: day }, rem.base);
            if (!h || !pass(h)) continue;
            const name = h.short || h.title || "Hearing";
            const sid = prov(`media-seg:${hid}:${idx}`, { kind: "record", title: `${name}, ${day}: automatic transcript, passage ${idx}`,
              tool: "media-api GET /api/modules/media/hearings/{id}/transcript", url: `${rem.base}/hearings/${hid}/transcript`, pulled_at: pulledAt() });
            const startMs = Number(y.start_ms) || 0;
            remote.push({
              hearing: h, remote: true, ranges: rangesOf(y.text, q), focus: null, src: [sid],
              seg: { id: `seg:${hid}:${idx}`, idx, start_ms: startMs, end_ms: Number(y.end_ms) || startMs, text: String(y.text || "") },
              route: `#/hearing/${encodeURIComponent(hid)}?t=${Math.floor(startMs / 1000)}&seg=${idx}`,
            });
          }
        }
        const allHits = local.concat(remote);
        const hs = new Set(allHits.map((x) => (x.hearing || {}).hearing_id).filter(Boolean));
        const hits = allHits.slice(0, SEARCH_LIMIT);
        /* the service counts every match on file and returns the newest; when it held some back, say how many */
        const capped = !!(rem && rem.hits && rem.total > rem.hits.length);
        const ql = q.toLowerCase().split(/\s+/).filter(Boolean);
        const titles = s ? s.shown.filter((h) => { const t = `${h.short || ""} ${h.title || ""} ${h.title_printed || ""}`.toLowerCase(); return ql.every((w) => t.includes(w)); }).reverse() : [];
        return { total: allHits.length, hearings: hs.size, hits, allHits, capped, remTotal: rem && rem.total, pending: !!(rem && rem.pending), titles };
      };

      const searchSig = (q, res) =>
        `${q}|${chamber}|${session}|${cmte}|${res.total}|${res.hearings}|${res.pending}|${res.titles.length}|${res.allHits.map((x) => (x.seg && x.seg.id) || "").join(",")}`;

      /* verbatim transcript hit: never attributed to a speaker and never marked data-quote */
      const hitRow = (x, n) => {
        const h = x.hearing || {};
        const seg = x.seg || {};
        const full = h.archive ? {} : L.full(h.hearing_id) || {};
        const t0Src = full.t0 && full.t0.src;
        const chLabel = CH[h.chamber] || h.chamber_name || "";
        const roomName = (!h.archive && SG.say("room", h.hearing_id || h.id)) || `<span${srcA(h.src)}>${esc(h.short || h.title || "Hearing")}</span>`;
        let href = x.route || seg.route || h.route || "#/hearings";
        if (/^#\/hearing\//.test(href) && seg.idx != null && !/[?&]seg=/.test(href)) {
          href += `${href.includes("?") ? "&" : "?"}seg=${encodeURIComponent(seg.idx)}`;
        }
        const snip = snippetHtml(seg.text || "", x.ranges, x.focus);
        const whenStr = hitWhen(h, seg, x.at || seg.at, snip.start, n);
        const inner = `<div class="hrs-hit-main">` +
          `<div class="hrs-hit-top"><span class="hrs-hit-title">${roomName}</span>` +
          `<span class="hrs-hit-meta">${chLabel ? `<span class="hrs-tag"${srcA(h.src)}>${esc(chLabel)}</span>` : ""}` +
          (whenStr ? `${chLabel ? `<span class="hrs-hit-dot" aria-hidden="true" data-ui>·</span>` : ""}<time class="hrs-hit-at"${srcA(x.src, seg.src, t0Src, h.src)}>${esc(whenStr)}</time>` : "") +
          `</span></div>` +
          `<p class="hrs-hit-snip"${srcA(x.src, seg.src)}>${snip.html}</p>` +
          `</div>${ui.icon("chev", "hrs-chev")}`;
        return `<div class="hrs-hit" data-ch="${esc(chLabel || "Other")}" data-hid="${esc(h.hearing_id || "")}"${x.remote ? " data-arc" : ""}>${linkOr(href, " class=\"hrs-hit-b\"", inner)}</div>`;
      };

      const searchSection = (s, precomputed) => {
        const q = query.trim();
        const res = precomputed || runSearch(q, s);
        lastSearchSig = searchSig(q, res);
        const hits = res.hits;
        const tm = res.titles;
        const tmShown = titlesOpen ? tm : tm.slice(0, TITLE_ROWS);
        const titleHtml = tm.length
          ? `<section class="hrs-sec hrs-tm" aria-labelledby="hrs-tm-h"><div class="hrs-sec-h"><h2 id="hrs-tm-h"${srcA(tm.map((h) => h.src))}>${esc(`${fmtN(tm.length)} ${tm.length === 1 ? "hearing" : "hearings"}`)}</h2></div>` +
            `<div class="hrs-rows">${tmShown.map((h) => row(h, { day: true })).join("")}</div>` +
            (tm.length > tmShown.length ? `<div class="hrs-more">${ui.button(`Show all ${fmtN(tm.length)}`, { attrs: "data-hrs-tm-all" })}</div>` : "") + `</section>`
          : "";
        const busy = res.pending ? ` aria-busy="true"` : "";
        let said;
        if (!hits.length) {
          said = res.pending
            ? `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-label="Transcript search results"${busy}><div class="hrs-sec-h"><h2 id="hrs-srch-h" data-ui>Said in hearings</h2><span class="hrs-aside hrs-busy" data-ui>Searching every hearing</span></div></section>`
            : tm.length
              ? `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-label="Transcript search results"><p class="hrs-quiet" data-ui>No matching lines in recorded transcripts.</p></section>`
              : `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-label="Transcript search results">` +
                `<div class="hrs-empty-card">` +
                ui.empty({ icon: "search", title: "No matching lines in recorded transcripts.", action: { label: "Clear search", attrs: "data-hrs-clear" } }) +
                `</div></section>`;
        } else {
          const heading = res.capped && !filtered()
            ? `${fmtN(Math.max(res.remTotal, res.total))} matches`
            : `${res.capped ? "Newest " : ""}${res.total} ${res.total === 1 ? "match" : "matches"} across ${res.hearings} ${res.hearings === 1 ? "hearing" : "hearings"}`;
          const aside = res.pending ? "Searching every hearing" : res.total > hits.length || res.capped ? `Showing newest ${hits.length}` : "";
          said = `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-labelledby="hrs-srch-h"${busy}>` +
            `<div class="hrs-sec-h"><h2 id="hrs-srch-h"${srcA(res.allHits.map((x) => x.src), res.allHits.map((x) => x.hearing && x.hearing.src))}>${esc(heading)}</h2>` +
            (aside ? `<span class="hrs-aside${res.pending ? " hrs-busy" : ""}" data-ui>${esc(aside)}</span>` : "") +
            `</div><div class="hrs-rows hrs-hits">${hits.map((x) => hitRow(x, s.n)).join("")}</div></section>`;
        }
        return `<div class="hrs-srch-w" data-hrs-results>${titleHtml}${said}</div>`;
      };

      /* the jump row follows the scroll: the section crossing the upper third of the screen is current */
      let io = null;
      const spy = () => {
        if (io) { io.disconnect(); io = null; }
        if (typeof IntersectionObserver === "undefined") return;
        const btns = [...root.querySelectorAll("[data-hrs-jump]")];
        if (!btns.length) return;
        io = new IntersectionObserver((es) => es.forEach((e) => {
          if (!e.isIntersecting) return;
          let changed = false;
          btns.forEach((b) => {
            const on = String(b.getAttribute("data-hrs-jump") === e.target.id);
            if (b.getAttribute("aria-pressed") !== on) { b.setAttribute("aria-pressed", on); changed = true; }
          });
          if (changed && ui.syncSegs) {
            const seg = btns[0].closest(".sg-seg");
            if (seg) ui.syncSegs(seg);
          }
        }), { rootMargin: "-30% 0px -60% 0px" });
        btns.forEach((b) => { const el = document.getElementById(b.getAttribute("data-hrs-jump")); if (el && b.getClientRects().length) io.observe(el); });
      };

      /* the kicker: the replay's day, then counts only (on air) */
      const kicker = (s) => {
        const day = `<span class="pg-kick-n"${srcA(CLOCK)}>${esc(SG.time.date(s.n))}</span>`;
        const air = SG.onair?.ok() === false && SG.platform?.base?.() && !s.rooms.length ? '<span class="pg-kick-i" data-ui>Live status unavailable</span>' : s.live.length ? `<span class="pg-kick-i"${srcA(s.live.map((h) => h.src))}>${esc(`${s.live.length} on air`)}</span>` : "";
        return day + air;
      };
      const cmteSel = (s) => {
        const opts = [{ value: "all", label: "Every committee" }].concat([...s.cmtes.entries()]
          .sort((a, b) => a[1].localeCompare(b[1], "en", { sensitivity: "base" })).map(([value, label]) => ({ value, label })));
        if (cmte !== "all" && !s.cmtes.has(cmte)) opts.push({ value: cmte, label: tidy(cmte.replace(/-/g, " ").toUpperCase()) });
        return ui.select(opts, cmte, { label: "Committee", cls: "hrs-cmte-sel", attrs: "data-hrs-cmte" });
      };
      const sessSel = (s) => (Object.keys(s.counts).length || session !== "all"
        ? `<label class="hrs-sess"><span class="vh" data-ui>Session</span>${ui.sessionSelect(s.counts, session, { all: s.base.length, attrs: "data-hrs-sess" })}</label>` : "");
      const sheetFilterCount = () => (cmte !== "all" ? 1 : 0) + (session !== "all" ? 1 : 0);
      const filterBtnHtml = () => {
        const n = sheetFilterCount();
        return `<button class="sg-btn sg-btn--secondary hrs-filter-btn" type="button" data-hrs-filters aria-haspopup="dialog" aria-label="${esc(n ? `Filters (${n} active)` : "Filters")}" data-ui>` +
          `${ui.icon("settings")}<span>Filters</span>${n ? `<span class="hrs-filter-n">${n}</span>` : ""}</button>`;
      };
      const byline = (s) => {
        const seg = ui.seg(CHAMBERS, chamber, { aria: "Chamber", name: "hrs-ch", attrs: "data-hrs-ch" });
        const searchBar = `<div class="hrs-q-w" data-ui>${ui.icon("search", "hrs-q-i")}` +
          `<input class="hrs-q" type="search" data-hrs-q placeholder="Search hearings or spoken words" aria-label="Search hearings and transcripts" autocomplete="off" spellcheck="false" value="${esc(query)}">` +
          `<button class="hrs-q-clear" type="button" data-hrs-clear aria-label="Clear search" data-ui${query ? "" : " hidden"}>${ui.icon("x")}</button></div>`;
        return `<div class="hrs-by"><div class="hrs-tools"><div class="hrs-q-row">${searchBar}<span class="hrs-filter-slot" data-hrs-filter-slot>${filterBtnHtml()}</span></div><div class="hrs-by-a">${seg}` +
          `<span class="hrs-cmte" data-hrs-cmte-slot>${cmteSel(s)}</span><span class="hrs-sess-w" data-hrs-sess-slot>${sessSel(s)}</span></div></div></div>`;
      };
      /* the pickers follow the record as the archive arrives and the other filters move; the focused one keeps focus */
      const paintTools = (s) => {
        [["[data-hrs-cmte-slot]", cmteSel(s), "[data-hrs-cmte]"], ["[data-hrs-sess-slot]", sessSel(s), "[data-hrs-sess]"], ["[data-hrs-filter-slot]", filterBtnHtml(), "[data-hrs-filters]"]].forEach(([slot, html, sel]) => {
          const el = root.querySelector(slot);
          if (!el || el.innerHTML === html) return;
          const had = el.contains(document.activeElement);
          el.innerHTML = html;
          if (had) { const f = el.querySelector(sel); if (f) f.focus(); }
        });
      };
      const openFiltersSheet = (from) => {
        const s = lastState || state();
        const sessHtml = sessSel(s);
        const body = `<div class="hrs-fsheet">` +
          `<div class="hrs-fsheet-f"><label class="sg-form-l" data-ui>Committee</label>${cmteSel(s)}</div>` +
          (sessHtml ? `<div class="hrs-fsheet-f"><label class="sg-form-l" data-ui>Session</label>${sessHtml}</div>` : "") +
          `<div class="hrs-fsheet-acts">` +
          ui.button("Clear filters", { kind: "quiet", attrs: `data-hrs-sheet-clear${filtered() ? "" : " hidden"}` }) +
          ui.button("Done", { kind: "primary", attrs: "data-hrs-sheet-done" }) +
          `</div></div>`;
        const rec = ui.sheet(body, { title: "Filter hearings", from, as: SG.shell && SG.shell.isDesk && SG.shell.isDesk(root) ? "dialog" : "sheet" });
        const panel = rec && rec.panel;
        if (!panel) return;
        const syncClear = () => {
          const cb = panel.querySelector("[data-hrs-sheet-clear]");
          if (cb) cb.hidden = !filtered();
        };
        panel.addEventListener("change", (ev) => {
          const el = ev.target && ev.target.closest ? ev.target.closest("[data-hrs-cmte],[data-hrs-sess]") : null;
          if (!el) return;
          if (el.hasAttribute("data-hrs-cmte")) cmte = el.value === "all" ? "all" : cmteKey(el.value.replace(/-/g, " ")) || "all";
          else session = el.value === "all" ? "all" : SG.sessions.code(el.value) || "all";
          refilter();
          syncClear();
        });
        panel.addEventListener("click", (ev) => {
          if (ev.target.closest && ev.target.closest("[data-hrs-sheet-clear]")) {
            chamber = "All"; cmte = "all"; session = "all";
            panel.querySelectorAll("[data-hrs-cmte],[data-hrs-sess]").forEach((sel) => { sel.value = "all"; });
            root.querySelectorAll("[data-hrs-ch]").forEach((b) => {
              const on = String(b.getAttribute("data-val") === "All");
              if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
            });
            refilter();
            syncClear();
            ui.closeLayer(rec);
          } else if (ev.target.closest && ev.target.closest("[data-hrs-sheet-done]")) {
            ui.closeLayer(rec);
          }
        });
      };

      /* the rail: Next, then the rest of the week as posted, then Full calendar */
      const rail = (s) => {
        /* W101A: by day first, so a meeting today with no posted time reads before next week's; within
           a day the record's order holds (timed first) */
        const dayOf = (x) => (x.at ? SG.time.ymd(x.at) : (x.hearing || {}).date) || "";
        const next = (db(() => SG.db.next({ hours: 24 * 7 }), []) || []).filter((x) => x.kind === "hearing" && !s.liveIds.has((x.hearing || {}).hearing_id))
          .sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0));
        const CV = SG.lane && SG.lane.coverage;
        const nx = next[0];
        let body;
        if (nx) {
          const h = nx.hearing || {};
          const nxTime = nx.time_text && !/^time not posted$/i.test(nx.time_text) ? nx.time_text : "";
          const sub = [[SG.time.date(nx.at || Date.parse(SG.time.at(h.date, "12:00:00"))), nxTime].filter(Boolean).join(", "), h.location || L.place(h.location_record)].filter(Boolean).join(" · ");
          const nxCov = CV && (h.hearing_id || nx.ref)
            ? `<div class="hrs-now-foot">${CV.pillHtml({ hearing_key: h.hearing_id || nx.ref, committee_name: nx.title || h.short || h.title, meeting_date: h.date || dayOf(nx) })}</div>`
            : "";
          const rest = next.slice(1, 12);
          let wk = "", day = "";
          for (const x of rest) {
            const xh = x.hearing || {};
            const d = x.at ? SG.time.ymd(x.at) : xh.date;
            if (d && d !== day) { day = d; wk += `<li class="hrs-wk-d"${srcA(CLOCK)}>${esc(SG.time.date(Date.parse(SG.time.at(d, "12:00:00"))))}</li>`; }
            const tt = x.time_text && !/^time not posted$/i.test(x.time_text) ? x.time_text : "TBA";
            const xCov = CV && (xh.hearing_id || x.ref)
              ? CV.pillHtml({ hearing_key: xh.hearing_id || x.ref, committee_name: x.title || xh.short || xh.title, meeting_date: xh.date || d }, { size: "xs", tune: false })
              : "";
            wk += /^\d{1,2}:\d{2}\s?[AP]M$/i.test(tt)
              ? `<li class="hrs-wk-row">${linkOr(x.route || "#/calendar", srcA(x.src), `<time>${esc(tt)}</time><span>${esc(x.title)}</span>`)}${xCov}</li>`
              : `<li class="hrs-wk-row">${linkOr(x.route || "#/calendar", ` class="hrs-wk-txt"${srcA(x.src)}`, `<span>${esc(x.title)}</span><time>${esc(tt)}</time>`)}${xCov}</li>`;
          }
          body = `<div class="hrs-now"><span class="hrs-now-l" data-ui>Next on the calendar</span>${linkOr(nx.route || "#/calendar", ` class="hrs-nx-t"${srcA(nx.src)}`, esc(nx.title))}<span class="hrs-nx-s"${srcA(nx.src)}>${esc(sub)}</span>${nxCov}</div>` +
            (wk ? `<ol class="hrs-wk">${wk}</ol>` : "");
        } else {
          body = `<p class="hrs-quiet"${srcA(CLOCK)}>Nothing else is posted this week.</p>`;
        }
        return `<aside class="hrs-rail" id="hrs-next" aria-label="Coming up"><div class="hrs-card">${body}${can("calendar") ? `<div class="hrs-links">${ui.button("Full calendar", { icon: "calendar", href: "#/calendar" })}</div>` : ""}</div></aside>`;
      };

      /* the archive's head: the count, what the filters pick, and one way back to everything */
      const countHead = (s, list) => {
        const n = fmtN(s.total);
        const parts = filtered()
          ? [`${n} ${s.total === 1 ? "hearing" : "hearings"}`, chamber !== "All" ? chamber : "", cmte !== "all" ? s.cmtes.get(cmte) || "" : "", session !== "all" ? SG.sessions.label(session) : ""].filter(Boolean)
          : [`${n} recorded ${s.total === 1 ? "hearing" : "hearings"}`];
        return `<div class="hrs-sec-h hrs-count"><h2 id="hrs-rec-h"${srcA(list.map((h) => h.src))}>${esc(parts.join(" · "))}</h2>` +
          (filtered() ? `<button type="button" class="hrs-clear-f" data-hrs-clear-f data-ui>Clear filters</button>` : "") + `</div>`;
      };

      const liveAlertsPillHtml = () => {
        const CV = SG.lane && SG.lane.coverage;
        return CV && typeof CV.statusPillHtml === "function" ? CV.statusPillHtml() : "";
      };

      const mountEmbeddedHeaderPill = () => {
        if (!opts.embedded) return null;
        const pg = root.closest(".pg");
        const head = pg && pg.querySelector(":scope > .pg-head");
        const pill = liveAlertsPillHtml();
        if (!head || !pill) return null;
        let acts = head.querySelector(":scope > .pg-acts");
        let createdActs = false;
        if (!acts) {
          acts = SG.h('<div class="pg-acts" data-hrs-live-acts></div>');
          head.appendChild(acts);
          createdActs = true;
        }
        const existing = acts.querySelector("[data-cv-alerts-btn]");
        if (existing) return () => {};
        const node = SG.h(pill);
        acts.appendChild(node);
        return () => {
          if (node && node.parentNode) node.remove();
          if (createdActs && acts && acts.parentNode && !acts.children.length) acts.remove();
        };
      };
      let unmountHeadPill = null;

      const bodyHtml = (s, precomputed) => {
        if (query.trim().length >= MIN_QUERY) {
          return `<div class="hrs-grid hrs-grid--srch">${searchSection(s, precomputed)}${rail(s)}</div>`;
        }
        lastSearchSig = "";
        const todayDone = s.nowIn ? s.shown.filter((h) => h.date === s.today).reverse() : [];
        const earlier = s.shown.filter((h) => !todayDone.includes(h)).reverse();
        const page = earlier.slice(0, limit);
        const days = [];
        for (const h of page) { const d = days[days.length - 1]; if (d && d.ymd === h.date) d.hs.push(h); else days.push({ ymd: h.date, hs: [h] }); }
        const liveHtml = s.rooms.length ? `<div class="hrs-air">${s.rooms.map((h) => (h.on_air ? ui.onAirCard(h) : ui.hearingLive(h))).join("")}</div>` : "";
        const todayRows = todayDone.length ? `<div class="hrs-rows">${todayDone.map(row).join("")}</div>` : "";
        /* Today only when something is on air or has finished today */
        const hasToday = s.nowIn && (s.rooms.length > 0 || todayDone.length > 0);
        const todayHtml = !hasToday ? "" : `<section class="hrs-sec hrs-today" id="hrs-today" aria-labelledby="hrs-today-h"><div class="hrs-sec-h"><h2 id="hrs-today-h"${srcA(CLOCK)}>${s.live.length && s.rooms.length === s.live.length && !todayDone.length ? "Live now" : "Today"}</h2></div>${liveHtml}${todayRows}</section>`;
        const more = earlier.length > page.length || (!s.settled && !filtered());
        const remaining = Math.max(0, s.total - todayDone.length);
        const loading = !s.settled && !page.length;
        let listHtml;
        if (days.length) {
          listHtml = `<div class="hrs-clip">${days.map((d) => `<div class="hrs-grp"><div class="hrs-grp-h"><h3${srcA(CLOCK)}>${esc(dayLabel(d.ymd, s.n))}</h3><span${srcA(d.hs.map((h) => h.src))}>${esc(`${d.hs.length} ${d.hs.length === 1 ? "hearing" : "hearings"}`)}</span></div><div class="hrs-rows">${d.hs.map(row).join("")}</div></div>`).join("")}</div>` +
            (more ? `<div class="hrs-more hrs-more--arc"><span class="hrs-shown" data-ui>${esc(`Showing ${fmtN(page.length)} of ${fmtN(remaining)}`)}</span>${earlier.length > page.length ? ui.button("Load older hearings", { attrs: "data-hrs-more" }) : ""}</div>` : "");
        } else if (loading) {
          listHtml = `<div class="hrs-rows hrs-skel" aria-busy="true" data-ui>${"<div class=\"hrs-skel-r\"></div>".repeat(4)}</div>`;
        } else if (filtered()) {
          listHtml = `<div class="hrs-empty-card">${ui.empty({ icon: "hearings", title: "No recorded hearings match these filters.", action: { label: "Clear filters", attrs: "data-hrs-clear-f" } })}</div>`;
        } else {
          listHtml = todayDone.length ? "" : `<div class="hrs-empty-card">${ui.empty({ icon: "hearings", title: "No recorded hearings yet." })}</div>`;
        }
        const unavailable = opts.embedded && s.nowIn && SG.onair?.ok() === false && SG.platform?.base?.() && !s.rooms.length
          ? '<p class="hrs-p" role="status" data-ui>Live status unavailable</p>' : "";
        const recHtml = `<section class="hrs-sec hrs-rec" id="hrs-rec" aria-labelledby="hrs-rec-h">${unavailable}${countHead(s, earlier)}${listHtml}</section>`;
        if (!hasToday) {
          const jumpSeg = ui.seg([
            { value: "hrs-rec", label: "Hearings", attrs: 'data-hrs-jump="hrs-rec"' },
            { value: "hrs-next", label: "Coming up", attrs: 'data-hrs-jump="hrs-next" class="hrs-ph"' },
          ], "hrs-rec", { name: "hrs-jump", aria: "On this page", cls: "hrs-jump-seg" });
          return `<nav class="hrs-jump hrs-jump--solo" aria-label="On this page">${jumpSeg}</nav>` +
            `<div class="hrs-grid hrs-grid--past">${recHtml}${rail(s)}</div>`;
        }
        const jumpSeg = ui.seg([
          { value: "hrs-today", label: "Today", attrs: 'data-hrs-jump="hrs-today"' },
          { value: "hrs-next", label: "Coming up", attrs: 'data-hrs-jump="hrs-next" class="hrs-ph"' },
          { value: "hrs-rec", label: "Hearings", attrs: 'data-hrs-jump="hrs-rec"' },
        ], "hrs-today", { name: "hrs-jump", aria: "On this page", cls: "hrs-jump-seg" });
        return `<nav class="hrs-jump" aria-label="On this page">${jumpSeg}</nav>` +
          `<div class="hrs-grid">${todayHtml}${rail(s)}${recHtml}</div>`;
      };

      const paintBody = (s, precomputed) => {
        const bodyEl = root.querySelector("[data-hrs-body]");
        if (!bodyEl) return;
        lastState = s;
        last = s.key;
        bodyEl.innerHTML = bodyHtml(s, precomputed);
        spy();
        if (ui.syncSegs) ui.syncSegs(root);
      };

      const paint = (s) => {
        last = s.key;
        lastState = s;
        const bodyEl = root.querySelector("[data-hrs-body]");
        if (!bodyEl) {
          if (opts.embedded) {
            root.innerHTML = `<div class="hrs-pg hrs-pg--embed">${byline(s)}<div class="hrs-body" data-hrs-body>${bodyHtml(s)}</div></div>`;
            if (!unmountHeadPill) unmountHeadPill = mountEmbeddedHeaderPill();
          } else {
            root.innerHTML = ui.page({
              title: pageTitle, wide: true, cls: "hrs-pg wt-channel",
              kicker: kicker(s), actions: liveAlertsPillHtml(), lead: tabsHtml() + byline(s),
              body: `<div class="hrs-body" data-hrs-body>${bodyHtml(s)}</div>`,
            });
          }
          spy();
          if (ui.syncSegs) ui.syncSegs(root);
          return;
        }
        /* replay tick or archive page: update the header and the body in place so the search input keeps focus */
        const kickEl = root.querySelector(".pg-kick");
        if (kickEl && !opts.embedded) kickEl.innerHTML = kicker(s);
        paintTools(s);
        paintBody(s);
      };

      const updateClearBtn = () => {
        const btn = root.querySelector(".hrs-q-clear");
        if (btn) btn.hidden = !query.length;
      };

      /* a filter moved: back to the first page, the address and the pickers follow */
      const refilter = () => {
        limit = PAGE_ROWS;
        titlesOpen = false;
        syncUrl();
        const s = state();
        paintTools(s);
        paintBody(s);
        const q = query.trim();
        if (q.length >= MIN_QUERY) remFetch(q);
      };

      const clearSearch = (focusInput) => {
        query = "";
        clearTimeout(remTimer);
        const inp = root.querySelector("[data-hrs-q]");
        if (inp) {
          inp.value = "";
          if (focusInput) inp.focus();
        }
        updateClearBtn();
        syncUrl();
        paintBody(state());
      };

      const onInput = (e) => {
        const inp = e.target.closest("[data-hrs-q]");
        if (!inp || !root.contains(inp)) return;
        query = inp.value;
        titlesOpen = false;
        updateClearBtn();
        syncUrl();
        paintBody(state());
        const q = query.trim();
        if (q.length >= MIN_QUERY) remFetch(q); else clearTimeout(remTimer);
      };

      const onKeydown = (e) => {
        const inp = e.target.closest("[data-hrs-q]");
        if (!inp || !root.contains(inp)) return;
        if (e.key === "Escape" && query.length) {
          e.preventDefault();
          clearSearch(true);
        }
      };

      const onClick = (e) => {
        const t = e.target.closest("[data-hrs-ch],[data-hrs-more],[data-hrs-jump],[data-hrs-clear],[data-hrs-clear-f],[data-hrs-tm-all],[data-hrs-filters]");
        if (!t || !root.contains(t)) return;
        if (t.hasAttribute("data-hrs-filters")) {
          e.preventDefault();
          openFiltersSheet(t);
          return;
        }
        if (t.hasAttribute("data-hrs-clear")) {
          e.preventDefault();
          clearSearch(true);
          return;
        }
        if (t.hasAttribute("data-hrs-clear-f")) {
          chamber = "All"; cmte = "all"; session = "all";
          root.querySelectorAll("[data-hrs-ch]").forEach((b) => {
            const on = String(b.getAttribute("data-val") === "All");
            if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
          });
          refilter();
          /* the button is gone with the filters; focus lands on the count that replaced it */
          const head = root.querySelector("#hrs-rec-h");
          if (head) { head.setAttribute("tabindex", "-1"); head.focus({ preventScroll: true }); } else { const inp = root.querySelector("[data-hrs-q]"); if (inp) inp.focus(); }
          return;
        }
        if (t.hasAttribute("data-hrs-jump")) {
          e.preventDefault();
          const el = document.getElementById(t.getAttribute("data-hrs-jump"));
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          const seg = t.closest(".sg-seg");
          root.querySelectorAll("[data-hrs-jump]").forEach((b) => {
            const on = String(b === t);
            if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
          });
          if (seg && ui.syncSegs) ui.syncSegs(seg);
          return;
        }
        if (t.hasAttribute("data-hrs-tm-all")) {
          titlesOpen = true;
          paintBody(lastState || state());
          return;
        }
        if (t.hasAttribute("data-hrs-more")) {
          /* the next page of older meetings; focus lands on the first new row */
          const before = root.querySelectorAll("#hrs-rec .hrs-row").length;
          limit += PAGE_ROWS;
          paintBody(lastState || state());
          const nextRow = root.querySelectorAll("#hrs-rec .hrs-row-b")[before];
          if (nextRow) nextRow.focus({ preventScroll: true });
          return;
        }
        if (t.hasAttribute("data-hrs-ch")) {
          chamber = t.getAttribute("data-val");
          t.parentNode.querySelectorAll("button").forEach((b) => {
            const on = String(b === t);
            if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
          });
          const seg = t.closest(".sg-seg");
          if (seg && ui.syncSegs) ui.syncSegs(seg);
          refilter();
          return;
        }
      };

      /* W106A: the Session and Committee pickers redraw the page in place (the count, the rows, the search hits) and keep focus */
      const onChange = (e) => {
        const t = e.target && e.target.closest ? e.target.closest("[data-hrs-sess],[data-hrs-cmte]") : null;
        if (!t || !root.contains(t)) return;
        if (t.hasAttribute("data-hrs-cmte")) cmte = t.value === "all" ? "all" : cmteKey(t.value.replace(/-/g, " ")) || "all";
        else session = t.value === "all" ? "all" : SG.sessions.code(t.value) || "all";
        refilter();
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("input", onInput);
      root.addEventListener("keydown", onKeydown);
      paint(state());
      if (query.trim().length >= MIN_QUERY) remFetch(query.trim());
      /* the archive arrives a page at a time; each page repaints the pickers and the list */
      const onArc = () => { const s = state(); if (s.key !== last) paint(s); };
      ARC.subs.add(onArc);
      arcLoad();
      const off = SG.on("tick", () => {
        const s = state();
        if (s.key !== last) { paint(s); return; }
        const q = query.trim();
        if (q.length >= MIN_QUERY) {
          const res = runSearch(q, s);
          if (searchSig(q, res) !== lastSearchSig) paintBody(s, res);
        }
      });
      return {
        title: pageTitle,
        tab: opts.tab || "watch",
        cleanup: () => {
          off && off();
          if (unmountHeadPill) { unmountHeadPill(); unmountHeadPill = null; }
          ARC.subs.delete(onArc);
          clearTimeout(remTimer);
          if (remCtl) remCtl.abort();
          if (io) io.disconnect();
          root.removeEventListener("click", onClick);
          root.removeEventListener("change", onChange);
          root.removeEventListener("input", onInput);
          root.removeEventListener("keydown", onKeydown);
        },
      };
  };

  (SG.lane = SG.lane || {}).hearingsHub = { mount: mountHearings };

  SG.surface("hearings", {
    routes: ["/hearings"],
    render(route, root) {
      const clips = can("clips");
      const gate = !clips && SG.features && SG.features.isCommercialGate && SG.features.isCommercialGate("clips");
      const tabsHtml = () => {
        const items = [
          `<a class="pg-tab" href="#/watch?tab=live" aria-current="page">Hearings</a>`,
          `<a class="pg-tab" href="#/watch?tab=highlights">Highlights</a>`,
          gate
            ? `<button type="button" class="pg-tab" data-clip-tab data-clip-act="upgrade">My Clips</button>`
            : clips ? `<a class="pg-tab" href="#/watch?tab=clips">My Clips</a>` : "",
        ].filter(Boolean).join("");
        return `<nav class="pg-tabs wt-tabs" aria-label="Watch">${items}</nav>`;
      };
      return mountHearings(route, root, { baseHash: "#/hearings", title: "Watch", tab: "watch", tabsHtml });
    },
  });
})();
