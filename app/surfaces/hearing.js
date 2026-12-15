/* #/hearing/:id?t=<seconds>: one hearing on the clock.
   The room video is the hearing's full recording (its record's video_url, the public CDN file) played from the
   playhead and stopped at the clock, so nothing after the replay minute plays. Without a recording (or when
   it fails to load) each confirmed moment clip plays at its offset and the hearing's stills show between clips,
   labelled with their own time. A virtual playhead (offset into the video) drives the
   stage, the record bar and the transcript, which highlights the passage under the playhead.
   ?t= is the citation target: it opens on that passage and marks it. A live hearing stops its transcript at
   the clock (finished passages only) and grows as the replay plays, without moving the reader.
   Below 720 (a phone): the video pins edge to edge at the top, then the title, one line of facts, one sideways row of
   actions, and the tabs (Transcript, Agenda, Speakers, Exhibits) pinned under the video. The transcript flows in the
   page's own scroll, never a box of its own. From 720: the video, title, actions and the Agenda, Speakers and Exhibits
   tabs on the left, the transcript in a pinned right column that scrolls inside itself. The transcript paints its first
   passages at once and the rest a batch a frame; find reads every passage. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("hearing:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a cross-feature link the reader's plan walls off reads as plain text */
  const linkOr = (href, attrs, inner) => (allow(href) ? `<a href="${esc(href)}"${attrs}>${inner}</a>` : `<span${attrs}>${inner}</span>`);
  const reduced = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  const CLOCK = "derived:clock-calibration";
  const sep = `<i class="hearing-sep" aria-hidden="true"></i>`;
  /* the room as people say it: the record's building codes ("OSC", the "MAC" in "Room B, MAC") drop, as the committee
     page prints a place; a room the record names in full keeps it ("Senate Chamber") */
  const place = (loc) => String(loc || "").split(/,\s*/).filter((x) => x && !/^[A-Z]{2,5}$/.test(x.trim())).join(", ");
  const roomOf = (h) => (h && (h.location || place(h.location_record))) || "";
  /* a chamber floor by name ("2026S1:senate-floor", "house-floor"): the floor meeting on air now, else the last one that
     met, else the next one posted */
  const FLOOR = /^(?:[^:]+:)?(senate|house)-floor$/i;
  const floorOf = (slug) => {
    const m = FLOOR.exec(slug || "");
    if (!m) return null;
    const ch = m[1].toLowerCase() === "senate" ? "S" : "H";
    const fl = (db(() => SG.db.hearings(), []) || [])
      .filter((h) => h && h.chamber === ch && !(h.committees || []).length && /floor/i.test(h.title || ""))
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    const met = fl.filter((h) => h.status !== "upcoming");
    const hit = fl.find((h) => h.status === "live") || met[met.length - 1] || fl.find((h) => h.status === "upcoming");
    return hit ? hit.hearing_id : null;
  };
  /* W106J: a meeting's exhibits (DOCS), the one reader the hearing, committee and calendar pages share. Every attachment
     field the record or a live payload may carry (on the agenda or on the meeting), one row per document URL, each label
     split into its key and its name: "Exhibit B - Draft Minutes" reads B over "Draft Minutes", "C. ARPA" reads C over "ARPA",
     a label with no key keeps its whole name. */
  const exKey = (label) => {
    const t = String(label || "").replace(/\s+/g, " ").trim();
    let m = /^exhibit\s+(.+)$/i.exec(t);
    if (m) {
      const k = /^([A-Z]{1,2}\d{0,2}(?:\.\d{1,2})?)(?=$|[\s\-:.,_])[\s\-:.,_]*(.*)$/.exec(m[1]);
      return k ? { key: k[1], name: k[2].trim() } : { key: "", name: t };
    }
    m = /^([A-Z]\d{0,2})[.)]\s+(.+)$/.exec(t);
    if (m) return { key: m[1], name: m[2].trim() };
    m = /^(handout|attachment|appendix)\s+([A-Z0-9]{1,3})\b[\s\-:.,]*(.*)$/i.exec(t);
    if (m) return { key: m[2].toUpperCase(), name: m[3].trim() || `${m[1].replace(/^\w/, (c) => c.toUpperCase())} ${m[2]}`, kind: m[1].replace(/^\w/, (c) => c.toUpperCase()) };
    return { key: "", name: t };
  };
  const exOf = (...xs) => {
    const raw = [];
    for (const o of xs) {
      if (!o || typeof o !== "object") continue;
      for (const k of ["documents", "attachments", "exhibits"]) if (Array.isArray(o[k])) raw.push(...o[k].map((d) => ({ d, o })));
      if (o.agenda && typeof o.agenda === "object") for (const k of ["documents", "attachments", "exhibits"]) if (Array.isArray(o.agenda[k])) raw.push(...o.agenda[k].map((d) => ({ d, o: o.agenda })));
    }
    const seen = new Set(), out = [];
    for (const { d, o } of raw) {
      if (!d) continue;
      if (typeof d === "object" && d.archived === true) continue;
      const url = String(typeof d === "string" ? d : d.url || d.pdf_url || d.href || d.file_url || "").trim();
      if (!/^https?:\/\//.test(url) || seen.has(url)) continue;
      seen.add(url);
      const label = String((typeof d === "object" && (d.label || d.title || d.name)) || decodeURIComponent(url.split(/[/=]/).pop() || "").replace(/\+/g, " ").replace(/\.pdf$/i, "") || "Exhibit").trim();
      const p = exKey(label);
      const pdf = /\.pdf(?:$|[?#])/i.test(url) || /\.pdf$/i.test(decodeURIComponent(url)) || /pdf/i.test(String((typeof d === "object" && (d.type || d.mime || d.file_type)) || ""));
      out.push({ url, label, key: p.key, name: p.name || label, kind: p.kind || "Exhibit", pdf, src: ids(typeof d === "object" ? d.src : null, o && o.id, o && o.src) });
    }
    return out;
  };
  /* W106K-A: fresh exhibits from the platform. When the platform API is configured, the hearing, committee and calendar
     pages ask it for the meetings' documents (GET /hearings/{id}, /committees/{id}, /calendar/meetings, all public) and
     merge them over the bundled copy, keyed by the bundle's hearing id (a platform meeting is matched by its
     platform_meeting_id or its ArkLeg meeting id). A 404 (the route not deployed yet), an error or no API leaves the
     bundled exhibits exactly as they were. Each request is asked once per five minutes; SG.emit("exhibits") on news. */
  const LIVE = new Map(), ASKED = new Map();
  const LIVE_TTL = 5 * 60 * 1000;
  const rawHearings = () => (((window.__DATA__ || {}).state || {}).hearings) || [];
  const urlOf = (d) => String(d.url || d.file_url || "");
  const liveDocs = (body) => {
    if (!body || typeof body !== "object") return [];
    const out = [];
    for (const k of ["documents", "exhibits", "attachments"]) if (Array.isArray(body[k])) out.push(...body[k]);
    if (body.agenda && typeof body.agenda === "object") for (const k of ["documents", "exhibits"]) if (Array.isArray(body.agenda[k])) out.push(...body.agenda[k]);
    return out.filter((d) => d && typeof d === "object" && /^https?:\/\//.test(urlOf(d)));
  };
  const hidOfMeeting = (m) => {
    const pid = String((m && m.id) || ""), aid = String((m && m.arkleg_meeting_id) || "");
    const h = rawHearings().find((x) => (pid && (String(x.platform_meeting_id || "") === pid || x.hearing_id === pid)) || (aid && String(x.arkleg_meeting_id || "") === aid));
    return h ? h.hearing_id : pid || null;
  };
  const platformIdOf = (hid) => { const h = rawHearings().find((x) => x.hearing_id === hid); return (h && h.platform_meeting_id) || hid; };
  const put = (hid, docs) => {
    if (!hid || !docs.length) return false;
    const old = LIVE.get(hid);
    if (old && old.map(urlOf).join(" ") === docs.map(urlOf).join(" ")) return false;
    LIVE.set(hid, docs);
    return true;
  };
  const liveOf = (kind, hid) => {
    const docs = kind === "hearing" ? LIVE.get(hid) : null;
    return docs && docs.length ? { documents: docs, src: [`hearing:${hid}`] } : null;
  };
  /* one GET per key per LIVE_TTL; read(body) files the answer and says whether anything changed */
  const ask = (key, path, read, ev) => {
    const P = SG.platform;
    if (!P || typeof P.get !== "function" || !P.base || !P.base()) return Promise.resolve(false);
    const had = ASKED.get(key);
    if (had && (had.busy || Date.now() - had.at < LIVE_TTL)) return had.busy || Promise.resolve(false);
    const entry = { at: Date.now(), busy: null };
    entry.busy = P.get(path, { anonymous: true, timeout: 8000 }).then((r) => {
      entry.busy = null; entry.at = Date.now();
      if (!r || !r.ok || !r.body) return false;  /* 404 or offline: keep the bundled exhibits */
      const news = !!db(() => read(r.body), false);
      if (news) SG.emit("exhibits", ev);
      return news;
    }, () => { entry.busy = null; entry.at = Date.now(); return false; });
    ASKED.set(key, entry);
    return entry.busy;
  };
  const putMeetings = (list) => (Array.isArray(list) ? list : []).reduce((n, m) => put(hidOfMeeting(m), liveDocs(m)) || n, false);
  SG.exhibits = {
    of: exOf, key: exKey, live: liveOf,
    /* the meeting's own fresh documents (GET /hearings/{platform meeting id}) */
    loadHearing: (hid) => (hid ? ask(`hearing:${hid}`, `/hearings/${encodeURIComponent(platformIdOf(hid))}`, (b) => put(hid, liveDocs(b)), { kind: "hearing", key: hid }) : Promise.resolve(false)),
    /* a committee's upcoming and recent meetings with their documents (GET /committees/{id}) */
    loadCommittee: (cid) => (cid ? ask(`committee:${cid}`, `/committees/${encodeURIComponent(cid)}`,
      (b) => putMeetings([].concat(b.upcoming_meetings || [], b.recent_meetings || [], b.meetings || [])), { kind: "committee", key: cid }) : Promise.resolve(false)),
    /* the meetings in [from, to] (YYYY-MM-DD) with their documents (GET /calendar/meetings) */
    loadCalendar: (from, to) => (from && to ? ask(`calendar:${from}:${to}`, `/calendar/meetings?${new URLSearchParams({ from, to })}`,
      (b) => putMeetings(Array.isArray(b) ? b : b.meetings || b.items), { kind: "calendar", key: `${from}:${to}` }) : Promise.resolve(false)),
  };
  const TABS = [{ value: "transcript", label: "Transcript" }, { value: "chapters", label: "Agenda" }, { value: "speakers", label: "Speakers" }, { value: "exhibits", label: "Exhibits" }];
  /* the first passages paint with the page; the rest follow a batch a frame */
  const FIRST = 60, BATCH = 150;

  SG.surface("hearing", {
    routes: ["/hearing/:id"],
    render(route, root) {
      const L = SG.lane && SG.lane.hearing;
      const raw = String(route.params.id || "").replace(/^hearing:/, "");
      const id = floorOf(raw) || raw;
      /* on the platform's live feed: the live page (the legislature's stream, the agenda as marked, the live transcript) */
      const onAir = SG.ui.onAirPage && db(() => SG.db.onAir(id), null) ? SG.ui.onAirPage(root, id) : null;
      if (onAir) return onAir;
      const first = L ? db(() => L.view(id), null) : null;
      /* a meeting the bundle no longer carries comes back with the first read of the live feed: wait for it once */
      if ((!L || !first) && SG.onair && SG.onair.ok() === null) {
        root.innerHTML = `<div class="hearing-page" data-status="loading" aria-busy="true"></div>`;
        const at = location.hash;
        SG.onair.ready().then(() => { if (location.hash === at) SG.render(); });
        return { title: "Hearing", tab: "hearings" };
      }
      /* a hearing from the archive (a Related search hit): its recording and transcript from the media service */
      if ((!L || !first) && UUID.test(id)) return archivePage(root, id, route.query || {});
      if (!L || !first) {
        root.innerHTML = `<div class="hearing-page" data-status="missing">` +
          ui.empty({ icon: "record", title: "Hearing not found", body: "No hearing with that link.", action: { label: "All hearings", href: "#/hearings" } }) + `</div>`;
        if (SG.shell && SG.shell.back) SG.shell.back("#/hearings");
        return { title: "Hearing", tab: "hearings" };
      }
      const page = mount(root, L, id, first, route.query || {});
      /* one name for the room (rule 39): the phrasebook's, in the h1 and in the bar when the h1 scrolls under it */
      const name = SG.say.text("room", first.h) || first.h.short || first.h.title;
      SG.shell.title(name, first.h.src);
      /* a pushed page: the shell's one Back (phone circle, desktop "‹ Hearings") */
      if (SG.shell && SG.shell.back) SG.shell.back("#/hearings");
      /* a meeting called to order while its page is open turns into the live page */
      const offAir = SG.on("onair", () => { if (db(() => SG.db.onAir(id), null)) SG.render(); });
      return { title: name, tab: "hearings", cleanup() { offAir(); if (page.cleanup) page.cleanup(); } };
    },
  });

  function on(el, ev, fn, opt) { el.addEventListener(ev, fn, opt); return () => el.removeEventListener(ev, fn, opt); }

  /* ---------- a hearing the day's record does not carry ----------
     Search reaches every hearing on file; the bundle holds the day's. This page reads the hearing's recording and
     automatic transcript from the media service and opens at ?t= (seconds into the recording), the cited passage marked.
     No moments, stills or speaker names: the archive's speaker labels are not reviewed. A hearing dated after the
     clock reads as not found, and in Past one on the replay's own day too: the archive holds the whole day, the replay
     clock only part of it. */
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const MEDIA = (window.SG_CONFIG && typeof window.SG_CONFIG.mediaApi === "string" ? window.SG_CONFIG.mediaApi : "").replace(/\/+$/, "");
  const arcCache = new Map();
  const chCache = new Map();
  const recapCache = new Map();
  const mediaBase = () => (window.SG_CONFIG && typeof window.SG_CONFIG.mediaApi === "string" ? window.SG_CONFIG.mediaApi : MEDIA).replace(/\/+$/, "");
  const fetchRecap = (id, hObj) => {
    const CV = SG.lane && SG.lane.coverage;
    if (CV && typeof CV.recapFixture === "function") {
      const fx = CV.recapFixture(id);
      if (fx) return Promise.resolve(fx);
    }
    if (hObj && hObj.recap) return Promise.resolve(hObj.recap);
    const base = mediaBase();
    if (!base || !id) return Promise.resolve(null);
    const key = `${base}|${id}`;
    if (!recapCache.has(key)) {
      recapCache.set(key, fetch(`${base}/hearings/${encodeURIComponent(id)}/recap`, { credentials: "omit" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null));
    }
    return recapCache.get(key);
  };
  const offset = (ms) => {
    const t = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
    return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(x).padStart(2, "0")}`;
  };
  const fetchChapters = (id) => {
    if (!MEDIA || !id) return Promise.resolve([]);
    if (!chCache.has(id)) {
      chCache.set(id, fetch(`${MEDIA}/hearings/${encodeURIComponent(id)}/chapters`, { credentials: "omit" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const list = Array.isArray(d) ? d : (d && Array.isArray(d.chapters) ? d.chapters : []);
          return list.filter((c) => c && (c.title || c.label));
        }).catch(() => []));
    }
    return chCache.get(id);
  };
  const normChapters = (list, id, t0, src) => (list || []).map((c, i) => {
    const off = Number(c.start_ms ?? (c.start_s != null ? c.start_s * 1000 : c.off));
    if (!Number.isFinite(off) || off < 0) return null;
    return {
      id: c.id || `mch:${id}:${i}:${Math.round(off)}`,
      at: t0 != null ? new Date(t0 + off).toISOString() : null,
      off,
      kind: c.kind || "chapter",
      title: String(c.title || c.label || "Chapter").trim(),
      bill: c.bill || null,
      route: c.route || (c.bill ? db(() => SG.db.route(`bill:${c.bill}`), null) : null),
      src: ids(c.src, src),
    };
  }).filter(Boolean);
  const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const downloadHearingIcs = (h, posted) => {
    const uid = `hearing-${String(h.hearing_id || h.id || "meeting").replace(/[^a-zA-Z0-9._-]/g, "-")}@stategov.io`;
    const stamp = icsUtc(Date.now());
    const ymd = String(h.date || SG.time.ymd(SG.clock.now())).slice(0, 10);
    let dtLines;
    if (posted && posted.at && !posted.unknown) {
      const sMs = SG.time.ms(posted.at);
      dtLines = [`DTSTART:${icsUtc(sMs)}`, `DTEND:${icsUtc(sMs + 60 * 60 * 1000)}`];
    } else {
      const L0 = SG.lane && SG.lane.hearing;
      const nextYmd = L0 && L0.addDays ? L0.addDays(ymd, 1).replace(/-/g, "") : ymd.replace(/-/g, "");
      dtLines = [`DTSTART;VALUE=DATE:${ymd.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${nextYmd}`];
    }
    const route = `https://app.stategov.io/#/hearing/${encodeURIComponent(h.hearing_id || h.id || "")}`;
    const where = roomOf(h);
    const lines = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//StateGov//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp}`, ...dtLines,
      `SUMMARY:${icsEsc(h.short || h.title || "Hearing")}`,
      where ? `LOCATION:${icsEsc(where)}` : "",
      `DESCRIPTION:${icsEsc(route)}`,
      `URL:${route}`,
      "END:VEVENT", "END:VCALENDAR",
    ].filter(Boolean);
    try {
      const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${ymd}-${String(h.short || h.title || "hearing").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}.ics`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { /* blocked */ }
  };
  /* Unified archive loader: builds the exact same 2-column player + searchable transcript + chapters view as mount() */
  function archivePage(root, id, query) {
    const L = SG.lane && SG.lane.hearing;
    const missing = () => {
      root.innerHTML = `<div class="hearing-page" data-status="missing">` +
        ui.empty({ icon: "record", title: "Hearing not found", body: "No hearing with that link.", action: { label: "All hearings", href: "#/hearings" } }) + `</div>`;
    };
    if (SG.shell && SG.shell.back) SG.shell.back("#/hearings");
    root.innerHTML = `<div class="hearing-page" data-status="loading" aria-busy="true"></div>`;
    const at = location.hash;
    let gone = false, mountedPage = null;
    // A feed outage or late calendar link may have routed a live room here.
    const offAir = SG.on("onair", () => { if (!gone && SG.db.onAir(id)) SG.render(); });
    if (!MEDIA || !L) { missing(); return { title: "Hearing", tab: "hearings", cleanup: offAir }; }
    const got = arcCache.get(id) || fetch(`${MEDIA}/hearings/${encodeURIComponent(id)}/transcript`, { credentials: "omit" })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    arcCache.set(id, got);
    Promise.all([got, fetchChapters(id)]).then(([tx, rawCh]) => {
      if (gone || location.hash !== at) return;
      const day = String((tx && tx.date) || "").slice(0, 10);
      const rawSegs = tx && Array.isArray(tx.segments) ? tx.segments.filter((x) => x && x.text) : [];
      if (!rawSegs.length || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > SG.time.ymd(SG.clock.now())) { arcCache.delete(id); missing(); return; }
      const name = SG.lane && SG.lane.ask && SG.lane.ask.tidy ? SG.lane.ask.tidy(tx.title) : tx.title || "Hearing";
      const P = (window.__PROV__ = window.__PROV__ || {});
      const pid = `media-hearing:${id}`;
      if (!P[pid]) P[pid] = { kind: "record", title: `${name}, ${day}: recording and transcript`, tool: "media-api GET /api/modules/media/hearings/{id}/transcript",
        url: `${MEDIA}/hearings/${id}/transcript`, pulled_at: new Date().toISOString().replace(/\.\d+Z$/, "Z") };
      const video = /^https?:\/\//.test(String(tx.video_url || "")) ? tx.video_url : null;
      const segs = rawSegs.map((x, i) => ({
        idx: x.idx != null ? Number(x.idx) : i,
        id: `seg:${id}:${x.idx != null ? x.idx : i}`,
        start_ms: Number(x.start_ms) || 0,
        end_ms: Number(x.end_ms) || (Number(x.start_ms) || 0) + 4000,
        text: String(x.text || ""),
        src: [pid],
      }));
      const lastEnd = segs.reduce((m, s) => Math.max(m, s.end_ms || s.start_ms || 0), 0);
      const durationMs = Number(tx.duration_ms) || lastEnd;
      const agendaDocs = [].concat(tx.documents || [], tx.attachments || [], tx.exhibits || [], (tx.agenda && tx.agenda.documents) || []);
      const hObj = {
        id: `hearing:${id}`, hearing_id: id, title: name, short: name, date: day, status: "done",
        chamber: tx.chamber || null, chamber_name: tx.chamber_name || (tx.chamber === "H" ? "House" : tx.chamber === "S" ? "Senate" : tx.chamber === "J" ? "Joint" : ""),
        location: tx.location || "", video_url: video, duration_ms: durationMs,
        committees: Array.isArray(tx.committees) ? tx.committees : [],
        agenda: tx.agenda || (agendaDocs.length ? { id: pid, documents: agendaDocs, items: [] } : null),
        documents: agendaDocs,
        src: [pid],
      };
      const chapters = normChapters(rawCh.length ? rawCh : tx.chapters, id, null, [pid]).sort((a, b) => a.off - b.off);
      const synthView = {
        h: hObj, id, status: "done", fullUrl: video, videoPending: !video,
        t0: null, endAt: null, edge: Math.max(1000, durationMs),
        segs, pending: null, moments: [], named: new Map(), speakers: [], voices: [],
        chapters, stills: [], agenda: hObj.agenda && Array.isArray(hObj.agenda.items) && hObj.agenda.items.length ? hObj.agenda : null,
        posted: { label: "TBA", full: null, at: null, unknown: true, src: [pid] },
        win: null, t0Src: [pid], crop: "var(--crop-room)", isArchive: true,
      };
      if (SG.shell && SG.shell.title) SG.shell.title(name, pid);
      mountedPage = mount(root, L, id, synthView, query);
    });
    return { title: "Hearing", tab: "hearings", cleanup() { gone = true; offAir(); if (mountedPage && mountedPage.cleanup) mountedPage.cleanup(); } };
  }

  function mount(root, L, id, first, query) {
    let v = first;
    const offs = [];
    const st = {
      pos: 0, playing: false, clip: null, follow: false, tab: TABS.some((x) => x.value === query.tab) ? query.tab : "transcript", q: "", hits: [], hit: -1,
      room: query.room === "1", track: true, cite: null, citeT: null, citeSeg: null, citeW: null, word: null, timer: 0, last: 0, active: -1, landed: new Set(), stick: 0, tools: 0, loaded: null, early: false, full: false, rest: false, fullWait: false, noFull: false,
      info: null, cut: 0, upto: 0, wide: null, deepLink: false, recap: null, recapLoaded: false, recapCollapsed: false, recapExpanded: false,
    };
    if (st.tab !== "transcript") st.info = st.tab;
    const t = query.t != null && query.t !== "" && isFinite(+query.t) ? Math.max(0, Math.floor(+query.t)) : null;
    if (t != null) st.citeT = t;
    const segQ = query.seg != null && /^\d+$/.test(String(query.seg)) ? +query.seg : null;
    if (segQ != null) st.citeSeg = segQ;
    st.deepLink = t != null || segQ != null;
    /* &w=<word index> (the Watch link's word, the same count): the cited word inside the passage at ?t=, set by a tapped word */
    if (t != null && query.w != null && query.w !== "" && isFinite(+query.w)) st.citeW = Math.max(0, Math.floor(+query.w));
    const desk = () => SG.shell.isDesk(root);
    /* the two-column page: from 720 the transcript has its own pinned column */
    const wide = () => { const h = root.closest(".sg-shell, [data-kit-stage]") || document.querySelector(".sg-shell[data-shell]"); return (h ? h.clientWidth : window.innerWidth) >= 720; };
    const pageSc = () => root.closest("[data-scroll-root], .sg-col") || document.scrollingElement;
    const timeLabel = (off, o = {}) => {
      if (v.t0 == null) return offset(off);
      return o.min ? L.clock(v.t0 + off) : L.secClock(v.t0 + off);
    };

    /* ---------- default position ---------- */
    const citeSeg = () => {
      if (!v.segs.length) return null;
      if (st.citeSeg != null) {
        const exact = v.segs.find((s) => s.idx === st.citeSeg);
        if (exact) return exact;
      }
      if (st.citeT == null) return null;
      let hit = null;
      for (const s of v.segs) { if (Math.floor(s.start_ms / 1000) <= st.citeT) hit = s; else break; }
      if (!hit && st.citeT * 1000 > v.edge) return null;
      return hit || v.segs[0];
    };
    const ahead = () => st.citeT != null && st.citeSeg == null && v.status !== "upcoming" && st.citeT * 1000 > v.edge;
    /* a tapped word, kept as its passage, its index and the characters it marks */
    const wordRec = (s, w) => { const r = L.segWords(s)[w]; if (!r) return null; const c = L.wordCore(s, r); return { idx: s.idx, w, a: c.a, b: c.b, ms: L.wordMs(s, r.a) }; };
    /* ?t=&w=: the finished passage whose word w falls in second t (only finished passages are in v.segs, so a live
       hearing never cites a word the replay has not reached) */
    const citeWord = () => {
      if (st.citeT == null || st.citeW == null) return null;
      for (const s of v.segs) {
        if (Math.floor(s.start_ms / 1000) > st.citeT) break;
        const rec = wordRec(s, st.citeW);
        if (rec && Math.floor(rec.ms / 1000) === st.citeT) return rec;
      }
      return null;
    };
    const initPos = () => {
      st.word = null;
      const cw = citeWord();
      if (cw && !ahead()) { st.cite = cw.idx; st.word = cw; st.pos = cw.ms; st.follow = false; return; }
      const c = citeSeg();
      if (c && !ahead()) {
        st.cite = c.idx;
        st.pos = st.citeT != null && st.citeT * 1000 >= c.start_ms && st.citeT * 1000 <= (c.end_ms || c.start_ms) ? st.citeT * 1000 : c.start_ms;
        st.follow = false;
        return;
      }
      if (v.status === "live") { st.pos = v.edge; st.follow = true; return; }
      st.pos = v.moments.length ? v.moments[0].start_ms : 0;
    };
    initPos();

    /* ---------- markup ---------- */
    /* whole minutes, as the clock times beside it print them: "8:00 AM to 8:37 AM" reads as 37 min */
    const mins = (t) => Math.floor(SG.time.ms(t) / 60000) * 60000;
    const headHtml = () => {
      const h = v.h, w = v.win;
      /* the kit's kicker over the title: the day, a short label (B); the line under the title says when it ran and how long */
      /* each bit carries its own leading dot; the dot that starts a line is clipped, so no line starts on "·" (rule 28) */
      const ki = (txt, t) => `<span class="hearing-kick-i">${sep}<span${t}>${esc(txt)}</span></span>`;
      const kb = [h.chamber_name ? ki(h.chamber_name, tag(h.src)) : "",
        ki(SG.time.date(`${h.date}T12:00:00-05:00`), tag(CLOCK, h.src)),
        roomOf(h) ? ki(roomOf(h), tag(h.src)) : ""].filter(Boolean);
      const kick = `<p class="pg-kick hearing-kick">${kb.join("")}</p>`;
      const bits = [];
      /* rule 25 and 35: when it ran is the phrasebook's one label, without the day the date already gives */
      const met = SG.say("met", h, { short: true });
      if (met) bits.push(met);
      /* a length only between a recorded call to order and a recorded end (rule 15: "last action" is not an end) */
      if (w && w.endAt && w.exact && w.start) bits.push(`<span${tag(L.ranSrc(w))}>${esc(L.span(mins(w.endAt) - mins(w.start)))}</span>`);
      /* the byline: who chairs the committee, from its roster */
      const cmx = committeeOf();
      const chairs = cmx ? (cmx.leaders || []).filter((p) => /chair/i.test(p.role || "") && !/vice/i.test(p.role || "")).slice(0, 2) : [];
      const who = chairs.length
        ? `<span class="hearing-by-w"><span class="hearing-by-f" aria-hidden="true">${chairs.map((p) => ui.portrait(p, { size: "s", alt: "" })).join("")}</span>` +
          `<span class="hearing-by-t"${tag(chairs.map((p) => p.src))}>${chairs.some((p) => /co_?chair/i.test(p.role)) ? "Co-chaired" : "Chaired"} by ${chairs.map((p) => linkOr(p.route, "", esc(p.display_name || p.name))).join(" and ")}</span></span>`
        : "";
      /* following the committee from its own meeting: the same three levels and handler as the committee page */
      const c = cmx && cmx.c;
      const fol = c && c.id
        ? `<span class="hearing-fol" data-follow="${esc(c.id)}"><span class="hearing-fol-l" data-ui>Follow</span>` +
          `${ui.seg(["All", "Major", "Off"], db(() => SG.db.followLevel(c.id), null) || "Off", { name: "follow", aria: `Follow level for ${c.short || c.name}` })}</span>`
        : "";
      const by = who || fol ? `<div class="hearing-by">${who}${fol}</div>` : "";
      /* OWN-O33: on phones Share and Sources ride the title's row as icon buttons, so the first screen reaches the
         transcript; the desk keeps their labels */
      /* W32B: one primary closes the row: In the room on the page, Copy summary on the room sheet. Sources is quiet, Share
         and the pressed In the room toggle are secondary peers */
      /* W106J: no Sources button on a meeting's page, upcoming or recorded; every claim keeps its own source mark */
      const acts = `<span class="hearing-head-acts hearing-acts-d">${shareBtn("secondary")}</span>` +
        `<span class="hearing-head-acts hearing-acts-p">${shareBtn("secondary", true)}</span>`;
      const room = SG.say("room", h);
      /* one title (rule 39): the room's name from the phrasebook; no kicker repeating it, no in-page Back. Rule 56:
         it is the page's content title (data-nav-title), so the phone bar names the room only once it scrolls under */
      return `<header class="hearing-head">${kick}<div class="hearing-head-top">${acts}${roomBtn()}${st.room ? copyBtn() : ""}</div>` +
        `<h1 class="hearing-title" data-nav-title>${room || `<span${tag(h.src)}>${esc(L.nbLast(h.title))}</span>`}</h1>` +
        /* each bit carries its own leading dot; the dot that starts a line is clipped, so no line ends on "·" (rule 28) */
        (bits.length ? `<p class="hearing-meta hearing-meta--dots">${bits.map((b) => `<span class="hearing-mb">${sep}${b}</span>`).join("")}</p>` : "") + by + `</header>`;
    };
    const committeeOf = () => {
      const P = SG.lane && SG.lane.people, cm = (v.h.committees || [])[0];
      return P && cm ? db(() => P.committee(cm.slug || cm.id), null) : null;
    };
    const shareRef = () => {
      const s = activeSeg();
      return s ? s.id : v.h.id;
    };
    const shareBtn = (kind, iconOnly) => ui.button("Share", { kind, size: "s", icon: "share", iconOnly, act: "share", attrs: `data-hearing-share data-ref="${esc(shareRef())}"`, aria: "Share a link to this point in the hearing" });
    /* the room's name as the page prints it, so the stage caption does not say it again (rule 56) */
    const roomName = () => (SG.say && SG.say.text && SG.say.text("room", v.h)) || v.h.title || "";

    const alsoHtml = () => {
      const lv = db(() => SG.db.live(), null);
      const others = ((lv && lv.hearings) || []).filter((x) => x.hearing_id !== v.id);
      if (!others.length) return "";
      return `<p class="hearing-also"><span class="hearing-also-k" data-ui>Also on air</span>${others.map((x) => {
        const full = L.full(x.hearing_id), w = full ? L.window(full) : null;
        return `<a href="${esc(x.route)}"${tag(x.src)}>${esc(x.short || x.title)}</a>${w && w.exact && w.start ? `<span class="hearing-also-w"${tag(w.src)}>since ${esc(L.clock(w.start))}</span>` : ""}`;
      }).join(sep)}</p>`;
    };

    const HONOR = /\b(Mr|Mrs|Ms|Dr|Sen|Rep|St)\.$/;
    /* a passage's place in the view, kept as one map per view so every row looks its neighbour up at once */
    let posV = null, posM = new Map();
    const segPos = (s) => { if (posV !== v) { posV = v; posM = new Map(v.segs.map((x, i) => [x.idx, i])); } const i = posM.get(s.idx); return i == null ? -1 : i; };
    const contOf = (s) => { const i = segPos(s); return i > 0 && HONOR.test(L.segPlain(v.segs[i - 1]).trim()); };
    const wordOf = (idx) => (st.word && st.word.idx === idx ? [st.word.a, st.word.b] : null);
    /* a speaker-ID name heads a passage only where the voice changes, so a long answer is named once */
    const voiceOf = (s) => {
      if (!s.voice || v.named.get(s.idx)) return null;
      const i = segPos(s), pv = i > 0 ? v.segs[i - 1] : null;
      return pv && pv.voice && pv.voice.name === s.voice.name && !v.named.get(pv.idx) ? null : s.voice;
    };
    /* a row painted late carries the find marks already made */
    const segRow = (s) => ui.hearingSeg(s, { videoPending: v.videoPending, cont: contOf(s), voice: voiceOf(s), moment: v.named.get(s.idx), t0Src: v.t0Src, cite: st.cite === s.idx, active: !v.videoPending && st.active === s.idx, label: timeLabel(s.start_ms), word: wordOf(s.idx), html: marked.has(s.idx) ? L.segHtml(s, marked.get(s.idx), wordOf(s.idx)) : undefined });
    const tailHtml = () => {
      const last = v.segs[v.segs.length - 1];
      if (!v.segs.length) return "";
      if (v.status === "live") {
        return `<p class="hearing-tail" data-live><span class="hearing-tail-t"${tag(last.src, v.t0Src, CLOCK)}>Through ${esc(timeLabel(last.end_ms))}</span></p>`;
      }
      return `<p class="hearing-tail"><span class="hearing-tail-t"><span class="hearing-tail-n"${tag(v.t0Src)}>${v.segs.length}\u00a0${v.segs.length === 1 ? "passage" : "passages"}</span></span></p>`;
    };
    const aheadHtml = () => ahead()
      /* OWN-O40: under the player at every width (in view at 360 and above the 390 fade), in the page flow so it covers no line */
      ? `<div class="hearing-ahead" data-hearing-ahead><p${tag(v.t0Src, CLOCK)}><b>Not yet.</b> It comes at ${esc(timeLabel(st.citeT * 1000))}.</p></div>`
      : "";
    const findHtml = () =>
      `<div class="hearing-tools"><label class="hearing-find">${ui.icon("search", "hearing-find-i")}<span class="hearing-vh">Find in the transcript</span>` +
      `<input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="Find in transcript" value="${esc(st.q)}" data-hearing-find></label>` +
      `<output class="hearing-find-n" data-ui aria-live="polite"></output>` +
      `<button class="hearing-ib" type="button" data-hearing-act="prev" aria-label="Previous match">${ui.icon("arrow-up")}</button>` +
      `<button class="hearing-ib hearing-ib--down" type="button" data-hearing-act="next" aria-label="Next match">${ui.icon("arrow-up")}</button>` +
      (v.status === "live" ? `<button class="hearing-latest" type="button" data-hearing-act="tail" data-ui><span>Jump to now</span></button>` : "") +
      `<button class="hearing-follow" type="button" data-hearing-act="follow" aria-label="Follow video" aria-pressed="${st.track}">${ui.icon("again")}<span>Follow video</span></button>` +
      (SG.lane.catchup && can("watch") ? SG.lane.catchup.button(v) : "") + `</div>`;
    /* on the phone a live room opens on its latest passages; the earlier ones wait behind one button and paint when it
       opens (the wide column scrolls to the tail instead, so it shows them all) */
    const KEEP = 6;
    const txHtml = () => {
      const cut = st.cut = v.status === "live" && !wide() && st.cite == null && !st.early && !st.q.trim() && v.segs.length > KEEP + 2 ? v.segs.length - KEEP : 0;
      const early = cut ? `<div class="hearing-early" data-hearing-early><button class="hearing-early-b" type="button" data-hearing-act="early">${ui.icon("arrow-up")}<span${tag(v.segs.slice(0, cut).map((x) => x.src))}>Show ${cut} earlier</span></button>` +
        `<ol class="hearing-tx-early"></ol></div>` : "";
      st.upto = Math.min(v.segs.length - cut, FIRST);
      const rows = v.segs.slice(cut, cut + st.upto).map(segRow).join("");
      const panel = `<section class="hearing-pane hearing-tx" id="hearing-p-transcript" role="tabpanel" aria-labelledby="hearing-t-transcript" data-pane="transcript" data-hearing-sec="transcript">`;
      if (v.videoPending && !v.segs.length) return panel + `<p class="hearing-quiet"${tag(v.h.src)}>Transcript pending</p></section>`;
      return panel + findHtml() +
        `<div class="hearing-tx-scroll">${v.segs.length || v.status === "live" ? "" : `<p class="hearing-quiet" data-ui>No transcript in the record for this hearing.</p>`}${early}<ol class="hearing-tx-l">${rows}</ol></div>${tailHtml()}</section>`;
    };
    /* the passages not painted yet: the main list a batch at a time, the folded early ones all at once */
    const allIn = () => st.cut + st.upto >= v.segs.length;
    const paintMore = (n) => {
      const list = el(".hearing-tx-l");
      if (!list) return 0;
      const from = st.cut + st.upto, to = Math.min(v.segs.length, from + n);
      if (to <= from) return 0;
      list.insertAdjacentHTML("beforeend", v.segs.slice(from, to).map(segRow).join(""));
      st.upto = to - st.cut;
      return to - from;
    };
    const fillEarly = () => {
      const ol = el(".hearing-tx-early");
      if (!ol || ol.childElementCount || !st.cut) return;
      ol.innerHTML = v.segs.slice(0, st.cut).map(segRow).join("");
    };
    let pumpRaf = 0;
    const afterAll = () => { placeRolls(); if (cu) cu.grow(); tailState(); };
    const pump = () => {
      pumpRaf = 0;
      if (!el(".hearing-tx-l") || st.room) return;
      paintMore(BATCH);
      if (allIn()) afterAll(); else pumpRaf = requestAnimationFrame(pump);
    };
    const stopPump = () => { if (pumpRaf) { cancelAnimationFrame(pumpRaf); pumpRaf = 0; } };
    /* the row for a passage, painting up to it first when it is not in the page yet */
    const flushTo = (idx) => {
      const i = v.segs.findIndex((x) => x.idx === idx);
      if (i < 0) return false;
      if (i < st.cut) { fillEarly(); return true; }
      if (i >= st.cut + st.upto) { paintMore(i - (st.cut + st.upto) + 1 + 20); if (allIn()) { stopPump(); afterAll(); } return true; }
      return false;
    };
    const tailState = () => {
      const tx = el(".hearing-tx"), sc = wide() ? el(".hearing-tx-scroll") : pageSc();
      if (!sc || !tx) return;
      tx.toggleAttribute("data-tail", sc.scrollHeight - sc.scrollTop - sc.clientHeight < 32);
      /* r6: once the passage has scrolled, its top edge fades under the find row (hearing.css), so a line cut by the
         scroll never reads as sliced */
      tx.toggleAttribute("data-scrolled", wide() && sc.scrollTop > 2);
    };
    const openEarly = () => { const w = el("[data-hearing-early]"); if (!w || w.hasAttribute("data-open")) return; st.early = true; fillEarly(); w.setAttribute("data-open", ""); };
    /* a speaker with no public portrait (a presiding officer, a witness) gets their initials in the same rectangle,
       never an empty tile */
    const initials = (n) => String(n || "").replace(/\u00a0/g, " ").replace(/^(Sen|Rep|Lt|Gov|Dr|Mr|Ms|Mrs)\.?\s+/i, "")
      .split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && !/^(Jr|Sr|II|III|IV)\.?$/i.test(w)).map((w) => w[0].toUpperCase())
      .filter((c, i, a) => i === 0 || i === a.length - 1).join("");
    const speakersHtml = () => ui.hearingSpeakers(v, { compact: true, time: (off) => timeLabel(off, { min: true }) })
      .replace(/(<span class="sg-portrait sg-portrait--[sm]") aria-hidden="true"><\/span>(<\/(?:a|span)><span class="hearing-spk-b">(?:<a|<span) class="hearing-spk-name[^"]*"[^>]*>)([^<]*)/g,
        (m, a, b, name) => `${a} data-ini aria-hidden="true"><span class="hearing-spk-ini">${esc(initials(name))}</span></span>${b}${name}`);
    /* on a phone hearing.css folds the list after six rows: Show all whenever it folds anything */
    /* the Speakers tab stays out until the record names a speaker or a voice */
    const hasSpk = () => !!(v.speakers.length || v.voices.length);
    const allSpkHtml = () => (v.speakers.length + v.voices.length > 6 ? `<button class="hearing-allspk" type="button" data-hearing-allspk data-ui>Show all ${v.speakers.length + v.voices.length}</button>` : "");
    /* the rail follows the playhead: the time and who is speaking, then the record's votes and actions and the agenda as
       posted (when there are any), then the stills */
    const hasAgenda = () => !!(v.chapters.length || v.agenda || v.status === "live");
    /* the Agenda tab: votes and actions the record logs (each plays from its time), the agenda as posted, the stills,
       then when the committee meets next */
    const chaptersHtml = () => {
      const stills = v.stills.length ? `<h4 class="hearing-sub" data-ui>Stills</h4>` + ui.hearingStills(v.stills, { hid: v.id, crop: v.crop, seek: true, t0Src: v.t0Src, label: (s) => timeLabel(s.t_ms, { min: true }) }) : "";
      return ui.hearingChapters(v, { landed: [...st.landed], lean: true }) + stills + nextHtml();
    };
    const nextHtml = () => {
      const cmx = committeeOf(), h = v.h;
      const nx = cmx && cmx.state && cmx.state.next && cmx.state.next.date > h.date ? cmx.state.next : null;
      return nx ? `<a class="hearing-rec-next" href="${esc(nx.route || `#/hearing/${nx.hearing_id}`)}"${tag(nx.src || nx.id)}><span class="hearing-rec-next-b"><span class="hearing-rec-next-t">Meets next ${esc(SG.time.date(`${nx.date}T12:00:00-06:00`))}${nx.posted_text ? ` \u00b7 ${esc(nx.posted_text)}` : ""}</span>${roomOf(nx) ? `<span class="hearing-rec-next-s"${tag(nx.src || nx.id)}>${esc(roomOf(nx))}</span>` : ""}</span>${ui.icon("chev-r", "hearing-rec-next-i")}</a>` : "";
    };
    /* the meeting's exhibits (W106J): every attachment field on the hearing or its agenda, one row per PDF */
    const docs = () => exOf(v.h, v.h && v.h.agenda ? null : v.agenda, SG.exhibits.live("hearing", id));
    /* one exhibit row: the file tile, its key ("Exhibit B") over its name, and the official PDF one click away */
    const exRow = (d, cls) => {
      const k = d.key ? `${d.kind} ${d.key}` : "";
      return `<li><a class="${cls}" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"${tag(d.src)}>` +
        `<span class="hearing-ex-ic" aria-hidden="true">${ui.icon("doc")}<b data-ui>${d.pdf ? "PDF" : "DOC"}</b></span>` +
        `<span class="hearing-ex-b">${k ? `<span class="hearing-ex-k"${tag(d.src)}>${esc(k)}<span class="vh">,</span></span>` : ""}<span class="hearing-ex-t"${tag(d.src)}>${esc(d.name)}</span></span>` +
        `<span class="vh" data-ui>${d.pdf ? "PDF, " : ""}opens in a new tab</span>${ui.icon("link", "hearing-ex-go")}</a></li>`;
    };
    const exhibitsHtml = () => {
      const list = docs();
      if (!list.length) return "";
      return `<ol class="hearing-exs">${list.map((d) => exRow(d, "hearing-ex")).join("")}</ol>`;
    };
    const agendaPdf = () => { const a = v.h.agenda || v.agenda; return a && /^https?:\/\//.test(String(a.pdf_url || "")) ? a.pdf_url : null; };
    const chapterStripHtml = () => {
      if (!v.chapters.length) return "";
      const activeIdx0 = v.chapters.reduce((acc, c, i) => ((c.off || 0) <= st.pos + 500 ? i : acc), -1);
      return `<div class="hearing-ch-strip sg-scroll-x" role="navigation" aria-label="Video chapters" data-hearing-ch-strip>` +
        v.chapters.map((c, i) => {
          const atLbl = c.at && v.t0 != null ? L.clock(c.at) : offset(c.off || 0);
          return `<button type="button" class="hearing-ch-chip" data-hearing-seek="${Math.max(0, c.off || 0)}" data-ch-idx="${i}"${i === activeIdx0 ? " data-ch-on" : ""}${tag(c.src, v.t0Src)}>` +
            `<span class="hearing-ch-chip-t">${esc(atLbl)}</span><span class="hearing-ch-chip-l">${esc(c.title || "Chapter")}</span></button>`;
        }).join("") + `</div>`;
    };

    /* ---------- W106I: a meeting that has not met yet ----------
       One editorial head (the chamber, day, time and room over the room's name, who chairs it, and one row of actions),
       then two columns: the agenda as posted (or one quiet line when it is not), its exhibits (W106J) and one dated card for
       the committee's previous meeting, beside the roster and the committee's other dates. Every line is the record's. */
    const upWhen = () => { const p = v.posted || {}; return p.unknown || !p.label || /^time not posted$/i.test(p.label) ? null : p; };
    const roleWord = (r) => (/vice/i.test(r || "") ? "Vice Chair" : /co_?chair/i.test(r || "") ? "Co-Chair" : /chair/i.test(r || "") ? "Chair"
      : r && r !== "member" ? String(r).replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "");
    const face = (p, cls) => (p.portrait && (p.portrait.thumb || p.portrait.file) ? ui.portrait(p, { size: "s", alt: "", square: true, cls })
      : `<span class="${cls} hearing-upx-ini" aria-hidden="true">${esc(initials(p.display_name || p.name))}</span>`);
    const upFollowBtn = () => {
      const cmx = committeeOf(), c = cmx && cmx.c;
      if (!c || !c.id) return "";
      const on = cmFollowed(c);
      return ui.button(on ? "Following" : "Follow", { kind: "secondary", size: "s", icon: on ? "check" : "plus", cls: "hearing-upx-fol",
        attrs: `data-hearing-act="cm-follow" data-ref="${esc(c.id)}" aria-pressed="${on}"`, aria: `${on ? "Following" : "Follow"} ${c.short || c.name}` });
    };
    const upHeadHtml = () => {
      const h = v.h, p = upWhen(), room = roomOf(h), phone = !wide();
      const ki = (txt, t) => `<span class="hearing-kick-i">${sep}<span${t}>${esc(txt)}</span></span>`;
      const kick = [h.chamber_name ? ki(h.chamber_name, tag(h.src)) : "", h.date ? ki(SG.time.date(`${h.date}T12:00:00-05:00`), tag(CLOCK, h.src)) : "",
        p ? ki(p.label, tag(p.src, h.src)) : "", room ? ki(room, tag(h.src)) : ""].filter(Boolean).join("");
      const cmx = committeeOf();
      const chairs = cmx ? (cmx.leaders || []).filter((x) => /chair/i.test(x.role || "") && !/vice/i.test(x.role || "")).slice(0, 2) : [];
      const by = chairs.length
        ? `<p class="hearing-upx-by"><span class="hearing-by-f" aria-hidden="true">${chairs.map((x) => ui.portrait(x, { size: "s", alt: "" })).join("")}</span>` +
          `<span class="hearing-by-t"${tag(chairs.map((x) => x.src))}>${chairs.some((x) => /co_?chair/i.test(x.role)) ? "Co-chaired" : "Chaired"} by ${chairs.map((x) => linkOr(x.route, "", esc(x.display_name || x.name))).join(" and ")}</span></p>`
        : "";
      const name = SG.say("room", h);
      const CV = SG.lane && SG.lane.coverage;
      const coverHero = CV ? CV.heroControlHtml(h) : "";
      const coverMeta = CV ? CV.heroMetaHtml(h, { bills: roomBills() }) : "";
      const acts = `<div class="hearing-upx-acts" role="group" aria-label="Meeting actions">` +
        coverHero +
        ui.button("Add to calendar", { kind: "primary", size: "s", icon: "calendar", attrs: `data-hearing-act="ics"` }) + upFollowBtn() +
        ui.button("Share", { kind: "quiet", size: "s", icon: "share", iconOnly: phone, act: "share", attrs: `data-hearing-share data-ref="${esc(h.id)}"`, aria: "Share a link to this meeting" }) +
        ui.button("In the room", { kind: "quiet", size: "s", icon: "rooms", iconOnly: phone, cls: "hearing-room-tg", attrs: `data-hearing-act="room" aria-pressed="false"` }) + `</div>`;
      return `<header class="hearing-upx-head"><p class="pg-kick hearing-kick hearing-upx-kick">${kick}</p>` +
        `<h1 class="hearing-title hearing-upx-title" data-nav-title>${name || `<span${tag(h.src)}>${esc(L.nbLast(h.title))}</span>`}</h1>` +
        (p && p.full ? `<p class="hearing-upx-posted"${tag(p.src, h.src)}>${esc(p.full)}</p>` : "") +
        `<div class="hearing-upx-row">${by}${acts}</div>` +
        `<div class="cv-hero-meta-slot" data-cv-meta-slot="${esc(v.id)}">${coverMeta}</div></header>`;
    };
    /* the agenda as posted: its rows in order (a bill row opens the bill), the agenda PDF and its exhibits; one quiet line
       while nothing is posted */
    const upAgendaHtml = () => {
      const h = v.h, a = h.agenda || v.agenda || {}, items = (v.agenda && v.agenda.items) || [];
      const pdf = agendaPdf(), ex = docs(), bills = roomBills();
      const next = (db(() => SG.db.next({ hours: 24 }), []) || []).find((x) => x.ref === h.id);
      const aw = next && next.awaiting && next.awaiting.length ? next.awaiting : [];
      const asrc = ids(a.src, a.id, h.src);
      if (!items.length && !bills.length && !ex.length && !pdf && !aw.length) {
        return `<section class="hearing-upx-none" aria-labelledby="hup-ag"><h2 class="hearing-upx-nk" id="hup-ag" data-ui>Agenda</h2><span class="hearing-upx-nv"${tag(asrc)}>Not posted yet</span></section>`;
      }
      const sess = (((window.__DATA__ || {}).state || {}).session || {}).code || "";
      const listed = new Set();
      const Cl = SG.lane && SG.lane.college;
      for (const l of db(() => (Cl && Cl.lists ? Cl.lists() : []), []) || []) for (const k of l.keys || []) listed.add(k);
      const isTrk = (b) => followed(b) || listed.has(billKey(b.ref)) || (sess && listed.has(`${sess}:${b.label}`));
      const billRow = (b, it, n) => {
        const title = b.title_plain || b.title || (it && (it.caption || it.subtitle || it.text)) || "";
        const stTxt = SG.say("status", b.ref) || "";
        const def = it && it.is_deferred === true ? `<span class="sg-defer" data-ui>Deferred</span>` : "";
        const inner = `<span class="hearing-upx-n"${tag(asrc)}>${esc(n)}</span>` +
          `<span class="hearing-upx-bid">${isTrk(b) ? `<i class="tk tk--sm" role="img" aria-label="Tracked"></i>` : ""}<b${tag(b.ref)}>${esc(b.label)}</b>${def}</span>` +
          `<span class="hearing-upx-bt"><span${tag(b.subtitle_src || b.src || b.ref)}>${esc(title || b.label)}</span>${stTxt ? `<small>${stTxt}</small>` : ""}</span>` + ui.icon("chev-r", "hearing-upx-chev");
        return `<li>${b.route && allow(b.route) ? `<a class="hearing-upx-ar hearing-upx-ar--bill" href="${esc(b.route)}">${inner}</a>` : `<div class="hearing-upx-ar hearing-upx-ar--bill">${inner}</div>`}</li>`;
      };
      const rows = [], seen = new Set();
      items.forEach((it, i) => {
        const n = it.letter || it.order || String(i + 1);
        const hit = it.bill ? bills.find((x) => x.it === it) || bills.find((x) => x.b.label === it.bill) : null;
        if (hit) { seen.add(hit.b.ref); rows.push(billRow(hit.b, it, n)); return; }
        const text = it.text || [it.bill, String(it.caption || it.subtitle || "").toLowerCase().replace(/^\s*\w/, (c) => c.toUpperCase())].filter(Boolean).join(" ");
        rows.push(`<li><div class="hearing-upx-ar"><span class="hearing-upx-n"${tag(asrc)}>${esc(n)}</span><span class="hearing-upx-at"${tag(asrc)}>${esc(text)}` +
          `${(it.sub_items || []).length ? `<ol class="hearing-ag-sub">${it.sub_items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}</span></div></li>`);
      });
      bills.filter((x) => !seen.has(x.b.ref)).forEach((x) => rows.push(billRow(x.b, x.it, String(rows.length + 1))));
      const nb = bills.length;
      const head = `<div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-ag" data-ui>Agenda</h2>` +
        (nb ? `<span class="hearing-upx-cnt"${tag(asrc)}>${nb} ${nb === 1 ? "bill" : "bills"}</span>` : "") +
        (pdf ? `<a class="hearing-upx-more" href="${esc(pdf)}" target="_blank" rel="noopener"${tag(asrc)}>${ui.icon("doc")}<span>Agenda PDF</span></a>` : "") + `</div>`;
      const awHtml = aw.length ? `<h3 class="hearing-upx-sub" data-ui>Expected business</h3><ul class="hearing-upx-aw">${aw.map((x) => `<li${tag(x.src)}>${esc(x.text)}</li>`).join("")}</ul>` : "";
      /* an agenda posted only as its PDF: the head's Agenda PDF is the way in, so no line under it says so again */
      const body = rows.length ? `<ol class="hearing-upx-ag">${rows.join("")}</ol>` : "";
      const agenda = rows.length || pdf || aw.length
        ? `<section class="hearing-upx-sec" aria-labelledby="hup-ag">${head}${body}${awHtml}</section>`
        : `<section class="hearing-upx-none" aria-labelledby="hup-ag"><h2 class="hearing-upx-nk" id="hup-ag" data-ui>Agenda</h2><span class="hearing-upx-nv"${tag(asrc)}>Not posted yet</span></section>`;
      return agenda + upExhibitsHtml(ex);
    };
    /* the exhibits posted for the meeting, in the order the committee posted them, each one click from its official PDF */
    const upExhibitsHtml = (ex) => (ex.length
      ? `<section class="hearing-upx-sec hearing-upx-exw" aria-labelledby="hup-ex"><div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-ex" data-ui>Exhibits</h2>` +
        `<span class="hearing-upx-cnt"${tag(ex[0].src)}>${ex.length} posted</span></div><ol class="hearing-upx-exs">${ex.map((d) => exRow(d, "hearing-ex hearing-upx-ex")).join("")}</ol></section>`
      : "");
    /* the committee's last recorded meeting; with none on record, the latest recorded meeting most of its members sat in */
    const hasRec = (x) => { const f = L.full(x.hearing_id); return !!(f && !f.future && /^https?:\/\//.test(String(f.video_url || ""))); };
    const metMs = (x) => SG.time.ms(x.started_at || `${x.date}T12:00:00-06:00`);
    const upPast = () => {
      const cmx = committeeOf(), c = cmx && cmx.c;
      if (!c) return null;
      const all = (db(() => SG.db.hearings({}), []) || []).filter((x) => x && x.status === "done" && x.hearing_id !== v.id).sort((a, b) => metMs(b) - metMs(a));
      const own = all.filter((x) => (x.committees || []).some((k) => k.slug === c.slug || (c.committee_id && k.committee_id === c.committee_id)));
      const mine = own.find(hasRec) || own[0];
      if (mine) return { h: mine, own: true };
      const people = new Set([...(cmx.leaders || []), ...(cmx.members || [])].map((p) => p.legislator_id).filter(Boolean));
      if (people.size < 2) return null;
      const need = Math.max(2, Math.ceil(people.size * 0.4));
      for (const x of all) {
        const k = (x.committees || [])[0];
        if (!k || !hasRec(x)) continue;
        const rec = db(() => SG.db.committee(k.slug || k.committee_id), null);
        const n = ((rec && rec.roster) || []).filter((r) => people.has(r.legislator_id)).length;
        if (n >= need) return { h: x, own: false, n, of: people.size, cm: rec, src: ids(c.src, rec.src) };
      }
      return null;
    };
    const upMoments = (hid) => {
      const W = SG.lane && SG.lane.watch;
      if (!W || !W.list) return [];
      return (db(() => W.list({ scope: "all", filters: {} }), []) || []).filter((x) => x && x.m && x.m.hearing_id === hid).slice(0, 3)
        .sort((a, b) => (a.m.start_ms == null || b.m.start_ms == null ? 0 : a.m.start_ms - b.m.start_ms));
    };
    const upPic = (hid, rows) => {
      const W = SG.lane && SG.lane.watch;
      for (const r of rows) { const kf = W && W.keyframe ? W.keyframe(r.m) : ""; if (kf) return { file: kf, src: ids(r.m.poster_src, r.m.id) }; }
      for (const r of rows) { const t = W && W.thumb ? db(() => W.thumb(r), null) : null; if (t && t.still && t.still.file) return { file: t.still.file, src: ids(t.still.src) }; }
      const sts = (db(() => SG.db.stills(hid), []) || []).filter((s) => s && s.file && !s.pre_roll && s.in_session !== false);
      const s = sts[sts.length - 1];
      return s ? { file: s.file, src: ids(s.src) } : null;
    };
    /* W106J: the committee's previous meeting as one compact, dated card: its frame and length, its name and the way into
       its recording. A meeting still to come has no moments of its own, so none are listed here. */
    const upPastHtml = () => {
      const got = upPast();
      if (!got) return upBillsHtml();
      const x = got.h, hid = x.hearing_id, full = L.full(hid) || {}, rows = upMoments(hid), pic = upPic(hid, rows);
      const rec = hasRec(x), top = rows[0] && rows[0].m;
      const vid = !pic && rec ? `<video class="hearing-upx-vid" src="${esc(`${full.video_url}#t=${Math.max(1, Math.floor(((top && top.start_ms) || 60000) / 1000) + 2)}`)}" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true" data-upx-vid></video>` : "";
      const img = pic ? `<img class="hearing-upx-img" src="${esc(pic.file)}" alt="" loading="lazy" decoding="async"${tag(pic.src)}>` : "";
      const dur = full.duration_ms ? `<span class="hearing-upx-dur"${tag(full.src || x.src)}>${esc(offset(full.duration_ms))}</span>` : "";
      const room = SG.say("room", hid) || `<span${tag(x.src)}>${esc(x.short || x.title)}</span>`;
      const nex = exOf(L.full(hid) || x, SG.exhibits.live("hearing", hid)).length;
      const meta = [SG.say("met", x, { short: true }) || "", roomOf(x) ? `<span${tag(x.src)}>${esc(roomOf(x))}</span>` : "",
        nex ? `<span${tag(x.src)}>${nex} ${nex === 1 ? "exhibit" : "exhibits"}</span>` : ""]
        .filter(Boolean).map((b) => `<span class="hearing-mb">${sep}${b}</span>`).join("");
      const route = x.route || `#/hearing/${hid}`;
      const card = `<span class="hearing-upx-th" aria-hidden="true">${img}${vid}<span class="hearing-upx-play">${ui.icon("play")}</span>${dur}</span>` +
        `<span class="hearing-upx-rb"><span class="hearing-upx-rt">${room}</span>${meta ? `<span class="hearing-meta hearing-meta--dots hearing-upx-rm">${meta}</span>` : ""}` +
        `<span class="hearing-upx-go" data-ui>${rec ? "Open recording" : "Open meeting"}${ui.icon("chev-r")}</span></span>`;
      /* another committee's meeting: the head says how many of these members sat in it; the card names the committee */
      const why = got.own ? "" : `<span class="hearing-upx-cnt"${tag(got.src)}>${got.n === got.of ? `All ${got.of}` : `${got.n} of ${got.of}`} members</span>`;
      const day = `<span class="hearing-upx-hd"${tag(CLOCK, x.src)}><i aria-hidden="true"> \u00b7 </i>${esc(SG.time.date(`${x.date}T12:00:00-06:00`))}</span>`;
      return `<section class="hearing-upx-sec hearing-upx-prev" aria-labelledby="hup-last"><div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-last">` +
        `<span data-ui>${got.own ? "Previous meeting" : "Members' previous meeting"}</span>${day}</h2>${why}</div>` + linkOr(route, ` class="hearing-upx-rec"`, card) + `</section>`;
    };
    /* no recorded meeting to show: the bills before the committee, where each stands */
    const upBillsHtml = () => {
      const cmx = committeeOf(), bs = ((cmx && cmx.bills) || []).slice(0, 6);
      if (!bs.length) return "";
      return `<section class="hearing-upx-sec" aria-labelledby="hup-cb"><div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-cb" data-ui>Bills in committee</h2></div><ol class="hearing-upx-ag">${bs.map((b) =>
        `<li>${linkOr(b.route, " class=\"hearing-upx-ar hearing-upx-ar--bill hearing-upx-ar--plain\"", `<span class="hearing-upx-bid"><b${tag(b.ref)}>${esc(String(b.bill || "").split(":").pop())}</b></span>` +
          `<span class="hearing-upx-bt"><span${tag(b.src)}>${esc(b.title || "")}</span>${b.status ? `<small${tag(b.status_src)}>${esc(b.status)}</small>` : ""}</span>${ui.icon("chev-r", "hearing-upx-chev")}`)}</li>`).join("")}</ol></section>`;
    };
    /* the rail: who sits on the committee (chairs first, every face a way to the member) and its other dates */
    const MAXM = 12;
    const upRosterHtml = () => {
      const cmx = committeeOf(), c = cmx && cmx.c;
      if (!c) return "";
      const lead = cmx.leaders || [], mem = cmx.members || [], n = lead.length + mem.length;
      if (!n) return "";
      const person = (p, cls) => `<li>${linkOr(p.route, ` class="${cls}"${tag(p.src, p.id)}`, `${face(p, "hearing-upx-face")}<span class="hearing-upx-pn">${esc(p.display_name || p.name)}</span>` +
        (cls === "hearing-upx-lead" && roleWord(p.role) ? `<span class="hearing-upx-pr">${esc(roleWord(p.role))}</span>` : ""))}</li>`;
      const shown = mem.slice(0, MAXM), more = mem.length - shown.length;
      const cmLink = can("committees") && c.route ? linkOr(c.route, ` class="hearing-upx-foot"`, `<span data-ui>${more > 0 ? `All ${n} members` : "Committee page"}</span>${ui.icon("chev-r")}`) : "";
      return `<section class="hearing-upx-card" aria-labelledby="hup-ros"><div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-ros" data-ui>Members</h2><span class="hearing-upx-cnt"${tag(c.src)}>${n}</span></div>` +
        (lead.length ? `<ul class="hearing-upx-leads">${lead.map((p) => person(p, "hearing-upx-lead")).join("")}</ul>` : "") +
        (shown.length ? `<ul class="hearing-upx-mems" aria-label="Members">${shown.map((p) => person(p, "hearing-upx-mem")).join("")}</ul>` : "") + cmLink + `</section>`;
    };
    const upScheduleHtml = () => {
      const cmx = committeeOf(), c = cmx && cmx.c;
      if (!c) return "";
      const xs = (db(() => SG.db.hearings({}), []) || []).filter((x) => x && x.status === "upcoming" && x.hearing_id !== v.id &&
        (x.committees || []).some((k) => k.slug === c.slug) && x.date !== v.h.date).sort((a, b) => String(a.date).localeCompare(String(b.date)) || metMs(a) - metMs(b))
        /* one row a day: the record sometimes carries the same meeting twice */
        .filter((x, i, a) => !i || a[i - 1].date !== x.date).slice(0, 4);
      if (!xs.length) return "";
      return `<section class="hearing-upx-card" aria-labelledby="hup-next"><div class="hearing-upx-sh"><h2 class="hearing-upx-h" id="hup-next" data-ui>Upcoming schedule</h2></div><ol class="hearing-upx-cal">${xs.map((x) => {
        const d = new Date(SG.time.ms(`${x.date}T12:00:00-06:00`));
        const mo = d.toLocaleString("en-US", { month: "short", timeZone: "America/Chicago" }), day = d.toLocaleString("en-US", { day: "numeric", timeZone: "America/Chicago" });
        const wd = d.toLocaleString("en-US", { weekday: "long", timeZone: "America/Chicago" });
        const p = L.posted ? db(() => L.posted(x), null) : null, t = p && !p.unknown && p.label && !/^time not posted$/i.test(p.label) ? p.label : "";
        return `<li>${linkOr(x.route || `#/hearing/${x.hearing_id}`, " class=\"hearing-upx-day\"", `<span class="hearing-upx-tile"${tag(CLOCK, x.src)}><span class="hearing-upx-mo">${esc(mo)}</span><span class="hearing-upx-dn">${esc(day)}</span></span>` +
          `<span class="hearing-upx-db"><span class="hearing-upx-dt"><span${tag(CLOCK, x.src)}>${esc(wd)}</span>${t ? `<span class="hearing-upx-dtm"${tag(p.src, x.src)}>${esc(t)}</span>` : ""}</span>` +
          `${roomOf(x) ? `<span class="hearing-upx-dr"${tag(x.src)}>${esc(roomOf(x))}</span>` : ""}</span>${ui.icon("chev-r", "hearing-upx-chev")}`)}</li>`;
      }).join("")}</ol></section>`;
    };
    const upcomingPage = () => `<div class="hearing-page hearing-upx" data-status="upcoming">${upHeadHtml()}` +
      `<div class="hearing-upx-grid"><div class="hearing-upx-main">${upAgendaHtml()}${upPastHtml()}</div>` +
      `<aside class="hearing-upx-side" aria-label="Committee">${upScheduleHtml()}${upRosterHtml()}</aside></div></div>`;
    /* the recording's frame shows once it has one; until then (or when it never loads) the dark field and the play mark */
    const bindUp = () => {
      root.querySelectorAll("video[data-upx-vid]").forEach((x) => {
        const ok = () => { const th = x.closest(".hearing-upx-th"); if (th) th.setAttribute("data-frame", ""); };
        if (x.readyState >= 2) ok(); else x.addEventListener("loadeddata", ok, { once: true });
        x.addEventListener("error", () => x.remove(), { once: true });
      });
    };

    /* ---------- the page head: the title, one line of facts, one row of actions, the tabs ---------- */
    const ytHeadHtml = () => {
      const h = v.h, w = v.win;
      const bits = [];
      if (v.status === "live") bits.push(`<span class="hearing-ym-live sg-live-t" data-ui>Live</span>`);
      /* the committee, unless the title already is it; then the chamber */
      const cmx = committeeOf(), c = cmx && cmx.c, nm = roomName();
      const cn = c ? c.short || c.name : "";
      const same = (a, b) => L.whoName(a).replace(/ committee$/, "") === L.whoName(b).replace(/ committee$/, "");
      if (cn && !same(cn, nm) && !L.whoName(cn).includes(L.whoName(nm))) bits.push(`<span${tag(c.src || c.id, h.src)}>${esc(cn)}</span>`);
      else if (h.chamber_name) bits.push(`<span${tag(h.src)}>${esc(h.chamber_name)}</span>`);
      bits.push(`<span${tag(CLOCK, h.src)}>${esc(SG.time.date(`${h.date}T12:00:00-05:00`))}</span>`);
      const met = SG.say("met", h, { short: true });
      if (met) bits.push(met);
      if (w && w.endAt && w.exact && w.start) bits.push(`<span${tag(L.ranSrc(w))}>${esc(L.span(mins(w.endAt) - mins(w.start)))}</span>`);
      else if (h.duration_ms) bits.push(`<span${tag(h.src)}>${esc(L.span(h.duration_ms))}</span>`);
      if (roomOf(h)) bits.push(`<span${tag(h.src)}>${esc(roomOf(h))}</span>`);
      const room = SG.say("room", h);
      return `<header class="hearing-yh"><h1 class="hearing-title" data-nav-title>${room || `<span${tag(h.src)}>${esc(L.nbLast(h.title))}</span>`}</h1>` +
        `<p class="hearing-meta hearing-meta--dots hearing-ym">${bits.map((b) => `<span class="hearing-mb">${sep}${b}</span>`).join("")}</p></header>`;
    };
    /* something to cut from: the recording, or a recorded moment. Without the clip service (a sample account) the
       recording needs its own transcript passages, since those are the words the clip shows */
    const clipFrom = () => {
      const sample = SG.lane.clip && SG.lane.clip.sampleAccount && SG.lane.clip.sampleAccount();
      return v.moments.length > 0 || (!!fullUrl() && (!sample || v.segs.length > 0));
    };
    /* Clip: thirty seconds around the playhead in the clip editor; a plan without clips sees the way to them */
    const clipHere = () => {
      if (!can("clips") || v.t0 == null || v.edge < 1000 || !clipFrom()) return null;
      const e = Math.round(Math.min(v.edge, Math.max(0, st.pos) + 15000)), s = Math.max(0, e - 30000);
      return `#/clip/live/${encodeURIComponent(v.id)}?s=${s}&e=${e}&base=${Math.round(v.t0)}&back=${encodeURIComponent(location.hash || `#/hearing/${v.id}`)}`;
    };
    const pill = (icon, label, attrs, o = {}) => {
      const inner = `${ui.icon(icon)}<span>${esc(label)}</span>${o.extra || ""}`;
      return o.href ? `<a class="hearing-pill" href="${esc(o.href)}"${attrs}>${inner}</a>` : `<button class="hearing-pill" type="button"${attrs}>${inner}</button>`;
    };
    const cmFollowed = (c) => { const lv = db(() => SG.db.followLevel(c.id), null); return lv === "All" || lv === "Major"; };
    const cmPill = () => {
      const cmx = committeeOf(), c = cmx && cmx.c;
      if (!c || !c.id) return "";
      const on = cmFollowed(c);
      return pill(on ? "check" : "plus", on ? "Following" : "Follow", ` data-hearing-act="cm-follow" data-ref="${esc(c.id)}" aria-pressed="${on}"`);
    };
    const actsHtml = () => {
      const out = [];
      const CV = SG.lane && SG.lane.coverage;
      if (CV && v.status === "live") out.push(CV.heroControlHtml(v.h, { pill: true, compact: true }));
      const ch = clipHere();
      if (ch) out.push(pill("clip", "Clip", " data-hearing-clip", { href: ch }));
      else if (!can("clips") && SG.features && SG.features.isCommercialGate && SG.features.isCommercialGate("clips")) {
        out.push(pill("clip", "Clip", " data-hearing-clip-up", { href: SG.features.upgradeHref("clips"), extra: `<span class="hearing-pill-pro" data-ui>Pro</span>` }));
      }
      out.push(pill("share", "Share", ` data-act="share" data-hearing-share data-ref="${esc(shareRef())}"`));
      out.push(`<button class="hearing-pill hearing-room-tg" type="button" data-hearing-act="room" aria-pressed="false">${ui.icon("rooms")}<span>In the room</span></button>`);
      out.push(cmPill());
      const pdf = agendaPdf();
      if (pdf) out.push(pill("doc", "Agenda PDF", ` target="_blank" rel="noopener"${tag((v.h.agenda && v.h.agenda.id) || (v.agenda && v.agenda.src))}`, { href: pdf }));
      const n = docs().length;
      if (n) out.push(pill("list", "Exhibits", ` data-hearing-goto="exhibits"`, { extra: `<span class="hearing-pill-n"${tag(docs()[0].src)}>${n}</span>` }));
      return `<div class="hearing-acts" aria-label="Hearing actions" role="group">${out.filter(Boolean).join("")}</div>`;
    };
    /* the tabs the record can fill: Transcript always, Agenda, Speakers and Exhibits when there is something in them */
    const tabsOn = () => TABS.filter((t) => t.value === "transcript" || (t.value === "chapters" ? hasAgenda() || v.stills.length > 0 : t.value === "speakers" ? hasSpk() : docs().length > 0));
    const fixTabs = () => {
      const on = tabsOn().map((t) => t.value);
      if (!on.includes(st.tab)) st.tab = "transcript";
      if (!st.info || !on.includes(st.info)) st.info = on.find((x) => x !== "transcript") || null;
    };
    /* the tab marked selected: the phone's one tab; the wide page's left tab (the transcript has its own column there) */
    const curTab = () => (wide() && st.tab === "transcript" ? st.info || "transcript" : st.tab);
    const tabsHtml = () => {
      const on = tabsOn(), cur = curTab();
      return `<div class="hearing-ytabs" role="tablist" aria-label="Hearing sections" data-n="${on.length - 1}">${on.map((t) =>
        `<button class="hearing-ytab" type="button" role="tab" id="hearing-t-${t.value}" aria-controls="hearing-p-${t.value}" aria-selected="${t.value === cur}" tabindex="${t.value === cur ? 0 : -1}" data-hearing-goto="${t.value}"><span data-ui>${esc(t.label)}</span>` +
        (t.value === "exhibits" ? `<span class="hearing-ytab-n"${tag(docs()[0] && docs()[0].src)}>${docs().length}</span>` : "") + `</button>`).join("")}</div>`;
    };
    const paneHtml = (val, body) => `<section class="hearing-pane" id="hearing-p-${val}" role="tabpanel" aria-labelledby="hearing-t-${val}" data-pane="${val}" data-hearing-sec="${val}">${body}</section>`;
    const panesHtml = () => tabsOn().filter((t) => t.value !== "transcript").map((t) =>
      t.value === "chapters" ? paneHtml("chapters", chaptersHtml())
        : t.value === "speakers" ? paneHtml("speakers", speakersHtml() + allSpkHtml())
          : paneHtml("exhibits", exhibitsHtml())).join("");

    /* ---------- In the room (SG-78) ----------
       ?room=1, or the head's In the room toggle: one sheet for the reader standing in the committee room. Their bills on
       this agenda (followed, or on one of their watch lists) in agenda order, the committee's members with the team's
       count marks, and one Clip of the last 30 seconds right under the head, where a thumb rests on the first screen. A legislator's seat gets each bill's stage, its
       amendments and the moments on record first. Everything is the record's or the reader's own; nothing is made up. */
    const roomBtn = () => ui.button("In the room", { kind: st.room ? "secondary" : "primary", size: "s", icon: "rooms", cls: "hearing-room-tg", attrs: `data-hearing-act="room" aria-pressed="${st.room}"` });
    const copyBtn = () => ui.button("Copy summary", { kind: "primary", size: "s", icon: "copy", cls: "hearing-room-copy", attrs: `data-hearing-act="room-copy"` });
    const billKey = (ref) => String(ref || "").replace(/^bill:/, "");
    /* the hearing's bills in agenda order: the posted agenda's bill rows first, then any other bill the record ties here */
    const roomBills = () => {
      const out = [], seen = new Set();
      const add = (x, it) => {
        const b = db(() => SG.db.bill(x), null);
        if (!b || !b.ref || seen.has(b.ref)) return;
        seen.add(b.ref);
        out.push({ b, it: it || null });
      };
      for (const it of (v.agenda && v.agenda.items) || []) if (it && it.bill) add(it.bill, it);
      for (const r of v.h.bills || []) add(r, null);
      return out;
    };
    const C = () => (SG.lane && SG.lane.college && SG.lane.college.ready() ? SG.lane.college : null);
    const listsOf = (b) => { const c = C(); return c ? db(() => c.listsOf(billKey(b.ref)), []) || [] : []; };
    const followed = (b) => { const lv = db(() => SG.db.followLevel(b.ref), null); return lv === "All" || lv === "Major"; };
    const isDemo = (id) => { const e = (window.__PROV__ || {})[id]; return !!(e && e.kind === "demo"); };
    const posOf = (b) => {
      const k = billKey(b.ref), F = SG.lane && SG.lane.feedback, K = SG.lane && SG.lane.desk;
      const syn = F && F.synthesis ? db(() => F.synthesis(k), null) : null;
      if (syn && syn.position) return { text: syn.position, note: syn.note || "", src: db(() => F.synSrc(k), []) };
      const dp = K && K.position ? db(() => K.position(k), null) : null;
      if (dp && dp.position) {
        const w = { support: "Support", oppose: "Oppose", neutral: "Neutral", monitor: "Monitor", amend: "Amend" }[dp.position] || "";
        return w ? { text: w, note: dp.basis || "", src: [K.CALL_SRC] } : null;
      }
      return null;
    };
    const followBtn = (b) => {
      const on = followed(b);
      return ui.button("Follow", { kind: "secondary", size: "s", icon: on ? "check" : "plus", cls: "hearing-rb-fol", attrs: `data-hearing-act="room-follow" data-ref="${esc(b.ref)}" aria-pressed="${on}" aria-label="Follow ${esc(b.label)}"` });
    };
    const billCard = ({ b }, o = {}) => {
      const ls = listsOf(b), pos = posOf(b), fl = db(() => SG.db.followLevel(b.ref), null);
      const chips = [
        fl === "All" || fl === "Major" ? `<span class="hearing-rb-c" data-ui>Following</span>` : "",
        ...ls.map((l) => `<span class="hearing-rb-c"${tag(l.src)}>${esc(l.name)}</span>`),
        pos ? `<span class="hearing-rb-c hearing-rb-c--pos"${tag(pos.src)}>${esc(pos.text)}</span>` : "",
      ].filter(Boolean).join("");
      const st0 = SG.say("status", b.ref);
      const open = allow(b.route);
      return `<li class="hearing-rb"><div class="hearing-rb-h">${linkOr(b.route, ` class="hearing-rb-n"${tag(b.ref)}`, esc(b.label))}` +
        (b.title_plain ? `<span class="hearing-rb-t"${tag(b.subtitle_src || b.ref)}>${esc(b.title_plain)}</span>` : "") + `</div>` +
        (st0 ? `<p class="hearing-rb-s">${st0}</p>` : "") +
        (o.chips !== false && chips ? `<p class="hearing-rb-cs">${chips}</p>` : "") +
        (pos && pos.note ? `<p class="hearing-rb-note"${tag(pos.src)}>${esc(pos.note)}</p>` : "") +
        `<p class="hearing-rb-acts">${open ? ui.button("Open bill", { kind: "secondary", size: "s", href: b.route, attrs: `aria-label="Open bill ${esc(b.label)}"` }) : ""}` +
        `${open ? ui.button("Read text", { kind: "quiet", size: "s", icon: "read", href: `${b.route}?tab=text`, attrs: `aria-label="Read text of ${esc(b.label)}"` }) : ""}${followBtn(b)}</p></li>`;
    };
    const roomBillsHtml = (all) => {
      const mine = all.filter((x) => followed(x.b) || listsOf(x.b).length);
      const rest = all.filter((x) => !mine.includes(x));
      const demo = mine.some((x) => listsOf(x.b).some((l) => isDemo(l.src)));
      if (!all.length) return `<section class="hearing-room-sec" aria-labelledby="hearing-rm-b"><h2 class="sg-sec" id="hearing-rm-b" data-ui>Agenda bills</h2><p class="hearing-quiet"${tag(v.h.src, v.agenda && v.agenda.src)}>No bills on this agenda.</p></section>`;
      return (mine.length ? `<section class="hearing-room-sec" aria-labelledby="hearing-rm-b" data-mark-scope><div class="hearing-room-sh"><h2 class="sg-sec" id="hearing-rm-b" data-ui>Your bills in this room</h2>${demo ? ui.flag("demo", { inline: true }) : ""}</div>` +
        `<ol class="hearing-rbs">${mine.map((x) => billCard(x)).join("")}</ol></section>` : "") +
        (rest.length ? `<section class="hearing-room-sec" aria-labelledby="hearing-rm-a"><h2 class="sg-sec" id="hearing-rm-a" data-ui>${mine.length ? "Also on the agenda" : "Agenda bills"}</h2>` +
        `<ol class="hearing-rbs">${rest.map((x) => billCard(x, { chips: false })).join("")}</ol></section>` : "");
    };
    /* the team's count on the first bill here that has one in this committee's chamber: committee marks when the count's
       committee step is this committee, else the floor's */
    const roomCount = (all, cmx) => {
      const CL = SG.lane && SG.lane.count, ch = cmx && cmx.c && cmx.c.chamber;
      if (!can("whip") || !CL || !CL.model || !/^[SH]$/.test(ch || "")) return null;
      for (const { b } of all) {
        const M = db(() => CL.model(b.label, ch), null);
        if (!M || !M.started) continue;
        const tab = M.step && cmx.c && M.step.committee === cmx.c.slug ? "committee" : "floor";
        return { M, tab, b };
      }
      return null;
    };
    /* the people the room sheet strips and counts: the committee's roster in a committee room; on a chamber floor, the
       chamber's seated members from the count on the first bill here that has one, with that count one press away */
    const isFloor = () => !(v.h.committees || []).length && /^[SH]$/.test(v.h.chamber || "") && /floor/i.test(v.h.title || "");
    const roomCmx = (all) => {
      const cmx = committeeOf();
      if (cmx && cmx.c) return cmx;
      const CL = SG.lane && SG.lane.count;
      if (!can("whip") || !isFloor() || !CL || !CL.model) return null;
      const ch = v.h.chamber;
      let lead = null;
      for (const { b } of all || roomBills()) {
        const M = db(() => CL.model(b.label, ch), null);
        if (!M || !(M.rows || []).length) continue;
        if (!lead || (M.started && !lead.M.started)) lead = { M, b };
        if (M.started) break;
      }
      if (!lead) return null;
      const members = lead.M.rows.filter((r) => r && !r.vacant && r.m).map((r) => r.m);
      return { floor: true, c: { chamber: ch, slug: null }, leaders: [], members, lead, route: `#/count/${billKey(lead.b.ref)}?chamber=${ch}&tab=floor` };
    };
    const POSW = { yes: "Yes", maybe: "Maybe", no: "No" };
    /* the committee's people once each, leaders first, as the strip shows them */
    const roomPeople = (cmx) => {
      const seenP = new Set(), people = [];
      for (const p of [...(cmx.leaders || []), ...(cmx.members || [])]) { const k = p.legislator_id || p.id; if (k && !seenP.has(k)) { seenP.add(k); people.push(p); } }
      return people;
    };
    /* the count's row for a member in the strip: a seated member, on the committee when the count is the committee's */
    const countRow = (ct, p) => { const r = ct.M.byKey.get(p.legislator_id); return r && !r.vacant && (ct.tab === "floor" || r.onCom) ? r : null; };
    /* yes, maybe, no and unmarked across the members the strip can mark, with their last names in strip order */
    const roomTally = (ct, people) => {
      const t = { yes: [], maybe: [], no: [], none: [] };
      for (const p of people) {
        const r = countRow(ct, p);
        if (!r) continue;
        const mk = ct.M.marks[ct.tab].get(r.key), pos = mk && POSW[mk.pos] ? mk.pos : "none";
        t[pos].push(p.last_name || p.display_name || p.name || "");
      }
      return t;
    };
    const TALLYW = [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"], ["none", "unmarked"]];
    const tallyHtml = (ct, people) => {
      const t = roomTally(ct, people);
      if (!TALLYW.some(([k]) => t[k].length)) return "";
      return `<p class="hearing-meta hearing-meta--dots hearing-rm-tally"${tag(ct.M.c.src)}>` +
        TALLYW.map(([k, w], i) => `<span class="hearing-mb">${sep}<span class="hearing-rm-tl" data-pos="${k}"${t[k].length ? "" : " data-zero"}><b>${t[k].length}</b> ${w}${i < TALLYW.length - 1 ? `<span class="vh">, </span>` : ""}</span></span>`).join("") + `</p>`;
    };
    const rosterHtml = (all) => {
      const cmx = roomCmx(all);
      if (!cmx || !cmx.c) return "";
      const people = roomPeople(cmx);
      if (!people.length) return "";
      const ct = roomCount(all, cmx);
      const roleW = (r) => (/vice/i.test(r || "") ? "Vice Chair" : /co_?chair/i.test(r || "") ? "Co-Chair" : /chair/i.test(r || "") ? "Chair" : "");
      const items = people.map((p) => {
        const nm = p.display_name || p.name, role = roleW(p.role);
        const face = p.portrait && (p.portrait.thumb || p.portrait.file) ? ui.portrait(p, { size: "m", alt: "", square: true, cls: "hearing-rm-p" })
          : `<span class="hearing-rm-ini" aria-hidden="true">${esc(initials(nm))}</span>`;
        let mark = "";
        if (ct) {
          const r = countRow(ct, p);
          if (r) {
            const mk = ct.M.marks[ct.tab].get(r.key), pos = mk && mk.pos;
            mark = `<button type="button" class="hearing-rm-mk sg-status-dot${pos ? ` sg-status-dot--${pos === "yes" ? "yea" : pos === "no" ? "nay" : "warn"}` : " sg-status-dot--muted"}" data-hearing-act="room-mark" data-key="${esc(r.key)}"${pos ? ` data-pos="${esc(pos)}"` : ""}${tag(ct.M.c.src, mk && mk.by)} aria-label="${esc(`${nm}: ${pos ? POSW[pos] : "not asked"}. Mark next`)}">${esc(pos ? POSW[pos] : "Mark")}</button>`;
          }
        }
        return `<li class="hearing-rm">${linkOr(p.route, ` class="hearing-rm-a"${tag(p.src, p.id)}`, `${face}<span class="hearing-rm-n">${esc(p.last_name || nm)}</span>` +
          (role ? `<span class="hearing-rm-r">${esc(role)}</span>` : ""))}${mark}</li>`;
      }).join("");
      const dM = ct ? ct.M : cmx.lead && cmx.lead.M;
      const demo = dM && dM.mode === "demo" ? ui.flag("demo", { inline: true }) : "";
      /* on a floor the count is the way on: its whole tally, notes and holders sit on the Count page */
      const head = cmx.floor
        ? `<a class="hearing-room-cm hearing-room-count" href="${esc(cmx.route)}"${tag(cmx.lead.M.c && cmx.lead.M.c.src, cmx.lead.b.ref)}>Count on ${esc(cmx.lead.b.label)}</a>${demo}`
        : linkOr(cmx.c.route || "#/hearings", ` class="hearing-room-cm"${tag(cmx.c.id || cmx.c.src)}`, esc(cmx.c.short || cmx.c.name)) +
          (ct ? `<span class="hearing-room-ct"${tag(ct.M.c.src)}>Count on ${esc(ct.b.label)}</span>${demo}` : "");
      const word = cmx.floor ? (cmx.c.chamber === "S" ? "Senators" : "Representatives") : "Committee";
      return `<section class="hearing-room-sec" aria-labelledby="hearing-rm-c"${ct ? " data-mark-scope" : ""}><div class="hearing-room-sh"><h2 class="sg-sec" id="hearing-rm-c" data-ui>${word}</h2>${head}</div>` +
        (ct ? tallyHtml(ct, people) : "") + `<ol class="hearing-rms" aria-label="Members">${items}</ol></section>`;
    };
    /* the last 30 seconds before the edge of what has been recorded (the clock on a live room) */
    const clipWin = () => {
      if (!can("clips") || v.t0 == null || v.edge < 1000 || !clipFrom()) return null;
      const e = Math.round(v.edge), s = Math.max(0, e - 30000);
      return { s, e, href: `#/clip/live/${encodeURIComponent(v.id)}?s=${s}&e=${e}&base=${Math.round(v.t0)}&back=${encodeURIComponent(location.hash || `#/hearing/${v.id}`)}` };
    };
    /* the clip ends at the edge of the record: "Through 10:17:15 AM" */
    const spanText = (w) => `Through ${timeLabel(w.e)}`;
    const clipHtml = () => {
      const w = clipWin();
      if (!w) return "";
      return `<div class="hearing-room-dock" data-room-clip>${ui.button("Clip last 30s", { kind: "clip", icon: "clip", cls: "hearing-room-clip", href: w.href, attrs: "data-room-clip-a" })}` +
        `<span class="hearing-room-clip-t"${tag(v.t0Src, CLOCK)}>${esc(spanText(w))}</span></div>`;
    };
    const seatLeg = () => db(() => SG.lane.onboarding.current().id, null) === "legislator" || !!db(() => SG.member && SG.member(), null);
    const prepHtml = (all) => {
      if (!seatLeg()) return "";
      const rows = all.map(({ b }) => {
        const n = Number(b.amendment_count) || 0, vs = (b.versions || []).filter((x) => x && /amend/i.test(String(x.label || x.kind || "")));
        const last = vs[vs.length - 1];
        const am = n ? `${n} ${n === 1 ? "amendment" : "amendments"}${last && last.label ? `, latest ${last.label}` : ""}` : "No amendments";
        return `<li class="hearing-prep-r">${linkOr(b.route, ` class="hearing-rb-n"${tag(b.ref)}`, esc(b.label))}` +
          `<span class="hearing-prep-s">${SG.say("status", b.ref) || ""}</span><span class="hearing-prep-a"${tag(b.src || b.ref)}>${esc(am)}</span></li>`;
      }).join("");
      const ms = v.moments.slice(-3).reverse().map((m) => {
        const who = m.speaker ? m.speaker.display_name : m.speaker_name;
        return `<li><a class="hearing-prep-m" href="${esc(L.citeRoute(v.id, m.start_ms))}"${tag(m.id, m.speaker_src)}><span class="hearing-prep-w">${esc(who || "Moment")}</span>` +
          `<span class="hearing-prep-at"${tag(v.t0Src, CLOCK)}>${esc(timeLabel(m.start_ms, { min: true }))}</span></a></li>`;
      }).join("");
      if (!rows && !ms) return "";
      return `<section class="hearing-room-sec hearing-prep" aria-labelledby="hearing-rm-p"><h2 class="sg-sec" id="hearing-rm-p" data-ui>Before you vote</h2>` +
        (rows ? `<ol class="hearing-prep-l">${rows}</ol>` : "") +
        (ms ? `<h3 class="hearing-sub" data-ui>Moments on record</h3><ol class="hearing-prep-ms">${ms}</ol>` : "") + `</section>`;
    };
    /* Copy summary: the sheet as plain text for a hallway text or note. The room, when it met, the bills here with where
       each stands, and the count on the lead counted bill with the members' last names under each stance */
    const plain = (h) => { const d = document.createElement("div"); d.innerHTML = h || ""; return d.textContent.replace(/\s+/g, " ").trim(); };
    const roomSummary = () => {
      const h = v.h, all = roomBills(), cmx = roomCmx(all);
      const out = [roomName() || plain(L.nbLast(h.title))];
      const when = [h.chamber_name, SG.time.date(`${h.date}T12:00:00-05:00`), plain(SG.say("met", h, { short: true })), roomOf(h)].filter(Boolean);
      if (when.length) out.push(when.join(" \u00b7 "));
      const line = ({ b }) => {
        const st0 = plain(SG.say("status", b.ref)), pos = posOf(b);
        return `${b.label}${b.title_plain ? ` ${b.title_plain}` : ""}${st0 ? `: ${st0}` : ""}${pos ? ` (${pos.text})` : ""}`;
      };
      const mine = all.filter((x) => followed(x.b) || listsOf(x.b).length), rest = all.filter((x) => !mine.includes(x));
      if (mine.length) out.push("", "Your bills", ...mine.map(line));
      if (rest.length) out.push("", mine.length ? "Also on the agenda" : "Agenda bills", ...rest.map(line));
      if (!all.length) out.push("", "No bills on this agenda.");
      const ct = cmx && cmx.c ? roomCount(all, cmx) : null;
      if (ct) {
        const t = roomTally(ct, roomPeople(cmx));
        out.push("", `Count on ${ct.b.label}${ct.M.mode === "demo" ? " (demo)" : ""}`);
        for (const [k, w] of TALLYW) out.push(`${t[k].length} ${w === "unmarked" ? "Unmarked" : w}${t[k].length ? `: ${t[k].join(", ")}` : ""}`);
      }
      return out.join("\n").replace(/[\u2013\u2014]/g, "-");
    };
    const copyText = (text) => new Promise((ok, no) => {
      const fallback = () => {
        const ta = document.createElement("textarea");
        ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        let done = false;
        try { done = document.execCommand("copy"); } catch (e) { done = false; }
        ta.remove();
        if (done) ok(); else no();
      };
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback); else fallback(); } catch (e) { fallback(); }
    });
    const roomHtml = () => {
      const all = roomBills();
      return `<div class="hearing-page hearing-room" data-room data-status="${esc(v.status)}"><div class="hearing-room-w">${headHtml()}` +
        clipHtml() + prepHtml(all) + roomBillsHtml(all) + rosterHtml(all) + `</div></div>`;
    };
    /* the room sheet swaps in for the whole page; whatever played stops with the old stage */
    const paintRoom = () => {
      if (video) { try { video.pause(); } catch (e) { /* gone */ } }
      stopTimer();
      st.playing = false; st.clip = null; st.full = false; st.loaded = null;
      video = null; img = null;
      SG.shell.chrome(null);
      root.innerHTML = roomHtml();
    };
    const setRoom = (on, o = {}) => {
      st.room = !!on;
      setQuery({ room: st.room ? 1 : null });
      paint();
      observe();
      if (!st.room) placeRolls();
      if (o.focus !== false) { const b = el('[data-hearing-act="room"]'); if (b) b.focus({ preventScroll: true }); }
      const col = root.closest(".sg-col") || document.scrollingElement;
      if (col && col.scrollTo) col.scrollTo({ top: 0, behavior: "auto" });
    };
    const roomRepaint = () => {
      if (!st.room) return;
      const a = document.activeElement, key = a && root.contains(a) ? [a.getAttribute("data-hearing-act"), a.getAttribute("data-ref") || a.getAttribute("data-key")] : null;
      paintRoom();
      if (key && key[0]) { const f = root.querySelector(`[data-hearing-act="${key[0]}"]${key[1] ? `[data-${key[0] === "room-mark" ? "key" : "ref"}="${CSS.escape(key[1])}"]` : ""}`); if (f) f.focus({ preventScroll: true }); }
    };
    const roomTick = () => {
      const w = clipWin(), d = el("[data-room-clip]");
      if (!w || !d) { if (!!w !== !!d) roomRepaint(); return; }
      const a = d.querySelector("[data-room-clip-a]"), t = d.querySelector(".hearing-room-clip-t");
      if (a && a.getAttribute("href") !== w.href) a.setAttribute("href", w.href);
      const txt = spanText(w);
      if (t && t.textContent !== txt) t.textContent = txt;
    };

    /* the first paint uses the view the route just built */
    const paint = (fresh) => {
      if (!fresh && !v.isArchive) v = db(() => L.view(id), v) || v;
      if (st.room) { paintRoom(); return; }
      if (v.status === "upcoming") {
        st.wide = wide();
        root.innerHTML = upcomingPage();
        SG.shell.chrome(null);
        bindUp();
        /* a link to the meeting's exhibits (?tab=exhibits, the calendar's Exhibits mark) lands on them, once */
        if (query.tab === "exhibits" && !st.upJumped) {
          st.upJumped = true;
          const ex = root.querySelector(".hearing-upx-exw");
          /* after the shell's own scroll reset for the new route */
          if (ex) setTimeout(() => { if (ex.isConnected) ex.scrollIntoView({ block: "start", behavior: "instant" }); }, 120);
        }
        return;
      }
      stopPump();
      st.wide = wide();
      /* the phone's video runs edge to edge under a see-through header; the wide page keeps the shell's frame */
      SG.shell.chrome(st.wide || v.videoPending ? null : "bleed");
      fixTabs();
      st.active = activeIdx();
      const recapHtml = () => {
        const CV = SG.lane && SG.lane.coverage;
        if (!CV || v.status === "upcoming") return "";
        if (st.recap) return CV.recapCardHtml(v.h, st.recap, { collapsed: st.recapCollapsed, expanded: st.recapExpanded });
        const today = SG.time.ymd(SG.clock.now());
        const justEnded = v.status === "done" && v.h && v.h.date === today;
        if (st.recapLoaded && justEnded && CV.isCovered(v.id)) return CV.recapPendingHtml(v.h);
        return "";
      };
      const paintRecap = () => {
        const slot = el("[data-cv-recap-slot]");
        if (slot) slot.innerHTML = recapHtml();
      };
      root.innerHTML = `<div class="hearing-page" data-y data-status="${esc(v.status)}" data-tab="${esc(st.tab)}" data-info="${esc(st.info || "")}"${st.q ? " data-find-open" : ""}>` +
        `<div class="hearing-y"><div class="hearing-y-main">` +
        `<div class="hearing-stick">${ui.hearingStage(v, { pos: st.pos, still: stillAt(st.pos), label: timeLabel(st.pos), time: (off) => timeLabel(off, { min: true }), room: roomName() })}</div>` +
        chapterStripHtml() +
        `<div class="hearing-y-info">${ytHeadHtml()}${actsHtml()}${aheadHtml()}<div class="hearing-now-w">${ui.hearingNow(L.nowOf(v))}</div>${alsoHtml()}</div>` +
        `<div class="cv-recap-slot" data-cv-recap-slot>${recapHtml()}</div>` +
        tabsHtml() + `<div class="hearing-y-panes">${panesHtml()}</div></div>` +
        `<div class="hearing-y-side">${txHtml()}</div></div></div>`;
      if (!st.recapLoaded && v.status !== "upcoming") {
        fetchRecap(v.id, v.h).then((raw) => {
          st.recapLoaded = true;
          const CV = SG.lane && SG.lane.coverage;
          const norm = CV && typeof CV.normalizeRecap === "function" ? CV.normalizeRecap(raw) : null;
          st.recap = norm;
          if (root.isConnected) paintRecap();
        });
      }
      if (!allIn()) pumpRaf = requestAnimationFrame(pump);
      bind();
      syncStage();
      if (st.q) runFind(false);
      if (cu) cu.paint();
    };

    /* ---------- the player ---------- */
    let video = null, img = null;
    const el = (sel) => root.querySelector(sel);
    const activeIdx = () => { let hit = -1; for (const s of v.segs) { if (s.start_ms <= st.pos) hit = s.idx; else break; } return hit; };
    const activeSeg = () => { const i = activeIdx(); return v.segs.find((s) => s.idx === i) || null; };
    const clipAt = (p) => v.moments.find((m) => p >= (m.cut_offset_ms != null ? m.cut_offset_ms : m.start_ms) && p < m.end_ms) || null;
    const nextClip = (p) => v.moments.find((m) => m.start_ms > p + 250) || null;
    /* rule 11: the latest real frame at or before the playhead; a frame of a vote result counts from the vote's recorded time */
    const shownFrom = (s) => (s.from && v.t0 != null ? db(() => SG.time.ms(s.from), null) : null);
    const stillAt = (p) => {
      let hit = null;
      for (const s of v.stills) {
        if (s.t_ms > p) break;
        const f = shownFrom(s);
        if (f == null || f <= v.t0 + p) hit = s;
      }
      return hit || v.stills[0] || null;
    };

    const bind = () => {
      video = el(".hearing-media-video");
      img = el(".hearing-media-still");
      /* a repaint makes a new, empty video element: what played stops with the old one */
      if (st.full || st.clip) { st.playing = false; st.clip = null; stopTimer(); }
      st.loaded = null;
      st.full = false;
      if (video) {
        video.addEventListener("timeupdate", onTime);
        video.addEventListener("ended", () => { if (st.full) { st.pos = Math.min(v.edge, video.currentTime * 1000); pause(); } else leaveClip(); });
        video.addEventListener("playing", () => { st.fullWait = false; });
        video.addEventListener("error", () => {
          /* a rest frame that fails says nothing: the reader asked for no video yet */
          if (st.full && st.rest && !st.playing) { dropFull(); return; }
          if (st.full) { dropFull(); ui.toast("The hearing video did not load", { icon: "record", from: video, near: el(".hearing-stage") || video }); return; }
          if (st.clip) { leaveClip(); ui.toast("This clip did not load", { icon: "record", from: video, near: el(".hearing-stage") || video }); }
        });
      }
      const bar = el(".hearing-bar");
      if (bar) bindBar(bar);
      const find = el("[data-hearing-find]");
      if (find) {
        find.addEventListener("input", () => { st.q = find.value; runFind(true); });
        find.addEventListener("focus", () => setFinding(true));
        find.addEventListener("blur", () => setFinding(!!st.q));
        find.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); }
          else if (e.key === "Escape" && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ""; st.q = ""; runFind(false); }
        });
      }
      restFrame();
      measure();
    };
    /* a recording with no stills (Present): the stage rests on the recording's own frame at the playhead
       instead of an empty box. Only the file's header and that frame are fetched; nothing plays until asked */
    const restFrame = () => {
      const url = fullUrl();
      if (!video || !url || v.stills.length || v.status === "upcoming") return;
      const at = Math.max(0, Math.min(st.pos, v.edge - 1000) / 1000);
      st.rest = true;
      st.full = true;
      st.fullWait = true;
      video.muted = true;
      video.preload = "metadata";
      video.src = `${url}#t=${at.toFixed(2)}`;
      st.loaded = url;
      video.hidden = false;
    };

    const onTime = () => {
      if (st.full && video) {
        /* until the seek lands the element can still report the old time: hold the playhead where the reader put it */
        const ms = video.currentTime * 1000;
        if (st.fullWait && Math.abs(ms - st.pos) > 2000) return;
        st.pos = ms;
        /* the replay rule: nothing after the clock plays */
        if (st.pos >= v.edge) { st.pos = v.edge; pause(); st.follow = v.status === "live"; return; }
        syncStage();
        return;
      }
      if (!st.clip || !video) return;
      st.pos = (st.clip.cut_offset_ms != null ? st.clip.cut_offset_ms : st.clip.start_ms) + video.currentTime * 1000;
      if (st.pos >= st.clip.end_ms) { leaveClip(); return; }
      syncStage();
    };
    const startClip = (m, p) => {
      if (!video) return;
      st.clip = m;
      const base = m.cut_offset_ms != null ? m.cut_offset_ms : m.start_ms;
      const at = Math.max(0, (p - base) / 1000);
      /* play() runs inside the tap (Safari and iOS refuse a later one with sound); a fresh source starts at its
         offset by the media fragment, a loaded one seeks */
      if (st.loaded !== m.video) { video.src = `${m.video}#t=${at.toFixed(2)}`; st.loaded = m.video; }
      else { try { video.currentTime = at; } catch (e) { /* not seekable yet */ } }
      video.hidden = false;
      video.muted = false;
      playEl(() => { if (st.clip === m) { pause(); syncStage(); } });
      syncStage();
    };
    /* play with sound; where the browser refuses, play muted (the reader can raise the volume) */
    const playEl = (fail) => {
      let pr = null;
      try { pr = video.play(); } catch (e) { fail(); return; }
      if (pr && typeof pr.catch === "function") pr.catch(() => {
        if (!video) return;
        if (!video.muted) { video.muted = true; const p2 = video.play(); if (p2 && p2.catch) p2.catch(fail); } else fail();
      });
    };
    /* the full recording: the hearing record's video_url, from the playhead to the clock */
    const fullUrl = () => (st.noFull ? null : v.fullUrl);
    const startFull = (p) => {
      const url = fullUrl();
      if (!video || !url) return false;
      stopTimer();
      st.clip = null;
      st.full = true;
      st.rest = false;
      st.fullWait = true;
      const at = Math.max(0, Math.min(p, v.edge) / 1000);
      if (st.loaded !== url) { video.src = `${url}#t=${at.toFixed(2)}`; st.loaded = url; }
      else { try { if (Math.abs(video.currentTime - at) > 0.25) video.currentTime = at; } catch (e) { /* not seekable yet */ } }
      video.hidden = false;
      /* every tap asks for sound again (a refused one fell back to muted) */
      video.muted = false;
      playEl(() => { if (st.full) { st.playing = false; syncStage(); } });
      syncStage();
      return true;
    };
    function dropFull() {
      st.full = false;
      st.noFull = true;
      st.loaded = null;
      if (video) { try { video.pause(); } catch (e) { /* gone */ } video.removeAttribute("src"); try { video.load(); } catch (e) { /* gone */ } video.hidden = true; }
      if (st.playing) { const m = clipAt(st.pos); if (m) startClip(m, st.pos); else runStill(); } else syncStage();
    }
    function leaveClip() {
      const m = st.clip;
      if (!m) return;
      st.clip = null;
      if (video) { try { video.pause(); } catch (e) { /* gone */ } video.hidden = true; }
      st.pos = Math.max(st.pos, m.end_ms);
      if (st.playing) runStill(); else syncStage();
    }
    const stopTimer = () => { if (st.timer) { clearInterval(st.timer); st.timer = 0; } };
    const runStill = () => {
      stopTimer();
      st.last = performance.now();
      st.timer = setInterval(() => {
        if (!st.playing || st.clip) { stopTimer(); return; }
        const n = performance.now();
        st.pos += n - st.last;
        st.last = n;
        const m = clipAt(st.pos);
        if (m) { stopTimer(); startClip(m, st.pos); return; }
        if (st.pos >= v.edge) { st.pos = v.edge; pause(); st.follow = v.status === "live"; }
        syncStage();
      }, 250);
      syncStage();
    };
    const play = () => {
      st.playing = true;
      if (st.pos >= v.edge - 1000) {
        const last = v.moments[v.moments.length - 1];
        if (!last) { st.playing = false; syncStage(); return; }
        st.pos = last.start_ms;
      }
      st.follow = false;
      if (startFull(st.pos)) return;
      const m = clipAt(st.pos);
      if (m) startClip(m, st.pos); else runStill();
    };
    function pause() {
      st.playing = false;
      stopTimer();
      if (video && (st.clip || st.full)) { try { video.pause(); } catch (e) { /* gone */ } }
      syncStage();
    }
    const buzz = (k) => { try { if (SG.native && SG.native.available) SG.native.haptic(k); } catch (_) {} };
    const seek = (p, o = {}) => {
      const target = Math.max(0, Math.min(p, v.edge));
      const wasClip = st.clip;
      st.follow = false;
      st.pos = target;
      if (fullUrl()) {
        const playNow = o.play != null ? o.play : st.playing;
        if (playNow) { st.playing = true; startFull(target); }
        else {
          st.playing = false;
          stopTimer();
          if (st.full && video) { try { video.pause(); video.currentTime = target / 1000; } catch (e) { /* not ready */ } }
          syncStage();
        }
        if (o.reveal !== false) { const row = rowOf(activeIdx()); if (row) reveal(row, { smooth: true }); }
        return;
      }
      const m = clipAt(target);
      if (wasClip && wasClip !== m) { st.clip = null; if (video) { try { video.pause(); } catch (e) { /* gone */ } video.hidden = true; } }
      const playNow = o.play != null ? o.play : st.playing;
      if (playNow) { st.playing = true; if (m) startClip(m, target); else { st.clip = null; runStill(); } }
      else { st.playing = false; stopTimer(); if (m && wasClip === m && video) { try { video.currentTime = (target - (m.cut_offset_ms != null ? m.cut_offset_ms : m.start_ms)) / 1000; } catch (e) { /* not ready */ } } else { st.clip = null; } syncStage(); }
      if (o.reveal !== false) { const row = rowOf(activeIdx()); if (row) reveal(row, { smooth: true }); }
    };

    /* everything that follows the playhead, cheap enough to run four times a second */
    const syncStage = () => {
      const page = el(".hearing-page");
      if (!page || v.videoPending) return;
      page.toggleAttribute("data-playing", st.playing);
      const chStrip = el("[data-hearing-ch-strip]");
      if (chStrip && v.chapters.length) {
        const ci = v.chapters.reduce((acc, c, i) => ((c.off || 0) <= st.pos + 500 ? i : acc), -1);
        chStrip.querySelectorAll(".hearing-ch-chip").forEach((b) => b.toggleAttribute("data-ch-on", +b.getAttribute("data-ch-idx") === ci));
      }
      const stage = el(".hearing-stage");
      if (stage) stage.setAttribute("data-mode", (st.clip || st.full) && !video.hidden ? "clip" : v.stills.length ? "still" : "empty");
      /* one clock on the player: at rest the caption's time (the still's or the clip's own minute); while it
         plays the running playhead, and the caption keeps only who or what it shows */
      const posEl = el(".hearing-pos");
      if (posEl) { posEl.textContent = timeLabel(st.pos); posEl.hidden = !st.playing; }
      /* the picture: the clip when one plays, its poster when paused inside it, else the latest still */
      const m = clipAt(st.pos);
      const cap = el(".hearing-cap");
      if (img) {
        const s = stillAt(st.pos);
        const usePoster = m && m.poster && (!m.poster_kind || m.poster_kind === "room") && !st.playing;
        const file = usePoster ? m.poster : s ? s.file : null;
        if (file && img.getAttribute("src") !== file) {
          img.setAttribute("src", file);
          img.setAttribute("alt", usePoster ? `${m.speaker ? m.speaker.display_name : m.speaker_name}, ${m.hearing_title}` : (s && s.alt) || "");
          img.setAttribute("data-src", ids(usePoster ? m.poster_src : s && s.src).join(" "));
          /* OWN-O1: the vote board shows whole (hearing.css), never cropped through its first column */
          img.toggleAttribute("data-board", !usePoster && L.isBoard(s));
        }
      }
      if (cap) {
        const s = stillAt(st.pos);
        let text = "", src = [];
        /* rule 11: one caption, "<who or what> · <time>". The clip or its room poster names the clip's confirmed
           speaker and its time; a still says what it shows and its own time, from the still record */
        const roomPoster = m && m.poster && (!m.poster_kind || m.poster_kind === "room") && !st.playing;
        const clipShown = m && (roomPoster || ((st.clip || st.full) && !video.hidden));
        if (clipShown) {
          const who = m.speaker ? m.speaker.display_name : m.speaker_name;
          /* FC12: the room poster states the moment's own record time (m.at), not the cut's lead-in */
          text = st.playing ? L.nb(who) : L.nb(`${who} · ${roomPoster && m.at ? L.clock(m.at) : timeLabel(roomPoster ? m.start_ms : st.pos, { min: true })}`);
          src = ids(m.id, m.speaker_src);
        } else if (s) { const c = L.stillCap(s, (off) => timeLabel(off, { min: true }), roomName()); text = st.playing ? (c.indexOf(" · ") > -1 ? c.split(" · ")[0] : "") : c; src = ids(s.src); }
        else if (st.full && video && !video.hidden) { text = st.playing ? "" : L.nb(timeLabel(st.pos, { min: true })); src = ids(v.h && v.h.src, v.t0Src); }
        else text = "No picture yet";
        if (cap.getAttribute("data-t") !== text) { cap.setAttribute("data-t", text); cap.innerHTML = L.capHtml(text); }
        if (src.length) { cap.setAttribute("data-src", src.join(" ")); cap.removeAttribute("data-ui"); } else { cap.removeAttribute("data-src"); cap.setAttribute("data-ui", ""); }
      }
      const label = st.playing ? "Pause" : st.pos >= v.edge - 1000 && v.moments.length ? "Play the latest clip" : "Play";
      root.querySelectorAll('[data-hearing-act="toggle"]').forEach((b) => {
        b.setAttribute("aria-label", label);
        const use = b.querySelector("use");
        if (use) use.setAttribute("href", st.playing ? "#i-pause" : "#i-play");
      });
      const nextBtn = el(".hearing-skip");
      const nx = nextClip(st.pos);
      if (nextBtn) nextBtn.hidden = !(st.playing && !m && nx);
      const bar = el(".hearing-bar");
      if (bar) {
        const b = L.bar(v, st.pos);
        bar.style.setProperty("--p", `${Math.max(0, Math.min(100, (b.pos / b.total) * 100)).toFixed(3)}%`);
        bar.setAttribute("aria-valuenow", String(Math.round(b.pos / 1000)));
        bar.setAttribute("aria-valuemax", String(Math.round(b.total / 1000)));
        bar.setAttribute("aria-valuetext", timeLabel(st.pos));
      }
      /* the passage under the playhead */
      const ai = activeIdx();
      if (ai !== st.active) {
        /* the tapped word stays marked while its passage is the current one */
        if (st.word && st.word.idx !== ai) { const wi = st.word.idx; st.word = null; paintText(wi); }
        const prev = rowOf(st.active);
        const wasSeen = prev ? seen(prev) : false;
        if (prev) { prev.removeAttribute("data-active"); const pb = prev.querySelector(".hearing-seg-t"); if (pb) pb.removeAttribute("aria-current"); }
        st.active = ai;
        const row = rowOf(ai);
        if (row) {
          row.setAttribute("data-active", "");
          const rb = row.querySelector(".hearing-seg-t");
          if (rb) rb.setAttribute("aria-current", "time");
          if (st.playing && !st.q && (st.track || wasSeen)) reveal(row, { smooth: true });
        }
      }
      root.querySelectorAll("[data-hearing-share]").forEach((b) => b.setAttribute("data-ref", shareRef()));
      const ca = el("[data-hearing-clip]"), ch = ca && clipHere();
      if (ch && ca.getAttribute("href") !== ch) ca.setAttribute("href", ch);
      document.querySelectorAll("[data-shell-acts] [data-hearing-share]").forEach((b) => b.setAttribute("data-ref", shareRef()));
    };

    const bindBar = (bar) => {
      let dragging = false;
      const at = (e) => {
        const r = bar.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
        return f * Math.max(1, v.edge);
      };
      bar.addEventListener("pointerdown", (e) => { dragging = true; try { bar.setPointerCapture(e.pointerId); } catch (x) { /* old engine */ } seek(at(e), { reveal: false }); });
      bar.addEventListener("pointermove", (e) => { if (dragging) seek(at(e), { reveal: false }); });
      const end = () => { if (!dragging) return; dragging = false; const row = rowOf(activeIdx()); if (row) reveal(row, { smooth: true }); };
      bar.addEventListener("pointerup", end);
      bar.addEventListener("pointercancel", end);
      bar.addEventListener("keydown", (e) => {
        const k = e.key;
        if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); seek(st.pos + 10000); }
        else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); seek(st.pos - 10000); }
        else if (k === "Home") { e.preventDefault(); seek(0); }
        else if (k === "End") { e.preventDefault(); seek(v.edge); }
      });
    };

    /* ---------- scrolling without fighting the reader ---------- */
    /* a row in the page now, or (rowOf) painted on the spot when the progressive paint has not reached it */
    const rowEl = (idx) => (idx < 0 ? null : root.querySelector(`.hearing-seg[data-idx="${idx}"]`));
    const rowOf = (idx) => { if (idx < 0) return null; const r = rowEl(idx); return r || (flushTo(idx) ? rowEl(idx) : null); };
    /* what scrolls the transcript: its own column on the wide page, the page itself on a phone */
    const scroller = () => (wide() ? el(".hearing-tx-scroll") : pageSc());
    /* phone: the find row pins under the tabs only while it is in use (focused, or holding a search) */
    const finding = () => { const p = el(".hearing-page"); return !!(p && p.hasAttribute("data-find-open")); };
    const setFinding = (on) => { const p = el(".hearing-page"); if (!p || on === finding()) return; p.toggleAttribute("data-find-open", on); measure(); };
    /* the strip of screen where a passage reads: under the pinned video, tabs (and find row while open), above the capsule */
    const band = () => {
      const sc = scroller();
      if (!sc) return null;
      const r = sc === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : sc.getBoundingClientRect();
      if (wide()) return { sc, top: r.top, bottom: r.bottom };
      const cap = document.querySelector(".sg-cap");
      const cr = cap && cap.getBoundingClientRect();
      const bottom = Math.min(r.bottom, window.innerHeight, cr && cr.height && cr.top > r.top ? cr.top : Infinity);
      return { sc, top: r.top + st.stick + st.tabs + (finding() ? st.tools : 0), bottom };
    };
    const seen = (row) => {
      const b = band();
      if (!b || !row.getClientRects().length) return false;
      const r = row.getBoundingClientRect();
      return r.bottom > b.top + 4 && r.top < b.bottom - 4;
    };
    const reveal = (row, o = {}) => {
      if (row && row.closest(".hearing-early:not([data-open])")) openEarly();
      const b = band();
      if (!b || !row || !row.getClientRects().length) return;
      const r = row.getBoundingClientRect();
      const room = Math.max(0, b.bottom - b.top - r.height);
      const delta = r.top - b.top - Math.min(room / 3, 120);
      b.sc.scrollTo({ top: b.sc.scrollTop + delta, behavior: o.smooth && !reduced() ? "smooth" : "auto" });
    };
    const measure = () => {
      const stick = el(".hearing-stick"), tools = el(".hearing-tools"), tabs = el(".hearing-ytabs");
      const phone = !wide();
      st.stick = 0;
      if (stick && phone) {
        st.stick = getComputedStyle(stick).position === "sticky"
          ? stick.getBoundingClientRect().height : parseFloat(getComputedStyle(stick).paddingTop);
      }
      st.tabs = tabs && phone ? tabs.getBoundingClientRect().height : 0;
      st.tools = tools ? tools.getBoundingClientRect().height : 0;
      const page = el(".hearing-page");
      if (page) { page.style.setProperty("--hearing-stick", `${Math.round(st.stick)}px`); page.style.setProperty("--hearing-tabs", `${Math.round(st.tabs)}px`); }
    };
    let ro = null;
    try { ro = new ResizeObserver(() => measure()); } catch (e) { ro = null; }
    const observe = () => { if (!ro) return; ro.disconnect(); const s = el(".hearing-stick"); if (s) ro.observe(s); const tools = el(".hearing-tools"); if (tools) ro.observe(tools); const tabs = el(".hearing-ytabs"); if (tabs) ro.observe(tabs); };

    /* ---------- find ---------- */
    const marked = new Map();
    /* one passage's words as shown: its find hits and the tapped word */
    const paintText = (idx) => {
      const s = v.segs.find((x) => x.idx === idx), row = rowEl(idx);
      const x = row && row.querySelector(".hearing-seg-x");
      if (s && x) x.innerHTML = L.segHtml(s, marked.get(idx) || [], wordOf(idx));
    };
    const runFind = (jump) => {
      const q = st.q.trim().toLowerCase();
      const was = [...marked.keys()];
      marked.clear();
      for (const idx of was) paintText(idx);
      st.hits = [];
      if (q.length >= 2) {
        openEarly();
        for (const s of v.segs) {
          const lower = L.segPlain(s).toLowerCase();
          const at = [];
          let i = 0, k;
          while ((k = lower.indexOf(q, i)) !== -1) { at.push(k); i = k + q.length; }
          if (!at.length) continue;
          at.forEach((p, j) => st.hits.push({ idx: s.idx, j }));
          markRow(s, at, q.length);
        }
      }
      if (!st.hits.length) st.hit = -1;
      else if (jump || st.hit < 0 || st.hit >= st.hits.length) {
        const from = Math.max(0, activeIdx());
        const k = st.hits.findIndex((x) => x.idx >= from);
        st.hit = jump ? 0 : k < 0 ? 0 : k;
      }
      paintHit(jump);
    };
    const markRow = (s, at, len) => {
      marked.set(s.idx, at.map((p, j) => [p, p + len, j]));
      paintText(s.idx);
    };
    const paintHit = (scroll) => {
      root.querySelectorAll(".hearing-hit[data-on]").forEach((m) => m.removeAttribute("data-on"));
      const out = el(".hearing-find-n");
      const q = st.q.trim();
      if (out) out.textContent = q.length < 2 ? "" : st.hits.length ? `${st.hit + 1} of ${st.hits.length}` : "No match";
      const page = el(".hearing-page");
      if (page) page.toggleAttribute("data-finding", q.length >= 2);
      if (st.hit < 0) return;
      const h = st.hits[st.hit];
      const row = rowOf(h.idx);
      /* a hit the tapped word cuts through is drawn in pieces; each piece is the hit */
      if (row) row.querySelectorAll(`.hearing-hit[data-n="${h.j}"]`).forEach((mk) => mk.setAttribute("data-on", ""));
      if (scroll && row) reveal(row, { smooth: false });
    };
    const stepHit = (d) => {
      if (!st.hits.length) return;
      st.hit = (st.hit + d + st.hits.length) % st.hits.length;
      paintHit(true);
    };

    /* ---------- tabs ---------- */
    const setTrack = (on) => { st.track = on; root.querySelectorAll('[data-hearing-act="follow"]').forEach((b) => b.setAttribute("aria-pressed", String(on))); };
    /* phone: a tab opens with its top under the pinned tabs when the page has scrolled past it; a pill always brings
       the tabs up under the video */
    const tabTop = (always) => {
      if (wide()) return;
      const sc = pageSc(), tabs = el(".hearing-ytabs"), pane = el(`[data-pane="${st.tab}"]`);
      if (!sc || !tabs || !pane) return;
      const b = band();
      const r = pane.getBoundingClientRect();
      if (always || r.top < b.top) sc.scrollTo({ top: Math.max(0, sc.scrollTop + r.top - b.top), behavior: "auto" });
    };
    const setTab = (tab) => {
      if (!TABS.some((x) => x.value === tab)) return;
      if (!el(`#hearing-t-${tab}`)) return;
      st.tab = tab;
      if (tab !== "transcript") st.info = tab;
      /* the tab rides in the link without a new history entry or a re-render, so a reload or a copied link keeps it */
      try {
        const [path, qs] = String(location.hash || "").split("?");
        const p = new URLSearchParams(qs || "");
        if (tab === "transcript") p.delete("tab"); else p.set("tab", tab);
        const next = `${path}${p.toString() ? `?${p.toString()}` : ""}`;
        if (next !== location.hash && history.replaceState) history.replaceState(history.state, "", next);
      } catch (e) { /* no history API here */ }
      const page = el(".hearing-page");
      if (page) { page.setAttribute("data-tab", tab); page.setAttribute("data-info", st.info || ""); }
      const cur = curTab();
      root.querySelectorAll(".hearing-ytab").forEach((b) => { const on = b.getAttribute("data-hearing-goto") === cur; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
      measure();
    };

    /* ---------- a tapped word ----------
       No span per word: the click point resolves to a character (caretPositionFromPoint, or caretRangeFromPoint in
       WebKit), the character to its word over the passage's shown text, and only then is the one tapped word wrapped.
       A keyboard click (detail 0) and a point beside the words (the caret snaps to the nearest one) stay passage taps. */
    const caretAt = (x, y) => {
      try {
        if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p ? { node: p.offsetNode, off: p.offset } : null; }
        if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); return r ? { node: r.startContainer, off: r.startOffset } : null; }
      } catch (e) { /* no caret API */ }
      return null;
    };
    /* the DOM range over characters [a, b) of a passage's shown text */
    const textRange = (box, a, b) => {
      const tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      const r = document.createRange();
      let base = 0, n, start = false;
      while ((n = tw.nextNode())) {
        const len = n.nodeValue.length;
        if (!start && a < base + len) { r.setStart(n, a - base); start = true; }
        if (start && b <= base + len) { r.setEnd(n, b - base); return r; }
        base += len;
      }
      return null;
    };
    const wordHit = (row, e) => {
      if (!e || !e.detail || e.clientX == null) return null;
      const box = row.querySelector(".hearing-seg-x");
      if (!box || !box.contains(e.target)) return null;
      const c = caretAt(e.clientX, e.clientY);
      if (!c || !c.node || c.node.nodeType !== 3 || !box.contains(c.node)) return null;
      const tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      let base = 0, n;
      while ((n = tw.nextNode()) && n !== c.node) base += n.nodeValue.length;
      if (n !== c.node) return null;
      const s = v.segs.find((x) => x.idx === +row.getAttribute("data-idx"));
      if (!s) return null;
      const at = base + c.off, words = L.segWords(s);
      let w = words.findIndex((r) => at >= r.a && at < r.b);
      if (w < 0) w = words.findIndex((r) => at === r.b);
      if (w < 0) return null;
      /* the point must be on the word itself, not in the margin the caret snapped from */
      const rg = textRange(box, words[w].a, words[w].b);
      const on = rg && [...rg.getClientRects()].some((r) => e.clientX >= r.left - 2 && e.clientX <= r.right + 2 && e.clientY >= r.top - 2 && e.clientY <= r.bottom + 2);
      return on ? { s, w } : null;
    };
    /* the citation rides in the link without a new history entry (as the tab does): ?t=<second>&w=<word> */
    const setQuery = (patch) => {
      try {
        const [path, qs] = String(location.hash || "").split("?");
        const p = new URLSearchParams(qs || "");
        for (const k of Object.keys(patch)) { if (patch[k] == null) p.delete(k); else p.set(k, String(patch[k])); }
        const next = `${path}${p.toString() ? `?${p.toString()}` : ""}`;
        if (next !== location.hash && history.replaceState) history.replaceState(history.state, "", next);
      } catch (e) { /* no history API here */ }
    };
    const jumpWord = (row, s, w) => {
      const rec = wordRec(s, w);
      if (!rec) return;
      /* the reader's line stays where it was: whatever moves above it is paid back in scroll */
      const sc = scroller();
      const top0 = row.getBoundingClientRect().top;
      const prevW = st.word && st.word.idx;
      st.word = rec;
      if (prevW != null && prevW !== s.idx) paintText(prevW);
      paintText(s.idx);
      /* the citation moves to this word: the passage carries the ink rule, the link its second and word */
      if (st.cite != null && st.cite !== s.idx) { const old = rowOf(st.cite); if (old) old.removeAttribute("data-cite"); }
      st.cite = s.idx;
      row.setAttribute("data-cite", "");
      st.citeT = Math.floor(rec.ms / 1000);
      st.citeW = w;
      const box = el("[data-hearing-ahead]");
      if (box) box.remove();
      setQuery({ t: st.citeT, w });
      buzz("selection");
      seek(rec.ms, { reveal: false });
      const d = row.getBoundingClientRect().top - top0;
      if (sc && Math.abs(d) >= 1) sc.scrollTop += d;
    };

    /* ---------- clicks ---------- */
    offs.push(on(document, "click", (e) => {
      const tEl = e.target;
      if (!tEl || !tEl.closest) return;
      const rsk = tEl.closest("[data-recap-seek]");
      if (rsk && root.contains(rsk)) {
        e.preventDefault();
        const ms = Math.max(0, Number(rsk.getAttribute("data-recap-seek")) || 0);
        const segAttr = rsk.getAttribute("data-recap-seg");
        root.querySelectorAll("[data-recap-active]").forEach((el0) => el0.removeAttribute("data-recap-active"));
        rsk.setAttribute("data-recap-active", "true");
        buzz("selection");
        seek(ms, { play: true, reveal: true });
        let targetIdx = segAttr != null && segAttr !== "" ? Number(segAttr) : activeIdx();
        if (!Number.isFinite(targetIdx) || targetIdx < 0) targetIdx = activeIdx();
        if (targetIdx >= 0) {
          if (st.cite != null && st.cite !== targetIdx) { const old = rowOf(st.cite); if (old) old.removeAttribute("data-cite"); }
          st.cite = targetIdx;
          const row = rowOf(targetIdx);
          if (row) { row.setAttribute("data-cite", ""); reveal(row, { smooth: true }); }
        }
        const stick = el(".hearing-stick");
        if (stick) {
          const r = stick.getBoundingClientRect();
          if (r.top < 0 || r.bottom > window.innerHeight) stick.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        return;
      }
      const rcp = tEl.closest("[data-cv-recap-copy]");
      if (rcp && root.contains(rcp)) {
        e.preventDefault();
        const CV = SG.lane && SG.lane.coverage;
        const txt = CV && st.recap ? CV.formatRecapText(v.h, st.recap) : "";
        if (txt) {
          buzz("selection");
          copyText(txt).then(
            () => ui.toast && ui.toast("Recap copied", { icon: "check", from: rcp }),
            () => ui.toast && ui.toast("Copy is blocked here", { icon: "copy", from: rcp })
          );
        }
        return;
      }
      const rtg = tEl.closest("[data-cv-recap-toggle]");
      if (rtg && root.contains(rtg)) {
        e.preventDefault();
        st.recapCollapsed = !st.recapCollapsed;
        const card = el("[data-cv-recap-card]");
        const body = el("#cv-recap-body");
        if (card) card.setAttribute("data-collapsed", String(st.recapCollapsed));
        if (body) body.hidden = st.recapCollapsed;
        rtg.setAttribute("aria-expanded", String(!st.recapCollapsed));
        rtg.setAttribute("aria-label", st.recapCollapsed ? "Expand meeting recap" : "Collapse meeting recap");
        return;
      }
      const rmr = tEl.closest("[data-cv-recap-more]");
      if (rmr && root.contains(rmr)) {
        e.preventDefault();
        const beforeTop = rmr.getBoundingClientRect().top;
        st.recapExpanded = !st.recapExpanded;
        const card = el("[data-cv-recap-card]");
        let firstRevealed = null;
        if (card) {
          card.setAttribute("data-expanded", String(st.recapExpanded));
          card.querySelectorAll(".cv-recap-item[data-recap-extra]").forEach((li) => {
            if (!firstRevealed) firstRevealed = li;
            li.hidden = !st.recapExpanded;
          });
        }
        const hiddenCount = Number(rmr.getAttribute("data-hidden-count")) || 0;
        rmr.setAttribute("aria-expanded", String(st.recapExpanded));
        const lbl = rmr.querySelector("[data-cv-recap-more-label]");
        const CV = SG.lane && SG.lane.coverage;
        if (lbl) {
          lbl.textContent = CV && CV.recapMoreLabel
            ? CV.recapMoreLabel(st.recapExpanded, hiddenCount)
            : (st.recapExpanded ? "Show fewer takeaways" : `Show ${hiddenCount} more takeaways`);
        }
        if (!st.recapExpanded) {
          const afterTop = rmr.getBoundingClientRect().top;
          if (Math.abs(afterTop - beforeTop) > 1) {
            window.scrollBy(0, afterTop - beforeTop);
          }
          const rect = rmr.getBoundingClientRect();
          const minTop = Math.max(0, st.stick || 0);
          if (rect.top < minTop || rect.bottom > window.innerHeight) {
            rmr.scrollIntoView({ block: "center", behavior: "instant" });
          }
        } else if (e.detail === 0 && firstRevealed) {
          firstRevealed.setAttribute("tabindex", "-1");
          firstRevealed.focus({ preventScroll: true });
        }
        return;
      }
      const sk = tEl.closest("[data-hearing-seek]");
      if (sk && root.contains(sk)) { e.preventDefault(); seek(+sk.getAttribute("data-hearing-seek"), { play: !sk.classList.contains("hearing-still") }); if (!wide() && st.tab !== "transcript" && !sk.classList.contains("hearing-still")) { setTab("transcript"); const row = rowOf(activeIdx()); if (row) reveal(row); } return; }
      const a = tEl.closest("[data-hearing-act]");
      if (!a || !root.contains(a)) {
        /* a tap on a passage (not on its links or buttons, not ending a text selection) moves the playhead there;
           a tap on one of its words moves it to that word's estimated time */
        const row = tEl.closest(".hearing-seg");
        if (!v.videoPending && row && root.contains(row) && !tEl.closest("a, button, input")) {
          let sel = "";
          try { sel = String(window.getSelection ? window.getSelection() : ""); } catch (x) { sel = ""; }
          if (sel) return;
          const w = wordHit(row, e);
          if (w) jumpWord(row, w.s, w.w);
          else { buzz("selection"); seek(+row.getAttribute("data-start"), { reveal: false }); }
        }
        return;
      }
      e.preventDefault();
      const act = a.getAttribute("data-hearing-act");
      if (act === "ics") {
        buzz("selection");
        downloadHearingIcs(v.h, v.posted);
        if (ui.toast) ui.toast("Added to calendar", { icon: "calendar", from: a });
        return;
      }
      if (act === "room") { buzz("selection"); setRoom(!st.room); return; }
      if (act === "cm-follow") {
        const ref = a.getAttribute("data-ref"), was = db(() => SG.db.followLevel(ref), null);
        buzz("selection");
        db(() => SG.db.follow(ref, was === "All" || was === "Major" ? "Off" : "All"), null);
        return;
      }
      if (act === "room-follow") {
        const ref = a.getAttribute("data-ref"), was = db(() => SG.db.followLevel(ref), null);
        buzz("selection");
        db(() => SG.db.follow(ref, was === "All" || was === "Major" ? "Off" : "All"), null);
        return;
      }
      if (act === "room-copy") {
        buzz("selection");
        copyText(roomSummary()).then(() => ui.toast("Room summary copied", { icon: "copy", from: a }), () => ui.toast("Copy is blocked here", { icon: "copy", from: a }));
        return;
      }
      if (act === "room-mark") {
        const all = roomBills(), ct = roomCount(all, roomCmx(all)), key = a.getAttribute("data-key");
        if (!ct || !key) return;
        const mk = ct.M.marks[ct.tab].get(key);
        buzz("selection");
        SG.lane.count.setMark(ct.M, key, ct.tab, SG.lane.count.next(mk && mk.pos));
        return;
      }
      if (act === "toggle") { if (st.playing) pause(); else play(); }
      else if (act === "latest") { const m = v.moments[v.moments.length - 1]; if (m) seek(m.start_ms, { play: true }); }
      else if (act === "skip") { const m = nextClip(st.pos); if (m) seek(m.start_ms, { play: true }); }
      else if (act === "find") {
        /* the search in the sticky tab row: open the transcript, pin its find row under the tabs, and focus it */
        if (st.tab !== "transcript") setTab("transcript");
        setFinding(true);
        const f = el("[data-hearing-find]");
        if (f) { try { f.focus({ preventScroll: true }); } catch (x) { f.focus(); } }
        const tx = el(".hearing-tx"), b = band();
        if (tx && b && !wide() && tx.getBoundingClientRect().top > b.top) b.sc.scrollTo({ top: b.sc.scrollTop + tx.getBoundingClientRect().top - (b.top - st.tools), behavior: reduced() ? "auto" : "smooth" });
      }
      else if (act === "follow") { setTrack(!st.track); if (st.track) { const row = rowOf(st.active); if (row) reveal(row, { smooth: true }); } }
      else if (act === "prev") { buzz("selection"); stepHit(-1); }
      else if (act === "next") { buzz("selection"); stepHit(1); }
      else if (act === "early") { buzz("selection"); openEarly(); const f = el(".hearing-tx-early .hearing-seg"); if (f && !wide()) reveal(f, { smooth: true }); }
      else if (act === "tail") { if (!allIn()) { stopPump(); paintMore(Infinity); afterAll(); } const b = band(); const rows = root.querySelectorAll(".hearing-seg"); const lastRow = rows[rows.length - 1]; if (b && lastRow) reveal(lastRow, { smooth: true }); }
      else if (act === "jump-cite") { const row = rowOf(st.cite); if (row) { seek(+row.getAttribute("data-start"), { play: false, reveal: false }); reveal(row, { smooth: true }); } }
    }));
    offs.push(SG.on("seg", (e) => { if (e && e.name === "hearing-tab") setTab(e.value); }));
    /* the room sheet follows the reader's own follows and count marks, made here or anywhere else */
    offs.push(SG.on("follows", () => {
      roomRepaint();
      const b = el('[data-hearing-act="cm-follow"]');
      if (!b || st.room) return;
      const had = document.activeElement === b;
      b.outerHTML = v.status === "upcoming" ? upFollowBtn() : cmPill();
      if (had) { const f = el('[data-hearing-act="cm-follow"]'); if (f) f.focus({ preventScroll: true }); }
    }));
    offs.push(SG.on("count:change", () => roomRepaint()));
    /* W106K-A: fresh exhibits from the platform join the page in place (the tabs, the Exhibits pill and pane, the upcoming
       page's Exhibits); the video and the transcript are left alone */
    offs.push(SG.on("exhibits", (e) => {
      if (!e || (e.kind === "hearing" && e.key !== id) || !SG.exhibits.live("hearing", id) || st.room || !root.isConnected) return;
      if (v.status === "upcoming") { paint(); return; }
      const have = [...root.querySelectorAll(".hearing-ytab")].map((b) => b.getAttribute("data-hearing-goto")).join(" ");
      if (tabsOn().map((x) => x.value).join(" ") !== have) {
        fixTabs();
        const pg = el(".hearing-page");
        if (pg) { pg.setAttribute("data-tab", st.tab); pg.setAttribute("data-info", st.info || ""); }
        swap(".hearing-ytabs", tabsHtml());
        refill(el(".hearing-y-panes"), panesHtml());
        observe(); measure();
      } else {
        const pane = el('[data-pane="exhibits"]');
        if (pane) refill(pane, exhibitsHtml());
      }
      swap(".hearing-acts", actsHtml());
    }));
    if (SG.exhibits && SG.exhibits.loadHearing) SG.exhibits.loadHearing(id);
    /* Escape leaves the room sheet for the full page, and standard video shortcuts (Space, J/K/L, Left/Right, M) drive playback */
    offs.push(on(document, "keydown", (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t && t.closest && t.closest("input, textarea, select, [contenteditable], dialog, [role='dialog']")) return;
      if (document.querySelector("dialog[open], [aria-modal='true']")) return;
      if (st.room && e.key === "Escape") {
        e.preventDefault();
        setRoom(false);
        return;
      }
      if (st.room || v.status === "upcoming" || v.videoPending) return;
      const k = e.key;
      if (k === " " || k === "k" || k === "K") {
        if (k === " " && t && t.closest && t.closest("button, a, [role='tab'], [role='slider']")) return;
        e.preventDefault();
        if (st.playing) pause(); else play();
      } else if (k === "j" || k === "J") {
        e.preventDefault();
        seek(st.pos - 10000);
      } else if (k === "l" || k === "L") {
        e.preventDefault();
        seek(st.pos + 10000);
      } else if (k === "ArrowLeft" || k === "ArrowRight") {
        if (t && t.closest && t.closest(".hearing-ytab, .hearing-bar, [role='tablist'], [role='slider']")) return;
        e.preventDefault();
        seek(st.pos + (k === "ArrowRight" ? 5000 : -5000));
      } else if (k === "m" || k === "M") {
        if (!video) return;
        e.preventDefault();
        video.muted = !video.muted;
        if (ui.toast) ui.toast(video.muted ? "Muted" : "Sound on", { icon: video.muted ? "mute" : "sound" });
      }
    }));
    offs.push(on(root, "click", (e) => {
      const scBtn = e.target && e.target.closest && e.target.closest("[data-hearing-scroll]");
      if (!scBtn) return;
      e.preventDefault();
      const targetEl = document.getElementById(scBtn.getAttribute("data-hearing-scroll"));
      if (targetEl) targetEl.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
    }));
    /* the tabs and the Exhibits pill: each opens its tab and rides in the link as ?tab= */
    offs.push(on(root, "click", (e) => {
      const j = e.target && e.target.closest && e.target.closest("[data-hearing-goto]");
      if (!j) return;
      e.preventDefault();
      const to = j.getAttribute("data-hearing-goto");
      if (!TABS.some((x) => x.value === to)) return;
      setTab(to);
      tabTop(!j.classList.contains("hearing-ytab"));
    }));
    /* arrow keys walk the tabs (the ARIA tabs pattern); on the wide page the transcript has its own column */
    offs.push(on(root, "keydown", (e) => {
      const t = e.target && e.target.closest && e.target.closest(".hearing-ytab");
      if (!t || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const all = [...root.querySelectorAll(".hearing-ytab")].filter((b) => b.offsetParent !== null);
      const i = all.indexOf(t);
      if (i < 0) return;
      e.preventDefault();
      const n = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
      const b = all[n];
      setTab(b.getAttribute("data-hearing-goto"));
      tabTop(false);
      b.focus();
    }));
    /* a speaker row opens to that person's three longest passages */
    offs.push(on(root, "click", (e) => {
      const b = e.target && e.target.closest && e.target.closest("[data-hearing-spk-tg]");
      if (!b) return;
      const x = b.parentElement && b.parentElement.querySelector(".hearing-spk-x");
      const open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(open));
      if (x) x.hidden = !open;
    }));
    /* a phone shows the first speakers, then one button for the rest */
    offs.push(on(root, "click", (e) => {
      const b = e.target && e.target.closest && e.target.closest("[data-hearing-allspk]");
      if (!b) return;
      const w = b.closest(".hearing-pane");
      if (w) w.setAttribute("data-all", "");
    }));
    /* scrolling the transcript by hand stops it following the video */
    /* on a phone the transcript is the page, so any drag of it counts; on the wide page only a drag in its column */
    const handScroll = (e) => {
      if (!st.track || !st.playing || !e.target || !e.target.closest) return;
      if (wide() ? e.target.closest(".hearing-tx-scroll") : !e.target.closest(".hearing-stick, .hearing-acts")) setTrack(false);
    };
    offs.push(on(root, "wheel", handScroll, { passive: true }));
    offs.push(on(root, "touchmove", handScroll, { passive: true }));

    /* ---------- the clock ---------- */
    const key = (x) => [x.status, x.segs.length, x.moments.length, x.chapters.length, x.stills.length].join("|");
    offs.push(SG.on("tick", (e) => {
      const nv = db(() => L.view(id), null);
      if (!nv) return;
      const back = e && e.prev != null && e.now < e.prev;
      if (back || nv.status !== v.status) { const keepQ = st.q; v = nv; if (back) { st.landed.clear(); st.cite = null; initPos(); } else if (st.follow || st.pos > v.edge) st.pos = v.edge; st.q = keepQ; paint(); observe(); return; }
      if (v.status === "upcoming") return;
      const before = key(v);
      const old = v;
      v = nv;
      if (st.follow) st.pos = v.edge;
      if (st.room) { roomTick(); return; }
      if (key(v) !== before) grow(old);
      /* the slider stays the same element: replacing it on every tick dropped keyboard focus and broke a drag.
         Only the clip and vote marks repaint; syncStage moves the head and the aria values */
      const bar = el(".hearing-bar");
      if (bar) {
        const box = document.createElement("div");
        box.innerHTML = ui.hearingBar(L.bar(v, st.pos));
        const tr = bar.querySelector(".hearing-bar-track"), ntr = box.querySelector(".hearing-bar-track");
        if (tr && ntr && tr.innerHTML !== ntr.innerHTML) tr.innerHTML = ntr.innerHTML;
      }
      const now = el(".hearing-now-w");
      if (now) { const html = ui.hearingNow(L.nowOf(v)); if (now.innerHTML !== html) now.innerHTML = html; }
      syncStage();
      if (cu) cu.tick();
    }));

    /* rebuild a block without dropping keyboard focus: the same control in the new markup takes focus back */
    const focusKey = (node) => {
      const a = document.activeElement;
      if (!a || !node || !node.contains(a) || !a.getAttribute) return null;
      const act = a.getAttribute("data-hearing-act"), seek = a.getAttribute("data-hearing-seek"), cls = a.classList && a.classList[0];
      if (act) return `[data-hearing-act="${act}"]`;
      if (seek != null && cls) return `.${cls}[data-hearing-seek="${seek}"]`;
      return null;
    };
    const refocus = (node, k) => {
      const f = k && node && (node.matches(k) ? node : node.querySelector(k));
      if (f) f.focus({ preventScroll: true });
    };
    const swap = (sel, html) => {
      const node = el(sel);
      if (!node) return false;
      const k = focusKey(node);
      node.outerHTML = html;
      refocus(el(sel), k);
      return true;
    };
    const refill = (node, html) => {
      if (!node) return;
      const k = focusKey(node);
      node.innerHTML = html;
      refocus(node, k);
    };

    /* new passages append at the end; speakers, chapters and stills repaint when they change */
    const grow = (old) => {
      const list = el(".hearing-tx-l");
      const sc = el(".hearing-tx-scroll");
      const pinned = wide() && sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 32;
      if (list) {
        const have = new Set(old.segs.map((s) => s.idx));
        const add = v.segs.filter((s) => !have.has(s.idx));
        if (add.length) {
          const q = el(".hearing-tx-scroll > .hearing-quiet");
          if (q) q.remove();
          /* while the first paint is still filling in, the batches pick the new passages up themselves */
          if (!pumpRaf) { list.insertAdjacentHTML("beforeend", add.map(segRow).join("")); st.upto = v.segs.length - st.cut; }
          placeRolls();
          if (st.q) runFind(false);
          /* the citation's passage finishing on the replay: offer the jump */
          const box = el("[data-hearing-ahead]");
          if (box && !ahead()) {
            const c = citeSeg();
            if (c) { st.cite = c.idx; const row = rowOf(c.idx); if (row) row.setAttribute("data-cite", ""); box.innerHTML = `<p${tag(c.src, v.t0Src)}><b>Now here.</b> The passage at ${esc(timeLabel(c.start_ms))} has finished.</p>${ui.button("Jump to it", { kind: "secondary", size: "s", attrs: `data-hearing-act="jump-cite"` })}`; }
          }
        }
      }
      { const th = tailHtml(); if (!swap(".hearing-tail", th) && th) { const sc2 = el(".hearing-tx-scroll"); if (sc2) sc2.insertAdjacentHTML("afterend", th); } }
      if (pinned && sc) sc.scrollTop = sc.scrollHeight;
      /* a tab the record could not fill before (the first speaker, the first vote) joins the row */
      const tabKey = tabsOn().map((x) => x.value).join(" ");
      if (tabKey !== [...root.querySelectorAll(".hearing-ytab")].map((b) => b.getAttribute("data-hearing-goto")).join(" ")) {
        fixTabs();
        const pg = el(".hearing-page");
        if (pg) { pg.setAttribute("data-tab", st.tab); pg.setAttribute("data-info", st.info || ""); }
        swap(".hearing-ytabs", tabsHtml());
        refill(el(".hearing-y-panes"), panesHtml());
        observe(); measure();
      } else if (old.moments.length !== v.moments.length) {
        const sp = el('[data-pane="speakers"]');
        if (sp) { const all = sp.hasAttribute("data-all"); refill(sp, speakersHtml() + allSpkHtml()); sp.toggleAttribute("data-all", all); }
      }
      if (old.moments.length !== v.moments.length) {
        const jumpOld = el(".hearing-jump");
        const latest = v.moments[v.moments.length - 1];
        if (latest) {
          const html = L.jumpHtml(latest);
          if (jumpOld) swap(".hearing-jump", html); else { const foot = el(".hearing-stage-foot"); if (foot) foot.insertAdjacentHTML("beforeend", html); }
        }
      }
      if (old.chapters.length !== v.chapters.length || old.stills.length !== v.stills.length) {
        const known = new Set(old.chapters.map((c) => c.id));
        for (const c of v.chapters) if (!known.has(c.id)) st.landed.add(c.id);
        if (tabKey === [...root.querySelectorAll(".hearing-ytab")].map((b) => b.getAttribute("data-hearing-goto")).join(" ")) refill(el('[data-pane="chapters"]'), chaptersHtml());
      }
      const also = el(".hearing-also");
      const ah = alsoHtml();
      if (also) { if (ah) also.outerHTML = ah; else also.remove(); }
      else if (ah) { const nw = el(".hearing-now-w"); if (nw) nw.insertAdjacentHTML("afterend", ah); }
      if (cu) cu.grow();
    };

    /* ---------- the recorded roll call beside the machine one (OWN-E37) ----------
       at a vote, the speech recognition hears the clerk's roll ("Letting love", "Tuck"); the names that count
       are the vote record's. Each vote on record in this room gets one block right after the passage that
       announces it, so no recognised name stands alone at the vote. */
    const POSN = [["yes", "Yes"], ["no", "No"], ["excused", "Excused"], ["present", "Present"], ["not_voting", "Not voting"]];
    const rollHtml = (vid) => {
      const vt = db(() => SG.db.vote(vid), null);
      const mem = (vt && vt.members) || [];
      if (!mem.length) return "";
      const last = mem.map((x) => x.last_name || x.name);
      const nameOf = (x) => (last.filter((n) => n === (x.last_name || x.name)).length > 1 ? x.name : x.last_name || x.name);
      const groups = POSN.map(([k, label]) => [label, mem.filter((x) => x.pos === k).map(nameOf).sort((a, b) => a.localeCompare(b))]).filter((g) => g[1].length);
      const who = vt.chamber === "S" ? "senators" : vt.chamber === "H" ? "representatives" : "members";
      return `<li class="hearing-roll" data-roll="${esc(vid)}"${tag(vt.src)}><p class="hearing-roll-h"${tag(vt.src)}>How ${who} voted</p>` +
        groups.map(([label, names]) => `<p class="hearing-roll-g"${tag(vt.src)}><b>${esc(label)}\u00a0${names.length}</b> ${esc(names.join(", "))}</p>`).join("") +
        (vt.route && allow(vt.route) ? ui.button("Open vote", { kind: "quiet", size: "s", icon: "chev-r", href: vt.route }) : "") + `</li>`;
    };
    const placeRolls = () => {
      const list = el(".hearing-tx-l");
      /* a roll goes after the passage that announces it, so it waits for every passage to be in the page */
      if (!list || v.t0 == null || !allIn()) return;
      for (const c of v.chapters) {
        const vid = (c.src || []).find((x) => /^vote:/.test(x));
        if (!vid || c.kind !== "vote" || list.querySelector(`[data-roll="${vid}"]`)) continue;
        /* rule 36: while this vote's landing plays anywhere on screen, its count waits for the head */
        if (ui.landingHeld && ui.landingHeld(vid)) { ui.afterLanding(vid, "head", () => { if (el(".hearing-tx-l")) placeRolls(); }); continue; }
        const rows = [...list.querySelectorAll(".hearing-seg")].filter((r) => +r.getAttribute("data-start") <= c.off);
        const after = rows[rows.length - 1];
        const html = rollHtml(vid);
        if (after && html) after.insertAdjacentHTML("afterend", html);
      }
    };

    /* "Catch me up" (components/catchup.js): the panel, its pick mode and the transcript's For you marks */
    const cu = SG.lane.catchup ? SG.lane.catchup.mount({ root, view: () => v, seek, rowOf, reveal, desk, setTab, timeLabel, activeIdx }) : null;

    /* ---------- first paint ---------- */
    paint(true);
    observe();
    /* load remote chapters from media-api /chapters when available and merge them into the scrubber & chapter strip */
    if (!v.isArchive && v.status !== "upcoming" && MEDIA && UUID.test(id)) {
      fetchChapters(id).then((rawCh) => {
        if (!rawCh.length || !root.isConnected) return;
        const have = new Set(v.chapters.map((c) => Math.floor((c.off || 0) / 10000)));
        const add = normChapters(rawCh, id, v.t0, v.h && v.h.src).filter((c) => !have.has(Math.floor(c.off / 10000)));
        if (!add.length) return;
        v.chapters = v.chapters.concat(add).sort((a, b) => (a.off || 0) - (b.off || 0));
        const bar = el(".hearing-bar");
        if (bar) {
          const box = document.createElement("div");
          box.innerHTML = ui.hearingBar(L.bar(v, st.pos));
          const tr = bar.querySelector(".hearing-bar-track"), ntr = box.querySelector(".hearing-bar-track");
          if (tr && ntr) tr.innerHTML = ntr.innerHTML;
        }
        const existingStrip = el("[data-hearing-ch-strip]");
        const stick = el(".hearing-stick");
        if (existingStrip) existingStrip.outerHTML = chapterStripHtml();
        else if (stick) stick.insertAdjacentHTML("afterend", chapterStripHtml());
        const chPane = el('[data-pane="chapters"]');
        if (chPane) chPane.innerHTML = chaptersHtml();
      });
    }
    /* the router restores the scroll on the next frame; deep-links (&t=&seg=) jump, highlight, seek and attempt autoplay */
    requestAnimationFrame(() => setTimeout(() => {
      measure();
      if (st.cite != null) {
        const row = rowOf(st.cite);
        if (row) {
          row.setAttribute("data-cite", "");
          reveal(row, { smooth: false });
        }
        if (st.deepLink && !v.videoPending && v.status !== "upcoming" && (fullUrl() || clipAt(st.pos))) {
          seek(st.pos, { play: true, reveal: false });
        }
      } else if (st.citeT != null && !wide()) tabTop(true);
      else if (v.status === "live" && wide()) { stopPump(); paintMore(Infinity); afterAll(); const sc = el(".hearing-tx-scroll"); if (sc) sc.scrollTop = sc.scrollHeight; }
      tailState();
    }, 40));
    let tailRaf = 0;
    offs.push(on(document, "scroll", (e) => {
      const t = e.target;
      if (!(t && t.classList && t.classList.contains("hearing-tx-scroll")) && !(t === pageSc() && !wide())) return;
      if (!tailRaf) tailRaf = requestAnimationFrame(() => { tailRaf = 0; tailState(); });
    }, { capture: true, passive: true }));
    /* crossing 720 swaps the layout (and the header between see-through and plain) */
    offs.push(on(window, "resize", () => { if (st.wide != null && !st.room && wide() !== st.wide) { paint(); if (v.status !== "upcoming") observe(); } }, { passive: true }));
    offs.push(SG.on("coverage", () => {
      if (!root.isConnected) return;
      const CV = SG.lane && SG.lane.coverage;
      if (!CV) return;
      if (v.status === "upcoming") {
        const metaSlot = el(`[data-cv-meta-slot="${CSS.escape(v.id)}"]`);
        if (metaSlot) metaSlot.innerHTML = CV.heroMetaHtml(v.h, { bills: roomBills() });
      } else {
        const slot = el("[data-cv-recap-slot]");
        if (slot && !st.recap) {
          const today = SG.time.ymd(SG.clock.now());
          const justEnded = v.status === "done" && v.h && v.h.date === today;
          slot.innerHTML = st.recapLoaded && justEnded && CV.isCovered(v.id) ? CV.recapPendingHtml(v.h) : "";
        }
      }
    }));

    return {
      cleanup() {
        stopTimer();
        st.playing = false;
        if (video) { try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* gone */ } }
        if (ro) ro.disconnect();
        stopPump();
        if (cu) cu.cleanup();
        offs.forEach((f) => { try { f(); } catch (e) { /* already off */ } });
        SG.shell.chrome(null);
      },
    };
  }
})();
