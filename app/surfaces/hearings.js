/* #/hearings: the hearings record, laid out as the B redesign (design/redesign-2026-11-16/hearings/hearings.html).
   Head: kicker of the day, the plain title, a count of finished meetings and their video runtime, inline transcript search and
   the chamber filter (the rail's Full calendar is the one way to the calendar). A sticky jump row (Today, Coming up on
   the phone, Recorded). Today: what is on air (the On air card for a meeting on the platform's live feed, else the live
   card) and today's finished meetings as rows. Recorded: every earlier finished meeting, one row each, grouped by day,
   newest first. While searching transcripts (2+ chars), verbatim matches replace Today and Recorded beside the rail,
   intersected with the active chamber filter and never attributed to a speaker or marked data-quote. Re-paints on the
   clock without disturbing the search input, focus, query or chamber filter. */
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
  const PHONE_DAYS = 2;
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

  SG.surface("hearings", {
    routes: ["/hearings"],
    render(route, root) {
      const L = SG.lane && SG.lane.hearing;
      /* a pushed page: Back in the phone header (history first, else #/watch) */
      if (SG.shell && SG.shell.back) SG.shell.back(can("watch") ? "#/watch" : "#/today");
      if (!L) {
        root.innerHTML = ui.empty({ icon: "hearings", title: "Hearings", body: "The hearings record did not load." });
        return { title: "Hearings", tab: "hearings" };
      }
      const rq = (route && route.query) || {};
      let last = "";
      let lastState = null;
      let lastSearchSig = "";
      let chamber = normChamber(rq.ch);
      let query = typeof rq.q === "string" ? rq.q : "";
      let showAll = false;
      /* W106A: the Session picker Bills and Amendments share; a meeting belongs to the session sitting on its day, else the
         interim after it (SG.sessions.of). "all" or a code, kept in the address as ?session= */
      let session = rq.session ? SG.sessions.code(rq.session) || "all" : "all";
      const sessOf = (h) => SG.sessions.of(h && h.date);
      const srcA = (...xs) => { const ids = ui.ids(...xs); return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui"; };
      const stillsOf = (h) => (db(() => SG.db.stills(h.hearing_id), []) || [])
        .filter((s) => s.file && !s.pre_roll && s.in_session !== false && !/slate|title|seal|exterior/i.test(String(s.kind || "")))
        .sort((a, b) => a.t_ms - b.t_ms);

      const syncUrl = () => {
        if (!/^#\/hearings(?:$|\?)/.test(location.hash)) return;
        const p = new URLSearchParams();
        const q = query.trim();
        if (q) p.set("q", q);
        if (chamber && chamber !== "All") p.set("ch", chamber);
        if (session !== "all") p.set("session", session);
        const qs = p.toString();
        const next = qs ? `#/hearings?${qs}` : "#/hearings";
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
        const liveIds = new Set(live.map((h) => h.hearing_id));
        const all = (db(() => SG.db.hearings({ to: new Date(n).toISOString() }), []) || []);
        const done = all.filter((h) => h.status === "done" || (h.status === "live" && !liveIds.has(h.hearing_id)));
        /* the sessions on record, each with its meetings; a session named in a link with none falls back to All */
        const counts = {};
        done.forEach((h) => { const c = sessOf(h); if (c) counts[c] = (counts[c] || 0) + 1; });
        if (session !== "all" && !counts[session]) session = "all";
        const shown = session === "all" ? done : done.filter((h) => sessOf(h) === session);
        /* a session that is not sitting today has no Today: its record is what Recorded lists */
        const nowIn = session === "all" || sessOf({ date: today }) === session;
        const stills = shown.reduce((k, h) => k + (db(() => SG.db.stills(h.hearing_id), []) || []).length, 0);
        const moments = live.map((h) => (db(() => SG.db.moments({ hearing: h.hearing_id }), []) || []).length).join(",");
        const key = [today, live.map((h) => `${h.hearing_id}@${h.on_air && h.on_air.current ? h.on_air.current.idx : ""}`).join(","), lv.headline || "", all.map((h) => h.status).join(""), stills, moments].join("~");
        return { n, today, live: nowIn ? live : [], liveIds, all, done, shown, counts, nowIn, key: `${key}~${session}` };
      };

      /* one recorded meeting: thumb, time and length, name over chamber and room, chevron; the whole row opens the hearing */
      const row = (h) => {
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
        return `<div class="hrs-row" data-ch="${esc(CH[h.chamber] || "Other")}" data-hid="${esc(h.hearing_id)}"${tile ? "" : " data-bare"}>` +
          `<a class="hrs-row-b" href="${esc(h.route)}">` +
          tile +
          `<span class="hrs-w">${when(h, p, full)}${len ? `<span${srcA(h.src, full.t0 && full.t0.src)}>${esc(len)}</span>` : ""}</span>` +
          `<span class="hrs-n"><b${srcA(h.src)}>${name}</b>${parent ? `<span class="hrs-p"${srcA(h.src)}>${esc(parent)}</span>` : ""}` +
          (status ? `<span class="hrs-p"${srcA(full.t0 && full.t0.src, h.src)}>${status}</span>` : "") + `</span>` +
          `<span class="hrs-tag"${srcA(h.src)}>${esc(CH[h.chamber] || h.chamber_name || "Other")}</span>${ui.icon("chev", "hrs-chev")}</a></div>`;
      };
      /* the time as posted; a posted time in words ("15 min after the House adjourns") gives way to the video's start */
      const when = (h, p, full) => {
        const clockLike = /^\d{1,2}:\d{2}\s?[AP]M$/i.test(String(p.label || ""));
        if (clockLike || !(full.t0 && full.t0.at)) return `<b${srcA(p.src)}>${esc(p.label || "Time not posted")}</b>`;
        return `<b${srcA(full.t0.src, h.src)}>${esc(L.clock(full.t0.at))}</b>`;
      };

      const hitWhen = (h, seg, at, cutStart) => {
        const parts = [];
        if (h && h.date) {
          const dms = Date.parse(SG.time.at(h.date, "12:00:00"));
          if (Number.isFinite(dms)) parts.push(SG.time.date(dms));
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
        return parts.join(" \u00b7 ");
      };

      const runSearch = (q) => {
        const ask = SG.lane && SG.lane.ask;
        if (!ask || typeof ask.said !== "function") return { total: 0, hearings: 0, hits: [], allHits: [], capped: false };
        const r = db(() => ask.said(q, { limit: 0 }), null) || { total: 0, hearings: 0, hits: [] };
        const rawHits = r.hits || [];
        const allHits = rawHits.filter((x) => (chamber === "All" || (CH[(x.hearing || {}).chamber] || "Other") === chamber) &&
          (session === "all" || sessOf(x.hearing) === session));
        const hs = new Set(allHits.map((x) => (x.hearing || {}).hearing_id).filter(Boolean));
        const hits = allHits.slice(0, SEARCH_LIMIT);
        return { total: allHits.length, hearings: hs.size, hits, allHits, capped: allHits.length > hits.length };
      };

      const searchSig = (q, res) =>
        `${q}|${chamber}|${session}|${res.total}|${res.hearings}|${res.allHits.map((x) => (x.seg && x.seg.id) || "").join(",")}`;

      /* verbatim transcript hit: never attributed to a speaker and never marked data-quote */
      const hitRow = (x) => {
        const h = x.hearing || {};
        const seg = x.seg || {};
        const full = L.full(h.hearing_id) || {};
        const t0Src = full.t0 && full.t0.src;
        const chLabel = CH[h.chamber] || h.chamber_name || "Other";
        const roomName = SG.say("room", h.hearing_id || h.id) || `<span${srcA(h.src)}>${esc(h.short || h.title || "Hearing")}</span>`;
        const href = x.route || seg.route || h.route || "#/hearings";
        const snip = snippetHtml(seg.text || "", x.ranges, x.focus);
        const whenStr = hitWhen(h, seg, x.at || seg.at, snip.start);
        const inner = `<div class="hrs-hit-main">` +
          `<div class="hrs-hit-top"><span class="hrs-hit-title">${roomName}</span>` +
          `<span class="hrs-hit-meta"><span class="hrs-tag"${srcA(h.src)}>${esc(chLabel)}</span>` +
          (whenStr ? `<span class="hrs-hit-dot" aria-hidden="true" data-ui>\u00b7</span><time class="hrs-hit-at"${srcA(x.src, seg.src, t0Src, h.src)}>${esc(whenStr)}</time>` : "") +
          `</span></div>` +
          `<p class="hrs-hit-snip"${srcA(x.src, seg.src)}>${snip.html}</p>` +
          `</div>${ui.icon("chev", "hrs-chev")}`;
        return `<div class="hrs-hit" data-ch="${esc(chLabel)}" data-hid="${esc(h.hearing_id || "")}">${linkOr(href, " class=\"hrs-hit-b\"", inner)}</div>`;
      };

      const searchSection = (precomputed) => {
        const q = query.trim();
        const res = precomputed || runSearch(q);
        lastSearchSig = searchSig(q, res);
        const hits = res.hits;
        if (!hits.length) {
          return `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-label="Transcript search results" data-hrs-results>` +
            `<div class="hrs-empty-card">` +
            ui.empty({
              icon: "search",
              title: "No matching lines in recorded transcripts.",
              action: { label: "Clear search", attrs: "data-hrs-clear" },
            }) +
            `</div></section>`;
        }
        const heading = `${res.total} ${res.total === 1 ? "match" : "matches"} across ${res.hearings} ${res.hearings === 1 ? "hearing" : "hearings"}`;
        return `<section class="hrs-sec hrs-srch" id="hrs-srch" aria-labelledby="hrs-srch-h" data-hrs-results>` +
          `<div class="hrs-sec-h"><h2 id="hrs-srch-h"${srcA(res.allHits.map((x) => x.src), res.allHits.map((x) => x.hearing && x.hearing.src))}>${esc(heading)}</h2>` +
          (res.capped ? `<span class="hrs-aside" data-ui>${esc(`Showing first ${hits.length}`)}</span>` : "") +
          `</div><div class="hrs-rows hrs-hits">${hits.map(hitRow).join("")}</div></section>`;
      };

      /* the jump row follows the scroll: the section crossing the upper third of the screen is current */
      let io = null;
      const spy = () => {
        if (io) { io.disconnect(); io = null; }
        if (typeof IntersectionObserver === "undefined") return;
        const links = [...root.querySelectorAll("[data-hrs-jump]")];
        if (!links.length) return;
        io = new IntersectionObserver((es) => es.forEach((e) => {
          if (e.isIntersecting) links.forEach((a) => a.toggleAttribute("aria-current", a.getAttribute("data-hrs-jump") === e.target.id));
        }), { rootMargin: "-30% 0px -60% 0px" });
        links.forEach((a) => { const el = document.getElementById(a.getAttribute("data-hrs-jump")); if (el && a.getClientRects().length) io.observe(el); });
      };

      /* the kicker: the replay's day, then counts only (on air, on video so far) */
      const kicker = (s) => {
        const day = `<span class="pg-kick-n"${srcA(CLOCK)}>${esc(SG.time.date(s.n))}</span>`;
        const air = s.live.length ? `<span class="pg-kick-i"${srcA(s.live.map((h) => h.src))}>${esc(`${s.live.length} on air`)}</span>` : "";
        return day + air;
      };
      const sumHtml = (s) => {
        const videos = s.shown.map((h) => L.full(h.hearing_id)).filter((h) => h && h.video_url);
        const allVideo = videos.length === s.shown.length;
        const ms = videos.reduce((a, h) => a + (h.duration_ms || 0), 0);
        const first = s.shown[0];
        return s.shown.length
          ? `<span class="hrs-sum"${srcA(s.shown.map((h) => h.src))}><b>${esc(`${s.shown.length} ${s.shown.length === 1 ? "meeting" : "meetings"}`)}</b>${allVideo ? " on video" : ""} since ${esc(SG.time.date(Date.parse(SG.time.at(first.date, "12:00:00"))).replace(/^\w+, /, ""))}${ms > 60000 ? ` \u00b7 ${esc(L.lenLabel(ms))} ${allVideo ? "total" : "of video"}` : ""}</span>`
          : "";
      };
      const byline = (s) => {
        const seg = ui.seg(CHAMBERS, chamber, { aria: "Chamber", name: "hrs-ch", attrs: "data-hrs-ch" });
        const sess = Object.keys(s.counts).length ? `<label class="hrs-sess"><span class="vh" data-ui>Session</span>${ui.sessionSelect(s.counts, session, { all: s.done.length, attrs: "data-hrs-sess" })}</label>` : "";
        const searchBar = `<div class="hrs-q-w" data-ui>${ui.icon("search", "hrs-q-i")}` +
          `<input class="hrs-q" type="search" data-hrs-q placeholder="Search what was said across hearings" aria-label="Search hearing transcripts" autocomplete="off" spellcheck="false" value="${esc(query)}">` +
          `<button class="hrs-q-clear" type="button" data-hrs-clear aria-label="Clear search" data-ui${query ? "" : " hidden"}>${ui.icon("x")}</button></div>`;
        return `<div class="hrs-by"><div class="hrs-sum-w" data-hrs-sum-slot>${sumHtml(s)}</div><div class="hrs-tools">${searchBar}<div class="hrs-by-a">${seg}${sess}</div></div></div>`;
      };

      /* the rail: Next, then the rest of the week as posted, then Full calendar */
      const rail = (s) => {
        /* W101A: by day first, so a meeting today with no posted time ("Time not posted") reads before next week's; within
           a day the record's order holds (timed first) */
        const dayOf = (x) => (x.at ? SG.time.ymd(x.at) : (x.hearing || {}).date) || "";
        const next = (db(() => SG.db.next({ hours: 24 * 7 }), []) || []).filter((x) => x.kind === "hearing" && !s.liveIds.has((x.hearing || {}).hearing_id))
          .sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : 0));
        const nx = next[0];
        let body;
        if (nx) {
          const h = nx.hearing || {};
          const sub = [[SG.time.date(nx.at || Date.parse(SG.time.at(h.date, "12:00:00"))), nx.time_text].filter(Boolean).join(", "), nx.time_text ? "" : "Time not posted", h.location || L.place(h.location_record)].filter(Boolean).join(" \u00b7 ");
          const rest = next.slice(1, 12);
          let wk = "", day = "";
          for (const x of rest) {
            const d = x.at ? SG.time.ymd(x.at) : (x.hearing || {}).date;
            if (d && d !== day) { day = d; wk += `<li class="hrs-wk-d"${srcA(CLOCK)}>${esc(SG.time.date(Date.parse(SG.time.at(d, "12:00:00"))))}</li>`; }
            const tt = x.time_text || "Time not posted";
            wk += /^\d{1,2}:\d{2}\s?[AP]M$/i.test(tt)
              ? `<li>${linkOr(x.route || "#/calendar", srcA(x.src), `<time>${esc(tt)}</time><span>${esc(x.title)}</span>`)}</li>`
              : `<li>${linkOr(x.route || "#/calendar", ` class="hrs-wk-txt"${srcA(x.src)}`, `<span>${esc(x.title)}</span><time>${esc(tt)}</time>`)}</li>`;
          }
          body = `<div class="hrs-now"><span class="hrs-now-l" data-ui>Next on the calendar</span>${linkOr(nx.route || "#/calendar", ` class="hrs-nx-t"${srcA(nx.src)}`, esc(nx.title))}<span class="hrs-nx-s"${srcA(nx.src)}>${esc(sub)}</span></div>` +
            (wk ? `<ol class="hrs-wk">${wk}</ol>` : "");
        } else {
          body = `<p class="hrs-quiet"${srcA(CLOCK)}>Nothing else is posted this week.</p>`;
        }
        return `<aside class="hrs-rail" id="hrs-next" aria-label="Coming up"><div class="hrs-card">${body}${can("calendar") ? `<div class="hrs-links">${ui.button("Full calendar", { icon: "calendar", href: "#/calendar" })}</div>` : ""}</div></aside>`;
      };

      const bodyHtml = (s, precomputed) => {
        if (query.trim().length >= MIN_QUERY) {
          return `<div class="hrs-grid hrs-grid--srch">${searchSection(precomputed)}${rail(s)}</div>`;
        }
        lastSearchSig = "";
        const todayDone = s.shown.filter((h) => h.date === s.today).reverse();
        const earlier = s.shown.filter((h) => h.date < s.today).reverse();
        const days = [];
        for (const h of earlier) { const d = days[days.length - 1]; if (d && d.ymd === h.date) d.hs.push(h); else days.push({ ymd: h.date, hs: [h] }); }
        const liveHtml = s.live.length ? `<div class="hrs-air">${s.live.map((h) => (h.on_air ? ui.onAirCard(h) : ui.hearingLive(h))).join("")}</div>` : "";
        const todayRows = todayDone.length ? `<div class="hrs-rows">${todayDone.map(row).join("")}</div>`
          : s.live.length ? "" : `<p class="hrs-quiet"${srcA(CLOCK, s.all.map((h) => h.src))}>No hearing has finished yet today.</p>`;
        const todayHtml = !s.nowIn ? "" : `<section class="hrs-sec hrs-today" id="hrs-today" aria-labelledby="hrs-today-h"><div class="hrs-sec-h"><h2 id="hrs-today-h"${srcA(CLOCK)}>${s.live.length ? "Today" : "Earlier today"}</h2></div>${liveHtml}${todayRows}</section>`;
        const recHtml = days.length
          ? `<section class="hrs-sec hrs-rec" id="hrs-rec" aria-labelledby="hrs-rec-h"><div class="hrs-sec-h"><h2 id="hrs-rec-h">Recorded</h2><span class="hrs-aside"${srcA(earlier.map((h) => h.src))}>${esc(`${earlier.length} ${earlier.length === 1 ? "meeting" : "meetings"}`)}</span></div>` +
            `<div class="hrs-clip"${showAll ? " data-open" : ""}>${days.map((d, i) => `<div class="hrs-grp"${i >= PHONE_DAYS ? " data-cut" : ""}><div class="hrs-grp-h"><h3${srcA(CLOCK)}>${esc(SG.time.date(Date.parse(SG.time.at(d.ymd, "12:00:00"))))}</h3><span${srcA(d.hs.map((h) => h.src))}>${esc(`${d.hs.length} ${d.hs.length === 1 ? "meeting" : "meetings"}`)}</span></div><div class="hrs-rows">${d.hs.map(row).join("")}</div></div>`).join("")}</div>` +
            (days.length > PHONE_DAYS && !showAll ? `<div class="hrs-more">${ui.button(`Show all ${earlier.length}`, { attrs: "data-hrs-more" })}</div>` : "") + `</section>`
          : "";
        /* a past session: its record leads, with no Today and no jump to it */
        if (!s.nowIn) {
          return `<nav class="hrs-jump" aria-label="On this page">${recHtml ? `<a href="#hrs-rec" data-hrs-jump="hrs-rec" aria-current="true">Recorded</a>` : ""}<a class="hrs-ph" href="#hrs-next" data-hrs-jump="hrs-next">Coming up</a></nav>` +
            `<div class="hrs-grid hrs-grid--past">${recHtml}${rail(s)}</div>`;
        }
        return `<nav class="hrs-jump" aria-label="On this page"><a href="#hrs-today" data-hrs-jump="hrs-today" aria-current="true">Today</a><a class="hrs-ph" href="#hrs-next" data-hrs-jump="hrs-next">Coming up</a>${recHtml ? `<a href="#hrs-rec" data-hrs-jump="hrs-rec">Recorded</a>` : ""}</nav>` +
          `<div class="hrs-grid">${todayHtml}${rail(s)}${recHtml}</div>`;
      };

      const applyFilter = () => {
        root.querySelectorAll(".hrs-row").forEach((r) => { r.hidden = chamber !== "All" && r.dataset.ch !== chamber; });
        root.querySelectorAll(".hrs-grp").forEach((g) => { g.hidden = !g.querySelector(".hrs-row:not([hidden])"); });
      };

      const paintBody = (s, precomputed) => {
        const bodyEl = root.querySelector("[data-hrs-body]");
        if (!bodyEl) return;
        bodyEl.innerHTML = bodyHtml(s, precomputed);
        if (query.trim().length < MIN_QUERY) applyFilter();
        spy();
      };

      const paint = (s) => {
        last = s.key;
        lastState = s;
        const bodyEl = root.querySelector("[data-hrs-body]");
        if (!bodyEl) {
          root.innerHTML = ui.page({
            title: "Hearings", wide: true, cls: "hrs-pg",
            kicker: kicker(s), lead: byline(s),
            body: `<div class="hrs-body" data-hrs-body>${bodyHtml(s)}</div>`,
          });
          if (query.trim().length < MIN_QUERY) applyFilter();
          spy();
          return;
        }
        /* replay tick: update dynamic header counts and body in place so the search input keeps focus */
        const kickEl = root.querySelector(".pg-kick");
        if (kickEl) kickEl.innerHTML = kicker(s);
        const sumEl = root.querySelector("[data-hrs-sum-slot]");
        if (sumEl) sumEl.innerHTML = sumHtml(s);
        paintBody(s);
      };

      const updateClearBtn = () => {
        const btn = root.querySelector(".hrs-q-clear");
        if (btn) btn.hidden = !query.length;
      };

      const clearSearch = (focusInput) => {
        query = "";
        const inp = root.querySelector("[data-hrs-q]");
        if (inp) {
          inp.value = "";
          if (focusInput) inp.focus();
        }
        updateClearBtn();
        syncUrl();
        paintBody(lastState || state());
      };

      const onInput = (e) => {
        const inp = e.target.closest("[data-hrs-q]");
        if (!inp || !root.contains(inp)) return;
        query = inp.value;
        updateClearBtn();
        syncUrl();
        paintBody(lastState || state());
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
        const t = e.target.closest("[data-hrs-ch],[data-hrs-more],[data-hrs-jump],[data-hrs-clear]");
        if (!t || !root.contains(t)) return;
        if (t.hasAttribute("data-hrs-clear")) {
          e.preventDefault();
          clearSearch(true);
          return;
        }
        if (t.hasAttribute("data-hrs-jump")) {
          e.preventDefault();
          const el = document.getElementById(t.getAttribute("data-hrs-jump"));
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          root.querySelectorAll("[data-hrs-jump]").forEach((a) => a.toggleAttribute("aria-current", a === t));
          return;
        }
        if (t.hasAttribute("data-hrs-more")) { showAll = true; const c = root.querySelector(".hrs-clip"); if (c) c.setAttribute("data-open", ""); t.closest(".hrs-more").remove(); return; }
        if (t.hasAttribute("data-hrs-ch")) {
          chamber = t.getAttribute("data-val");
          t.parentNode.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
          syncUrl();
          if (query.trim().length >= MIN_QUERY) paintBody(lastState || state());
          else applyFilter();
          return;
        }
      };

      /* W106A: the Session picker redraws the page in place (the count, the rows, the search hits) and keeps focus */
      const onChange = (e) => {
        const t = e.target && e.target.closest ? e.target.closest("[data-hrs-sess]") : null;
        if (!t || !root.contains(t)) return;
        session = t.value === "all" ? "all" : SG.sessions.code(t.value) || "all";
        showAll = false;
        syncUrl();
        const s = state();
        lastState = s;
        last = s.key;
        const sumEl = root.querySelector("[data-hrs-sum-slot]");
        if (sumEl) sumEl.innerHTML = sumHtml(s);
        paintBody(s);
      };
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("input", onInput);
      root.addEventListener("keydown", onKeydown);
      paint(state());
      const off = SG.on("tick", () => {
        const s = state();
        if (s.key !== last) { paint(s); return; }
        const q = query.trim();
        if (q.length >= MIN_QUERY) {
          const res = runSearch(q);
          if (searchSig(q, res) !== lastSearchSig) {
            lastState = s;
            paintBody(s, res);
          }
        }
      });
      return {
        title: "Hearings",
        tab: "hearings",
        cleanup: () => {
          off && off();
          if (io) io.disconnect();
          root.removeEventListener("click", onClick);
          root.removeEventListener("change", onChange);
          root.removeEventListener("input", onInput);
          root.removeEventListener("keydown", onKeydown);
        },
      };
    },
  });
})();
