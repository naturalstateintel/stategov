/* Hearing lane: the hearing page (room video, record bar, a transcript that follows playback, find,
   speakers, chapters), the hearings record and the calendar.
   SG.lane.hearing shapes the records at the clock and keeps the house rules:
   - only finished transcript segments show, never a future or partial one, so a live transcript stops
     at the clock and grows as the replay plays;
   - a segment names its speaker only when a confirmed speaker-ID moment starts on it and has ended;
     every other voice stays unnamed;
   - the room video is local only: each moment clip at its offset, the hearing's stills between them;
   - times are as posted ("15 min after the House adjourns", or no time when none is posted); an end is printed only when the
     record carries it (the last recorded action, never the video's end).
   SG.ui.hearing* draw the parts as HTML strings with data-src on every fact; surfaces/hearing.js,
   hearings.js and calendar.js lay them out and wire playback. */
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
  const msOf = (at) => (typeof at === "number" ? at : SG.time.ms(at));
  const past = (at) => at != null && at !== "" && SG.clock.isPast(at);
  const isoOf = (t) => new Date(msOf(t)).toISOString();
  const CLOCK = "derived:clock-calibration";
  /* typography: a clock time keeps its AM or PM on its line ("5:30 PM"), and a short last word stays with
     the word before it ("is up"), so neither breaks alone */
  const nbClock = (t) => String(t == null ? "" : t).replace(/(\d)[ \u202f]([AP]M)\b/g, "$1\u00a0$2");
  const nbLast = (t) => (SG.ui && SG.ui.keep ? SG.ui.keep(nbClock(t)) : nbClock(t).replace(/ (\S{1,5})$/, "\u00a0$1"));
  /* time spoken reads as a length, never like a clock time: "2 min 48 s". Under half a second rounds to nothing,
     so no speaker reads "0 sec": the row then gives only its clips and passages */
  const dur = (ms) => { const t = Math.round((ms || 0) / 1000); if (t <= 0) return ""; const m = Math.floor(t / 60), r = t % 60; return m ? `${m}\u00a0min${r ? ` ${r}\u00a0sec` : ""}` : `${r}\u00a0sec`; };
  const spkMeta = (...parts) => parts.filter(Boolean).join(", ");
  const durHtml = (ms) => { const d = dur(ms); return d ? `<span class="hearing-spk-n">${esc(d)}</span>` : ""; };
  const pct = (x, total) => `${Math.max(0, Math.min(100, (x / Math.max(1, total)) * 100)).toFixed(3)}%`;

  const lane = (SG.lane = SG.lane || {});
  const L = (lane.hearing = lane.hearing || {});

  /* ---------- clocks and posted times ---------- */
  const fSec = (() => {
    try { return new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", second: "2-digit" }); } catch (e) { return null; }
  })();
  /* FC12 to FC15: a record's at is t0 + offset rounded to the whole second (build_state.py rnd); every label
     rounds the same way, so a time never floors below its record (JBC call to order: 7:58:28 + 1:31.87 = 8:00:00) */
  const rsec = (t) => { const ms = msOf(t); return ms == null || !isFinite(ms) ? ms : Math.round(ms / 1000) * 1000; };
  L.secClock = (t) => nbClock(fSec ? fSec.format(new Date(rsec(t))) : SG.time.clock(rsec(t)));
  /* a subline earns its place only when it says something the title does not ("Quorum Court Meeting"
     under "Pope County Quorum Court" repeats it) */
  L.addsTo = (title, sub) => {
    const STOP = /^(meeting|meetings|agenda|regular|special|for|the|of|and|a|an|on|at|to|in|session|january|february|march|april|may|june|july|august|september|october|november|december|\d+)$/;
    const t = new Set(String(title || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
    const w = String(sub || "").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && !STOP.test(x));
    return w.some((x) => !t.has(x));
  };
  L.clock = (t) => nbClock(SG.time.clock(rsec(t)));
  L.nb = nbClock;
  /* a room as a stranger reads it: "Senate Chamber"; "Room A, MAC" and "OSC" stay out until the record expands them (OWN-E14) */
  L.place = (loc) => (loc && !/\b(MAC|OSC)\b/.test(String(loc)) ? String(loc) : "");
  L.nbLast = nbLast;
  /* rule 58 (r5w2): a calendar title's last word keeps the word before it, and "&" both sides ("House / Revenue & Taxation") */
  const keepLast = (t) => nbClock(String(t == null ? "" : t)).replace(/ (\S+)$/, "\u00a0$1").replace(/ (&|of|and)\u00a0(\S+)$/, "\u00a0$1\u00a0$2");
  /* rule 11: a still's one caption, what it shows and its own time ("Senate floor · 9:11 AM"), from the still record;
     tl prints the time when the record has no caption */
  /* the player caption "<who or what> · <time>" as dot-led bits: a line never ends on the dot (rule 28) */
  L.capHtml = (text) => (String(text || "") ? String(text).split(" · ").map((b) => `<span class="hearing-cb"><i class="hearing-sep" aria-hidden="true"></i>${esc(b)}</span>`).join("") : "");
  /* rule 56: on the room's own page (room given) a still of that room says its time only; the page title names it once */
  L.stillCap = (s, tl, room) => {
    if (!s) return "";
    const t = tl ? tl(s.t_ms) : L.clock(s.at);
    if (room && String(s.cap || "").trim().toLowerCase() === String(room).trim().toLowerCase()) return nbClock(tl ? t : String(s.caption || "").split(" · ").pop() || t);
    return nbClock(s.caption || `${s.cap || "Room"} · ${t}`);
  };
  L.span = (ms) => {
    const m = Math.round(Math.max(0, ms) / 60000);
    return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`;
  };

  /* the posted time exactly as the agenda gives it: a clock time, the agenda's own adjournment wording
     in the data layer's plain form ("15 min after the House adjourns", FC-40), or nothing */
  const CLOCK_RE = /^\d{1,2}:\d{2}\s?(AM|PM)$/i;
  L.posted = (h) => {
    const s = (h && h.scheduled) || {};
    const text = s.text ? String(s.text).trim() : "";
    const src = s.src || [];
    if (!text || /^time not posted$/i.test(text)) return { label: "TBA", full: null, at: null, unknown: true, src };
    if (CLOCK_RE.test(text)) return { label: text, full: null, at: s.at || null, src };
    if (/adjourn/i.test(text)) return { label: (h && h.posted_text) || text, full: null, at: null, src };
    return { label: text, full: null, at: s.at || null, src };
  };

  /* the posted time as a phrase: "Posted 9:00 AM" for a clock time, the agenda's own words otherwise */
  L.postedText = (p) => (p && CLOCK_RE.test(String(p.label || "")) ? `Set for ${p.label}` : upperFirst(String((p && (p.full || p.label)) || "")));

  /* when the room started and ended, as the data layer states it (rule 1: exact or absent, never "about"):
     start_basis "called" is the call to order, shown plain ("Ran 8:00 AM to 8:37 AM");
     "posted" means only the posting is known, shown as the posting, and its end as "Met until 3:09 PM";
     no basis means no start on record (no time shown). start_label, start_exact and
     when_label, when the data layer gives them, win. "Started" and "Ran" both read it, so this page, the list, the calendar and Today agree. */
  L.window = (h) => {
    const t0 = h && h.t0;
    if (!h || (!h.started_at && !h.ended_at && !(t0 && t0.at))) return null;
    if (!h.started_at && !h.ended_at) return null;
    const basis = h.start_basis || (h.called && h.called.at && h.called.confidence === "high" ? "called" : h.posted_text ? "posted" : null);
    const exact = h.start_exact != null ? !!h.start_exact : basis === "called";
    const src = h.start_src && h.start_src.length ? ids(h.start_src, h.src) : ids(t0 && t0.src, h.src);
    const endSrc = h.ended && h.ended.src && h.ended.src.length ? ids(h.ended.src, h.src) : src;
    return {
      about: "", exact, basis, posted: h.posted_text || null, label: h.start_label || null,
      when: h.when_label || null, whenSrc: h.when_src && h.when_src.length ? ids(h.when_src) : null,
      start: h.started_at || null, end: h.ended_at || null,
      /* ended_at is the video's end (ordering, live or done); the meeting's end is data's `ended`, known only
         when it comes at or after the last recorded action */
      endAt: h.ended ? (h.ended.known ? h.ended.at : null) : h.ended_at || null,
      met: h.met_label || null, metSrc: h.met_src && h.met_src.length ? ids(h.met_src) : null,
      src, endSrc,
      ran: { at: h.started_at || null, about: "", src },
    };
  };
  /* the posting as a phrase, one verb with SG.say's upcoming form (OWN-O52): "Set for 3:00 PM", or the agenda's own
     words after it ("Set 15 min after the Senate adjourns") */
  const postedFor = (w) => (w.posted ? (CLOCK_RE.test(String(w.posted)) ? `Set for ${w.posted}` : /^set\b/i.test(String(w.posted)) ? upperFirst(w.posted) : `Set ${String(w.posted).charAt(0).toLowerCase()}${String(w.posted).slice(1)}`) : null);
  const upperFirst = (t) => String(t).charAt(0).toUpperCase() + String(t).slice(1);
  /* "Started 8:57 AM" when the call to order is on record, else the posting, else "TBA" */
  L.startText = (w) => {
    if (!w) return "TBA";
    if (w.exact && w.start) return `Since ${w.label || L.clock(w.start)}`;
    return w.label || postedFor(w) || "TBA";
  };
  /* "Ran 8:00 AM to 8:37 AM" from the call to order; "Met until 3:09 PM" when only the posting is known */
  L.ranText = (w) => {
    if (!w || !w.end) return "";
    if (w.when && !/^Since /.test(w.when)) return /^\d/.test(w.when) ? `Ran ${w.when}` : w.when;
    if (!w.endAt) return w.met ? upperFirst(w.met) : "";
    const end = L.clock(w.endAt);
    if (w.exact && w.start) return `Ran ${L.clock(w.start)} to ${end}`;
    /* rule 25 and 49: one wording for a meeting end ("Met until 3:09 PM"), never "Posted for ..., ended ..." */
    return `Met until ${end}`;
  };
  /* the tight row under a posted time: "Met until 8:37 AM", "Met 9:33 to 10:01 AM", "Recommended HB1001 · Tue 10:31 AM",
     so a posting-only room never prints its posted time twice */
  L.metText = (w) => (w && w.end && w.met ? upperFirst(w.met) : L.ranText(w));
  L.metSrc = (w) => (w && w.end && w.met && w.metSrc ? w.metSrc : L.ranSrc(w));
  /* every time line keeps "8:37 AM" whole, whether the words are the data layer's or ours */
  for (const k of ["postedText", "startText", "ranText", "metText"]) { const f = L[k]; L[k] = (...a) => nbClock(f(...a)); }
  L.ranSrc = (w) => (w ? w.whenSrc || ids(w.src, w.endSrc) : []);
  L.full = (hid) => db(() => SG.db.hearing(hid), null);

  /* a still of the vote board (OWN-O1, r6): the board is a grid of names in columns, so it is never cropped; it shows
     whole, letterboxed on the photo field where the frame is not 16:9 */
  L.isBoard = (s) => !!s && (s.shows === "board" || /^board/.test(String(s.kind || "")));
  /* stills and clips carry a burned-in caption band at the foot; the crop keeps it out */
  L.crop = (h, still) => {
    if (L.isBoard(still)) return "0";
    const w = still && +still.width;
    if (w) return w >= 1280 ? "var(--crop-senate)" : "var(--crop-room)";
    return h && h.chamber === "S" && /floor/i.test(h.title || h.title_plain || "") ? "var(--crop-senate)" : "var(--crop-room)";
  };
  L.citeRoute = (hid, offMs) => `#/hearing/${hid}?t=${Math.max(0, Math.floor(offMs / 1000))}`;

  /* ---------- one hearing at the clock ---------- */
  /* the bundle's moment record says what its poster shows ("room", "slate" or "pre_roll"). SG.db.moments does not
     copy poster_kind yet (asked of data.js), so the lane reads it off the record until it does */
  let KINDS = null;
  const withKind = (m) => {
    if (!m || m.poster_kind != null) return m;
    if (!KINDS) {
      KINDS = new Map();
      for (const r of (SG.data && SG.data.moments && SG.data.moments.moments) || []) if (r && r.id) KINDS.set(r.id, r);
    }
    const r = KINDS.get(m.id);
    return r && r.poster_kind ? Object.assign({}, m, { poster_kind: r.poster_kind, slate_end_s: r.slate_end_s != null ? r.slate_end_s : null }) : m;
  };

  L.view = (hid) => {
    const h = L.full(hid);
    if (!h) return null;
    const id = h.hearing_id || String(hid).replace(/^hearing:/, "");
    const n = SG.clock.now();
    const t0 = h.status !== "upcoming" && h.t0 && h.t0.at ? msOf(h.t0.at) : null;
    const endAt = h.ended_at ? msOf(h.ended_at) : null;
    const edge = t0 == null ? 0 : Math.max(0, (endAt != null ? Math.min(endAt, n) : n) - t0);
    const tr = t0 == null ? null : db(() => SG.db.transcript(id), null);
    const all = (tr && tr.segments) || [];
    const segs = all.filter((s) => !s.future && !s.partial);
    const pending = all.find((s) => s.future || s.partial) || null;
    const moments = t0 == null ? [] : (db(() => SG.db.moments({ hearing: id }), []) || [])
      .filter((m) => m && m.ends_at && past(m.ends_at)).map(withKind).sort((a, b) => a.start_ms - b.start_ms);
    const segBy = new Map(segs.map((s) => [s.start_ms, s]));
    const named = new Map();
    for (const m of moments) {
      if (!m.speaker || !/confirmed/i.test(m.speaker_status || "confirmed")) continue;
      const s = segBy.get(m.start_ms);
      if (s) named.set(s.idx, m);
    }
    /* time spoken counts the confirmed clip only: a transcript segment can run on past the clip and
       carry other voices, so the segment length would overstate it */
    const sp = new Map();
    for (const s of segs) {
      const m = named.get(s.idx);
      if (!m) continue;
      const key = m.speaker.slug || m.speaker.id || m.speaker_name;
      const e = sp.get(key) || { key, speaker: m.speaker, name: m.speaker.display_name || m.speaker_name, ms: 0, segs: [], moments: [] };
      e.ms += Math.max(0, m.end_ms - m.start_ms);
      e.segs.push(s);
      e.moments.push(m);
      sp.set(key, e);
    }
    /* speaker ID's names: one entry per named voice, by time across its passages. A voice that is a person the
       confirmed clips already list joins that person's row (one row a person); a passage with a confirmed moment
       is counted with the clip, not here */
    const spName = new Map([...sp.values()].map((e) => [L.whoName(e.name), e]));
    const vo = new Map();
    for (const s of segs) {
      if (!s.voice || named.get(s.idx)) continue;
      const key = (s.voice.speaker && (s.voice.speaker.slug || s.voice.speaker.id)) || "name:" + s.voice.name;
      const host = sp.get(key) || spName.get(L.whoName((s.voice.speaker && s.voice.speaker.display_name) || s.voice.name)) || spName.get(L.whoName(s.voice.name));
      if (host) {
        host.ms += Math.max(0, s.end_ms - s.start_ms);
        host.segs.push(s);
        host.passages = (host.passages || 0) + 1;
        host.unverified = host.unverified || !s.voice.verified;
        host.vsrc = host.vsrc || s.voice.src;
        continue;
      }
      const e = vo.get(key) || { key, speaker: s.voice.speaker || null, name: (s.voice.speaker && s.voice.speaker.display_name) || s.voice.name, ms: 0, segs: [], verified: true, src: s.voice.src };
      e.ms += Math.max(0, s.end_ms - s.start_ms);
      e.segs.push(s);
      e.verified = e.verified && s.voice.verified;
      vo.set(key, e);
    }
    for (const e of sp.values()) e.segs.sort((a, b) => a.start_ms - b.start_ms);
    const speakers = [...sp.values()].sort((a, b) => b.ms - a.ms || a.segs[0].start_ms - b.segs[0].start_ms);
    const voices = [...vo.values()].sort((a, b) => b.ms - a.ms || a.segs[0].start_ms - b.segs[0].start_ms);
    const evs = t0 == null ? [] : (db(() => SG.db.events({ from: isoOf(t0), to: isoOf(t0 + edge), kinds: ["vote", "action"] }), []) || []).filter((e) => e.hearing === id);
    const chapters = evs.map((e) => {
      const vid = (e.src || []).find((x) => /^vote:/.test(x));
      return { id: e.id, at: e.at, off: msOf(e.at) - t0, kind: e.kind, title: e.title, bill: e.bill, route: (vid && db(() => SG.db.route(vid), null)) || e.route || null, src: e.src };
    });
    const agenda = h.agenda && Array.isArray(h.agenda.items) && h.agenda.items.length ? h.agenda : null;
    /* merge explicit chapters (h.chapters) or derive agenda item jump markers against the transcript when present */
    if (Array.isArray(h.chapters) && h.chapters.length) {
      for (const ch of h.chapters) {
        if (!ch) continue;
        const off = Number(ch.start_ms ?? (ch.start_s != null ? ch.start_s * 1000 : ch.off));
        if (!Number.isFinite(off) || off < 0) continue;
        chapters.push({
          id: ch.id || `ch:${id}:${Math.round(off)}`,
          at: t0 != null ? new Date(t0 + off).toISOString() : null,
          off,
          kind: ch.kind || "chapter",
          title: ch.title || ch.label || "Chapter",
          bill: ch.bill || null,
          route: ch.route || null,
          src: ch.src || h.src,
        });
      }
    } else if (agenda && segs.length && t0 != null) {
      const used = new Set(chapters.map((c) => Math.floor(c.off / 15000)));
      const skipRe = /^(call to order|adjournment|other business|consideration of minutes|approval of minutes|opening remarks)$/i;
      for (const it of agenda.items) {
        if (!it) continue;
        const bill = it.bill ? String(it.bill).toUpperCase().replace(/\s+/g, "") : "";
        const rawLabel = String(it.text || it.caption || it.subtitle || "").trim();
        if (!bill && (!rawLabel || skipRe.test(rawLabel))) continue;
        let hit = null;
        if (bill) {
          const m = /^([A-Z]+)(\d+)$/.exec(bill);
          const re = m ? new RegExp(`\\b(?:${m[1]}\\s*${m[2]}|(?:house|senate)\\s+(?:bill|resolution|joint\\s+resolution)\\s+${m[2]})\\b`, "i") : null;
          if (re) hit = segs.find((s) => re.test(L.segPlain(s)));
        } else if (it.letter) {
          const re = new RegExp(`\\bitem\\s+${String(it.letter).replace(/[^a-z0-9]/gi, "")}\\b`, "i");
          hit = segs.find((s) => re.test(L.segPlain(s)));
        }
        if (hit && !used.has(Math.floor(hit.start_ms / 15000))) {
          used.add(Math.floor(hit.start_ms / 15000));
          const title = bill ? `${bill}${rawLabel ? ` - ${rawLabel.slice(0, 72)}` : ""}` : `${it.letter ? `Item ${it.letter}: ` : ""}${rawLabel.slice(0, 80)}`;
          chapters.push({
            id: `ag:${id}:${hit.idx}`,
            at: new Date(t0 + hit.start_ms).toISOString(),
            off: hit.start_ms,
            kind: "chapter",
            title,
            bill: bill || null,
            route: bill ? db(() => SG.db.route(`bill:${bill}`), null) : null,
            src: ids(hit.src, agenda.src, h.src),
          });
        }
      }
    }
    chapters.sort((a, b) => (a.off || 0) - (b.off || 0));
    /* pre-roll frames (the Capitol aerial or holding slide before the call to order) never stand in for the room */
    const stills = t0 == null ? [] : (db(() => SG.db.stills(id), []) || []).filter((s) => !s.pre_roll).sort((a, b) => a.t_ms - b.t_ms);
    const fullUrl = /^https?:\/\//.test(h.video_url || "") ? h.video_url : null;
    const videoPending = h.status === "done" && !fullUrl && !moments.length && !stills.length;
    return {
      h, id, status: h.status, fullUrl, videoPending, t0, endAt, edge, segs, pending, moments, named, speakers, voices, chapters, stills, agenda,
      posted: L.posted(h), win: L.window(h), t0Src: (h.t0 && h.t0.src) || [], crop: L.crop(h, stills[0]),
    };
  };

  /* what is up in the room now: the live bill when the record says so, else the latest vote or action
     from this hearing, else an honest "not known" */
  L.nowOf = (v) => {
    if (!v) return null;
    if (v.status === "upcoming") return { kind: "upcoming" };
    /* the meeting's end only when known (rule 15); ended_at is the video's end and never prints as "ended" */
    if (v.status === "done") return { kind: "done", at: v.h.ended && v.h.ended.known ? v.h.ended.at : null, text: (v.h.ended && v.h.ended.text) || null, src: ids(v.t0Src, v.h.src, v.h.ended && v.h.ended.src) };
    const lv = db(() => SG.db.live(), null);
    const bl = lv && lv.bill_live && lv.bill_live.hearing_id === v.id ? lv.bill_live : null;
    if (bl) {
      const b = db(() => SG.db.bill(bl.bill), null);
      return {
        kind: "bill", bill: bl.bill, title: b && b.title_plain, titleSrc: b ? ids(b.id, b.subtitle_src) : [],
        since: bl.since, route: db(() => SG.db.route(bl.bill_ref), null) || bl.route || null, src: ids(bl.src),
      };
    }
    /* the latest record; a roll call stays the headline for five minutes over the actions that follow it */
    const last = v.chapters[v.chapters.length - 1];
    if (last) {
      const vote = last.kind === "vote" ? null : [...v.chapters].reverse().find((c) => c.kind === "vote");
      const near = vote && SG.time.ms(last.at) - SG.time.ms(vote.at) <= 5 * 60e3 ? vote : null;
      return { kind: "last", ch: near || last, then: near ? last : null };
    }
    return { kind: "unknown", hid: v.h.hearing_id || v.h.id, src: ids(v.h.src, CLOCK) };
  };

  /* rule 35: a roll call's result prints the phrasebook's words ("Passed Senate 27-6"), as Today's head does,
     never the action's own ("Senate passes HB1001, 27-6"); other records keep their titles */
  L.chTitle = (c) => {
    const vid = c && c.kind === "vote" ? ids(c.src).find((x) => /^vote:/.test(x)) : null;
    const said = vid && SG.say ? SG.say("result", vid) : "";
    return said || esc((c && c.title) || "");
  };

  /* the record bar: the hearing so far (a live hearing's length is unknown, so it runs to the clock) */
  L.bar = (v, pos) => ({
    total: Math.max(1, v.edge),
    pos: Math.max(0, Math.min(pos, v.edge)),
    live: v.status === "live",
    clips: v.moments.map((m) => ({ s: m.start_ms, e: m.end_ms })),
    ticks: v.chapters.map((c) => ({ off: c.off, kind: c.kind, title: c.title || "" })),
    text: v.t0 != null ? L.secClock(v.t0 + Math.max(0, Math.min(pos, v.edge))) : "",
  });

  /* ---------- the session week, for the calendar and the hearings record ---------- */
  /* one day on the Chicago clock: { ymd, noon, from, to, today, past, dow (0 Sunday) } */
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  L.dayOf = (ymd) => {
    const today = SG.time.ymd(SG.clock.now());
    const noon = Date.parse(SG.time.at(ymd, "12:00:00"));
    return { ymd, noon, from: SG.time.at(ymd, "00:00:00"), to: SG.time.at(ymd, "23:59:59"), today: ymd === today, past: ymd < today, dow: DOW.indexOf(SG.time.day(noon)) };
  };
  /* a date n days on from ymd (n may be negative), by Chicago noons so a clock change never skips a day */
  L.addDays = (ymd, n) => SG.time.ymd(Date.parse(SG.time.at(ymd, "12:00:00")) + n * 864e5);
  /* the Monday of the week holding ymd (a Sunday belongs to the week it ends) */
  L.mondayOf = (ymd) => { const d = L.dayOf(ymd); return L.addDays(ymd, -((d.dow + 6) % 7)); };
  /* the session week: Monday to Friday of the week holding the clock's day, or of o.anchor (ymd);
     o.weekend adds Saturday and Sunday. With no arguments it is the week the calendar has always shown */
  L.week = (o = {}) => {
    const anchor = typeof o === "string" ? o : o.anchor;
    const today = SG.time.ymd(SG.clock.now());
    if (!anchor && !o.weekend) {
      const noon = Date.parse(SG.time.at(today, "12:00:00"));
      const dow = DOW.indexOf(SG.time.day(noon));
      const mon = noon - Math.max(0, dow - 1) * 864e5;
      return [0, 1, 2, 3, 4].map((i) => L.dayOf(SG.time.ymd(mon + i * 864e5)));
    }
    const mon = L.mondayOf(anchor || today);
    return Array.from({ length: o.weekend ? 7 : 5 }, (_, i) => L.dayOf(L.addDays(mon, i)));
  };
  /* the month holding ymd as whole weeks, Monday to Sunday; each day carries inMonth */
  L.month = (ymd) => {
    const first = ymd.slice(0, 8) + "01";
    const next = L.addDays(first, 32).slice(0, 8) + "01";
    const days = [];
    for (let d = L.mondayOf(first); d < next || (days.length % 7); d = L.addDays(d, 1)) days.push({ ...L.dayOf(d), inMonth: d >= first && d < next });
    return days;
  };

  /* one calendar item from a hearing (lite) or a local meeting */
  L.item = (x, kind) => {
    if (kind === "local") {
      /* FC18, FC19 (rule 57): an agenda with no posting date cites the record's posting note beside its own ids, so the
         row's Sources carry it; nothing new prints */
      const src = x.posting_unknown && x.posting_src ? ids(x.src, x.posting_src) : x.src;
      return {
        kind: "local", ref: x.ref, title: x.body, sub: L.addsTo(x.body, x.title) ? x.title : null, where: null, status: x.status === "upcoming" && !past(x.starts_at) ? "upcoming" : "done",
        posted: { label: x.time_text && !/^time not posted$/i.test(x.time_text) ? x.time_text : (x.starts_at ? L.clock(x.starts_at) : "TBA"), at: x.starts_at || null, unknown: (!x.time_text || /^time not posted$/i.test(x.time_text)) && !x.starts_at, full: null, src },
        sort: x.starts_at ? msOf(x.starts_at) : Infinity, route: x.route, src, votes: [],
      };
    }
    const p = L.posted(x);
    const full = x.status !== "upcoming" ? L.full(x.hearing_id) : null;
    return {
      kind: "hearing", ref: x.id, title: x.short || x.title, long: x.title, where: L.place(x.location), status: x.status, posted: p, chamber: x.chamber || null,
      win: full ? L.window(full) : null,
      sort: p.at ? msOf(p.at) : x.status !== "upcoming" && x.started_at ? msOf(x.started_at) : Infinity, route: x.route, src: x.src, votes: [], hid: x.hearing_id,
      cids: (x.committees || []).map((c) => c.committee_id).filter(Boolean),
    };
  };
  L.day = (d) => {
    const hs = (db(() => SG.db.hearings({ date: d.ymd }), []) || []).map((h) => L.item(h, "hearing"));
    const loc = (db(() => SG.db.local.meetings({ from: d.from, to: d.to }), []) || []).filter((m) => m.date === d.ymd).map((m) => L.item(m, "local"));
    const votes = db(() => SG.db.events({ from: d.from, to: d.to, kinds: ["vote"] }), []) || [];
    for (const e of votes) { const it = hs.find((x) => x.hid === e.hearing); if (it) it.votes.push(e); }
    return [...hs, ...loc].sort((a, b) => a.sort - b.sort || String(a.title).localeCompare(String(b.title)));
  };

  /* ---------- parts ---------- */
  const who = (m, size = "s") => (m && m.speaker
    ? linkOr(m.speaker.route || "#/today", ` class="hearing-who"${tag(m.speaker_src, m.speaker.src, m.id)}`, `${ui.portrait(m.speaker, { size, alt: "" })}<span class="hearing-who-n">${esc(L.wrapName(m.speaker.display_name || m.speaker_name))}</span>`)
    : "");
  /* the one mark on a name speaker ID gave and no person has confirmed */
  L.voiceMark = () => `<span class="sg-machine hearing-who-id" data-ui>Speaker\u00a0ID</span>`;
  /* a passage's speaker-ID name: a seated member links to their page with a portrait; anyone else is a plain name */
  const whoVoice = (vc) => {
    if (!vc) return "";
    const p = vc.speaker, mark = vc.verified ? "" : L.voiceMark();
    return p
      ? linkOr(p.route || "#/today", ` class="hearing-who"${tag(vc.src, p.src)}`, `${ui.portrait(p, { size: "s", alt: "" })}<span class="hearing-who-n">${esc(L.wrapName(p.display_name || vc.name))}</span>${mark}`)
      : `<span class="hearing-who hearing-who--plain"${tag(vc.src)}><span class="hearing-who-n">${esc(L.wrapName(vc.name))}</span>${mark}</span>`;
  };

  /* one transcript segment: its start (tap to play from there), the speaker when confirmed, the words */
  /* a passage as recorded, with data's corrections marked (seg.parts): the shown name is the corrected one,
     a dotted underline marks it, and a tap opens Sources ("Recording reads Disman"). A quote is never
     silently edited. hits are find matches as [start, end, n] over the shown text. */
  L.segParts = (s) => (s && Array.isArray(s.parts) && s.parts.length ? s.parts : [{ text: String((s && s.text) || "") }]);
  L.segPlain = (s) => L.segParts(s).map((p) => String(p.text || "")).join("");
  /* the words of a passage as character ranges over the shown text ([a, b), split on white space), so a tapped word,
     a find hit and a ?w= link all count the same way */
  L.segWords = (s) => {
    const t = L.segPlain(s), out = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(t))) out.push({ a: m.index, b: m.index + m[0].length });
    return out;
  };
  /* a word's time, estimated: the record times passages, not words, so a word sits inside its passage in proportion
     to the characters before it, clamped to the passage (and short of the next one, which starts at this one's end) */
  L.wordMs = (s, a) => {
    const n = Math.max(1, L.segPlain(s).length);
    const lo = s.start_ms, hi = Math.max(lo, s.end_ms - 1);
    return Math.max(lo, Math.min(hi, Math.round(lo + (s.end_ms - s.start_ms) * (Math.max(0, a) / n))));
  };
  /* the part of a word that is the word: the quote marks and the punctuation around it stay unmarked */
  L.wordCore = (s, r) => {
    const t = L.segPlain(s).slice(r.a, r.b);
    const lead = (t.match(/^[\s"'“‘(\[]+/) || [""])[0].length, tail = (t.match(/[\s,.;:!?"'”’)\]]+$/) || [""])[0].length;
    return lead + tail >= t.length ? { a: r.a, b: r.b } : { a: r.a + lead, b: r.b - tail };
  };
  /* where a long passage breaks into paragraphs, as offsets over the shown text. Speaker ID can leave one voice as a
     single passage of many minutes (a parliamentarian reading the rules), which reads as a wall. A break falls only at
     a sentence end, once the paragraph has run PARA_MIN characters, never after an honorific or an initial ("Mr.",
     "John S.", "H.R. 1"), never inside or just before a corrected name, and never with less than PARA_TAIL characters
     left. The words stay exactly as recorded: a break adds no character, so find, a tapped word and a ?w= link count
     the same way. */
  const PARA_MIN = 360, PARA_TAIL = 140;
  const PARA_END = /[.!?]["”’)]*\s+(?=["“‘(]?[A-Z0-9])/g;
  const PARA_HON = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Sen|Rep|St|Jr|Sr|Gov|Lt|Gen|Rev|No|Vol|(?:[A-Z]\.)*[A-Z])\.["”’)]*\s*$/;
  L.paraCuts = (s) => {
    const t = L.segPlain(s);
    if (t.length < PARA_MIN + PARA_TAIL) return [];
    const fixed = [];
    let off = 0;
    for (const p of L.segParts(s)) { const n = String(p.text || "").length; if (p.from) fixed.push([off, off + n]); off += n; }
    const out = [];
    let last = 0, m;
    PARA_END.lastIndex = 0;
    while ((m = PARA_END.exec(t))) {
      const at = m.index + m[0].length;
      if (at - last < PARA_MIN || t.length - at < PARA_TAIL) continue;
      if (PARA_HON.test(t.slice(Math.max(0, m.index - 12), at))) continue;
      if (fixed.some(([x, y]) => at >= x && at < y)) continue;
      out.push(at);
      last = at;
    }
    return out;
  };
  /* word: [start, end] of the tapped word over the shown text, marked as the playhead's word (one span, nothing else) */
  L.segHtml = (s, hits = [], word = null) => {
    let off = 0, out = "";
    const paras = new Set(L.paraCuts(s));
    for (const p of L.segParts(s)) {
      const t = String(p.text || ""), a = off, b = off + t.length;
      const cuts = new Set([a, b]);
      for (const [hs, he] of hits) { if (hs > a && hs < b) cuts.add(hs); if (he > a && he < b) cuts.add(he); }
      if (word) { if (word[0] > a && word[0] < b) cuts.add(word[0]); if (word[1] > a && word[1] < b) cuts.add(word[1]); }
      if (!p.from) for (const c of paras) if (c > a && c < b) cuts.add(c);
      const pts = [...cuts].sort((x, y) => x - y);
      let inner = "";
      for (let i = 0; i < pts.length - 1; i++) {
        const x = pts[i], y = pts[i + 1];
        if (paras.has(x) && !p.from) inner += `<span class="hearing-para" aria-hidden="true"></span>`;
        let h = esc(t.slice(x - a, y - a));
        if (word && x >= word[0] && y <= word[1]) h = `<span class="hearing-word" data-on>${h}</span>`;
        const hit = hits.find(([hs, he]) => x >= hs && y <= he);
        if (hit) h = `<mark class="hearing-hit" data-n="${hit[2]}">${h}</mark>`;
        inner += h;
      }
      out += p.from
        ? `<button class="hearing-fix" type="button" data-act="sources" data-ids="${esc(ids(p.src).join(" "))}" title="${esc(`Recording reads ${p.from}`)}" aria-label="${esc(`${t}. Recording reads ${p.from}`)}"${tag(p.src)}>${inner}</button>`
        : inner;
      off = b;
    }
    /* rule 58 (r5w2): the last word never sits alone on a line. text-wrap: pretty did not hold where a corrected
       name is a button inside the line, so the last two plain words share a no-break space. The words stay as said;
       a last word inside a mark or a correction is left as it is. */
    return out.replace(/ ([^\s<>]+)$/, " $1");
  };
  ui.hearingSeg = (s, o = {}) => {
    if (!s) return "";
    const m = o.moment || null;
    const t = o.label || L.secClock(s.at);
    return `<li class="hearing-seg" data-idx="${s.idx}" data-start="${s.start_ms}" data-end="${s.end_ms}" data-item data-ref="${esc(s.id)}"${o.cite ? " data-cite" : ""}${o.active ? " data-active" : ""}${m || o.voice ? " data-named" : ""}${o.cont ? " data-cont" : ""}>` +
      (o.videoPending ? `<span class="hearing-seg-t"${tag(s.src, o.t0Src)}>${esc(t)}</span>` :
      `<button class="hearing-seg-t" type="button" data-hearing-seek="${s.start_ms}" aria-label="Play from ${esc(t)}"${o.active ? ' aria-current="time"' : ""}${tag(s.src, o.t0Src)}>${esc(t)}</button>`) +
      `<div class="hearing-seg-b">${m ? who(m) : whoVoice(o.voice)}<p class="hearing-seg-x"${tag(s.src)}>${o.html || L.segHtml(s, [], o.word || null)}</p></div>` +
      `${ui.moreBtn(s.id, { size: "s", label: "Actions for this passage" })}</li>`;
  };

  /* the record bar: clips where a confirmed speaker talks, ticks where the record logs a vote or action,
     the playhead; a live hearing's bar ends at the clock */
  ui.hearingBar = (sp = {}) => {
    const total = Math.max(1, sp.total || 1);
    const clips = (sp.clips || []).map((c) => `<i class="hearing-bar-clip" style="--a:${pct(c.s, total)};--w:${pct(Math.max(c.e - c.s, total / 400), total)}"></i>`).join("");
    const ticks = (sp.ticks || []).map((c) => `<i class="hearing-bar-tick" data-kind="${esc(c.kind)}"${c.title ? ` title="${esc(c.title)}"` : ""} style="--a:${pct(c.off, total)}"></i>`).join("");
    const p = pct(sp.pos || 0, total);
    return `<div class="hearing-bar" role="slider" tabindex="0" aria-label="${esc(sp.label || "Position in the hearing")}" aria-valuemin="0" aria-valuemax="${Math.round(total / 1000)}" aria-valuenow="${Math.round((sp.pos || 0) / 1000)}" aria-valuetext="${esc(sp.text || "")}"${sp.live ? " data-live" : ""} style="--p:${p}">` +
      `<span class="hearing-bar-track">${clips}${ticks}<i class="hearing-bar-fill"></i></span><i class="hearing-bar-head"></i></div>`;
  };

  /* the player's jump to the room's latest moment (rule 49: one time on the player, the caption's; "Latest" means the
     latest moment only). The button names what it plays; its time is in the caption once it plays and in Who spoke */
  L.lenLabel = (ms) => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h} hr ${m % 60} min` : `${m} min`; };
  L.jumpHtml = (m) => `<button class="hearing-jump" type="button" data-hearing-act="latest" aria-label="Play the latest moment"${tag(m.id, m.speaker_src)}>${ui.icon("play")}<span class="hearing-jump-t" data-ui>Latest</span></button>`;

  /* the stage: the latest still, and the video element the page plays the hearing's recording in (or, without one,
     each local clip at its offset, the latest still between clips).
     o.label is the playhead's time as the page prints it (clock, or video time when the clock is rough) */
  ui.hearingStage = (v, o = {}) => {
    if (!v) return "";
    if (v.videoPending) return `<div class="hearing-stage" data-mode="pending">${ui.icon("doc")}<span${tag(v.h.src)}>Video pending</span></div>`;
    const st = o.still || v.stills[v.stills.length - 1] || null;
    const tl = o.time || ((off) => L.clock(v.t0 + off));
    const img = st ? `<img class="hearing-media-still" src="${esc(st.file)}" alt="${esc(st.alt || "")}" decoding="async"${tag(st.src)}${L.isBoard(st) ? " data-board" : ""}>` : `<img class="hearing-media-still" alt="" hidden>`;
    const cap = st ? L.stillCap(st, tl, o.room) : "No picture yet";
    const latest = v.moments[v.moments.length - 1];
    const pos = o.pos != null ? o.pos : v.edge;
    return `<div class="hearing-stage" data-mode="${st ? "still" : "empty"}" style="--crop:${o.crop || v.crop}">` +
      `<div class="hearing-media">${img}<video class="hearing-media-video" playsinline preload="none" hidden></video></div>` +
      `<button class="hearing-big" type="button" data-hearing-act="toggle" tabindex="-1" aria-hidden="true"></button>` +
      `<div class="hearing-stage-foot">` +
      `<button class="hearing-play" type="button" data-hearing-act="toggle" aria-label="Play">${ui.icon("play")}</button>` +
      `<div class="hearing-stage-txt"><span class="hearing-pos"${tag(v.t0Src, CLOCK)}${o.playing ? "" : " hidden"}>${esc(o.label != null ? o.label : v.t0 != null ? L.secClock(v.t0 + pos) : "")}</span>` +
      `<span class="hearing-cap" data-t="${esc(cap)}"${st ? tag(st.src) : " data-ui"}>${L.capHtml(cap)}</span></div>` +
      /* how long the meeting ran, so the bar has a scale (a live or upcoming meeting has no length yet) */
      (v.edge > 60000 && v.status !== "live" && v.status !== "upcoming" ? `<span class="hearing-len"${tag(v.h && v.h.src, v.t0Src)} title="Length of this meeting">${esc(L.lenLabel(v.edge))}</span>` : "") +
      `<button class="hearing-skip" type="button" data-hearing-act="skip" hidden><span data-ui>Next clip</span>${ui.icon("chev-r")}</button>` +
      (latest ? L.jumpHtml(latest) : "") +
      `</div>${ui.hearingBar(L.bar(v, pos))}</div>`;
  };

  /* what is up in the room: the live bill, the latest from the record, or "not known" */
  ui.hearingNow = (n, o = {}) => {
    if (!n || n.kind === "upcoming") return "";
    /* a finished hearing says when it ran in its head */
    if (n.kind === "done") return "";
    /* on air: the teal live dot, never a brass stripe (brass is only what changed for you) */
    const k = o.live === false ? "" : `<span class="hearing-now-k" data-ui>${ui.dot()}Now</span>`;
    if (n.kind === "bill") {
      const title = n.title ? `<span class="hearing-now-s"${tag(n.titleSrc)}>${esc(n.title)}</span>` : "";
      const since = n.since ? `<span class="hearing-now-when"${tag(n.src)}>since ${esc(L.clock(n.since))}</span>` : "";
      const open = n.route && allow(n.route) ? ui.button("Open bill", { kind: "secondary", size: "s", href: n.route, cls: "hearing-now-btn" }) : "";
      return `<div class="hearing-now" data-kind="bill">${k}<div class="hearing-now-b"><span class="hearing-now-t"${tag(n.src)}>${esc(n.bill)} is\u00a0up</span><span class="hearing-now-m">${title}${since}</span></div>${open}</div>`;
    }
    if (n.kind === "last") {
      const c = n.ch;
      const open = c.route && allow(c.route) ? ui.button(c.kind === "vote" ? "Open vote" : "Open bill", { kind: "secondary", size: "s", href: c.route, cls: "hearing-now-btn" }) : "";
      /* rule 58 (r5w2): the last word keeps the word before it ("as passed", never "passed" alone), and a time keeps its comma */
      const then = n.then ? `<span${tag(n.then.src)}>${esc(String(n.then.title).replace(/ (\S+)$/, "\u00a0$1"))}${L.clock(n.then.at) !== L.clock(c.at) ? `,\u00a0${esc(L.clock(n.then.at))}` : ""}</span>` : "";
      /* rule 49: the action and its time ("Passed Senate 27-6 · 9:17 AM"), no "Latest" before it */
      return `<div class="hearing-now" data-kind="${esc(c.kind)}"><div class="hearing-now-b"><span class="hearing-now-t"><span${tag(c.src)}>${L.chTitle(c)}</span><span class="hearing-now-at"${tag(c.src)}>\u00a0·\u00a0${esc(L.clock(c.at))}</span></span>${then ? `<span class="hearing-now-m">${then}</span>` : ""}</div>${open}</div>`;
    }
    /* rule 61 (data's business): the fact, "Business not posted", never how the record falls short */
    const biz = (n.hid && SG.say && SG.say.text && SG.say.text("business", n.hid)) || "Business not posted";
    return `<div class="hearing-now" data-kind="unknown">${k}<div class="hearing-now-b">${ui.unknown(biz.replace(/ (\S+)$/, "\u00a0$1"), { src: n.src })}</div></div>`;
  };

  /* OWN-O31: the record keeps a name whole with no-break spaces; a narrow Who spoke column (360) needs it to wrap
     between words, never inside one, so only the title stays bound to what follows it ("Rep. R. Scott / Richardson") */
  /* rule 58 (r5w2): the last two words stay together too, so a wrap never leaves "Richardson" or "Jr." alone on a line
     ("Rep. R. / Scott Richardson", "Sen. Jimmy / Hickey Jr."); a three-word name stays whole */
  /* a speaker's name never breaks inside itself ("Rep. R. / Scott Richardson" at 360, r6): the name after its title is
     bound whole (up to 22 characters), so a tight column breaks only after the title ("Rep. / R. Scott Richardson")
     and never runs under the time chip; a longer name keeps its initials on the next word and its last two words together */
  /* one person under two spellings of the name: title, case and punctuation aside */
  L.whoName = (n) => String(n || "").toLowerCase().replace(/^(rep|sen|gov|lt|dr|mr|ms|mrs|representative|senator)\.? /, "").replace(/[^a-z]+/g, " ").trim();
  L.wrapName = (n) => {
    const t = String(n || "").replace(/\u00a0/g, " ").trim();
    const m = t.match(/^((?:Rep|Sen|Gov|Lt|Dr|Mr|Ms|Mrs)\.) (.+)$/), pre = m ? m[1] + " " : "", rest = m ? m[2] : t;
    if (rest.length <= 22) return pre + rest.replace(/ /g, "\u00a0");
    return pre + rest.replace(/(^|[\s\u00a0])([A-Z]\.) /g, "$1$2\u00a0").replace(/ (\S+)$/, "\u00a0$1");
  };
  /* speakers with time spoken, confirmed only; tapping one plays their first passage */
  /* a speaker's three longest passages, each with the time that plays it (o.expand) */
  const spkMore = (v, segs, tl) => {
    const top = segs.slice().sort((a, b) => (b.end_ms - b.start_ms) - (a.end_ms - a.start_ms)).slice(0, 3).sort((a, b) => a.start_ms - b.start_ms);
    if (!top.length) return "";
    return `<ol class="hearing-spk-x" hidden>${top.map((sg) => {
      const t = String(L.segPlain(sg) || "").trim();
      const cut = t.length > 220 ? t.slice(0, 220).replace(/\s+\S*$/, "") + "\u2026" : t;
      return `<li><button class="hearing-spk-xt" type="button" data-hearing-seek="${sg.start_ms}" aria-label="Play from ${esc(tl(sg.start_ms))}"${tag(sg.src, v.t0Src)}>${esc(tl(sg.start_ms))}</button><span class="hearing-spk-xq"${tag(sg.src)}>${esc(cut)}</span></li>`;
    }).join("")}</ol>`;
  };
  const spkToggle = (name) => `<button class="hearing-spk-tg" type="button" data-hearing-spk-tg aria-expanded="false" aria-label="${esc(`What ${name} said`)}">${ui.icon("chev")}</button>`;
  ui.hearingSpeakers = (v, o = {}) => {
    if (!v) return "";
    const max = Math.max(1, ...v.speakers.map((s) => s.ms));
    const tl = o.time || ((off) => L.clock(v.t0 + off));
    /* o.compact: one short row a person (face, name, time spoken, play), confirmed and speaker-ID names in one list by time */
    const size = o.compact ? "s" : "m";
    const meta = (parts, tagged) => `<span class="hearing-spk-m"${tagged}>${spkMeta(...parts)}</span>`;
    const conf = v.speakers.slice(0, o.max || 99).map((s) => {
      const m = s.moments[0], first = s.segs[0], p = s.speaker || {};
      const clips = s.moments.length, more = s.passages || 0;
      const href = p.route || "#/today";
      const src = tag(m.speaker_src, p.src, m.id);
      /* the name is bound whole, title included (the chip moves under it in a narrow list, hearing.css) */
      const nm = String(s.name || "").length <= 26 ? String(s.name || "").replace(/ /g, "\u00a0") : L.wrapName(s.name);
      const parts = o.compact ? [durHtml(s.ms) || `${clips + more}\u00a0${clips + more === 1 ? "passage" : "passages"}`]
        : [`${clips}\u00a0${clips === 1 ? "clip" : "clips"}`, more ? `${more}\u00a0${more === 1 ? "passage" : "passages"}` : "", durHtml(s.ms)];
      return { ms: s.ms, html: `<li class="hearing-spk" style="--share:${pct(s.ms, max)}">` +
        linkOr(href, ` class="hearing-spk-face"${allow(href) ? ` tabindex="-1"` : ""} aria-hidden="true"`, ui.portrait(p, { size, alt: "" })) +
        `<span class="hearing-spk-b">${linkOr(href, ` class="hearing-spk-name"${src}`, esc(nm))}` +
        meta(parts, tag(s.moments.map((x) => x.id), s.vsrc, v.t0Src)) +
        `${o.compact ? "" : `<i class="hearing-spk-bar" aria-hidden="true"></i>`}</span>` +
        `<button class="hearing-spk-go" type="button" data-hearing-seek="${first.start_ms}" aria-label="Play ${esc(s.name)} from ${esc(tl(first.start_ms))}"${tag(first.src, v.t0Src)}>${ui.icon("play")}<span>${esc(tl(first.start_ms))}</span></button>` +
        (o.expand ? spkToggle(s.name) + spkMore(v, s.segs, tl) : "") + `</li>` };
    });
    /* speaker ID's names, under the confirmed ones: passages and time across them */
    const vs = v.voices || [];
    const vmax = Math.max(1, ...vs.map((s) => s.ms));
    const voc = vs.slice(0, o.max || 99).map((s) => {
      const first = s.segs[0], p = s.speaker, n = s.segs.length;
      const nm = String(s.name || "").length <= 26 ? String(s.name || "").replace(/ /g, "\u00a0") : L.wrapName(s.name);
      const name = p ? linkOr(p.route || "#/today", ` class="hearing-spk-name"${tag(s.src, p.src)}`, esc(nm)) : `<span class="hearing-spk-name hearing-spk-name--plain"${tag(s.src)}>${esc(nm)}</span>`;
      const face = p ? linkOr(p.route || "#/today", ` class="hearing-spk-face"${allow(p.route || "#/today") ? ` tabindex="-1"` : ""} aria-hidden="true"`, ui.portrait(p, { size, alt: "" })) : `<span class="hearing-spk-face" aria-hidden="true">${ui.portrait({ display_name: s.name, name: s.name }, { size, alt: "" })}</span>`;
      const parts = o.compact ? [durHtml(s.ms) || `${n}\u00a0${n === 1 ? "passage" : "passages"}`] : [`${n}\u00a0${n === 1 ? "passage" : "passages"}`, durHtml(s.ms)];
      return { ms: s.ms, html: `<li class="hearing-spk" style="--share:${pct(s.ms, o.compact ? Math.max(max, vmax) : vmax)}">${face}` +
        `<span class="hearing-spk-b">${name}` +
        meta(parts, tag(s.src, s.segs.slice(0, 40).map((x) => x.id), v.t0Src)) +
        `${o.compact ? "" : `<i class="hearing-spk-bar" aria-hidden="true"></i>`}</span>` +
        `<button class="hearing-spk-go" type="button" data-hearing-seek="${first.start_ms}" aria-label="Play ${esc(s.name)} from ${esc(tl(first.start_ms))}"${tag(first.src, v.t0Src)}>${ui.icon("play")}<span>${esc(tl(first.start_ms))}</span></button>` +
        (o.expand ? spkToggle(s.name) + spkMore(v, s.segs, tl) : "") + `</li>` };
    });
    const none = v.status === "upcoming" ? "No one has spoken yet." : voc.length ? "" : "No confirmed speaker yet.";
    const quiet = none ? `<p class="hearing-quiet"${tag(v.h.src, v.status === "upcoming" ? "derived:clock-calibration" : null)}>${none}</p>` : "";
    if (o.compact) {
      const all = conf.concat(voc).sort((a, b) => b.ms - a.ms);
      return `<div class="hearing-spks" data-compact>${all.length ? `<ol class="hearing-spk-l">${all.map((x) => x.html).join("")}</ol>` : quiet}</div>`;
    }
    const rows = conf.map((x) => x.html).join(""), vrows = voc.map((x) => x.html).join("");
    return `<div class="hearing-spks">${rows ? `<ol class="hearing-spk-l">${rows}</ol>` : quiet}` +
      `${vrows ? `<ol class="hearing-spk-l" data-voices>${vrows}</ol>` : ""}</div>`;
  };

  /* chapters: votes and actions the record logs in this room (each plays from its time), then the
     agenda as posted, which carries no times */
  const chOffLabel = (ms) => {
    const t = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
  };
  ui.hearingChapters = (v, o = {}) => {
    if (!v) return "";
    const rows = v.chapters.map((c) => {
      const lbl = c.at && v.t0 != null ? L.clock(c.at) : chOffLabel(c.off);
      const aria = c.at && v.t0 != null ? L.secClock(c.at) : chOffLabel(c.off);
      return `<li class="hearing-ch" data-kind="${esc(c.kind)}"${(o.landed || []).includes(c.id) ? " data-landed" : ""}>` +
        `<button class="hearing-ch-go" type="button" data-hearing-seek="${Math.max(0, c.off || 0)}" aria-label="Play from ${esc(aria)}"${tag(c.src, v.t0Src)}>${esc(lbl)}</button>` +
        `<span class="hearing-ch-t"${tag(c.src)}>${c.route ? linkOr(c.route, "", L.chTitle(c)) : L.chTitle(c)}</span></li>`;
    }).join("");
    const emptyText = v.status === "live" ? "No votes or actions yet." : "No chapters or actions on record.";
    /* o.lean (the hearing page's Agenda tab): a finished room with an agenda and nothing logged shows only the agenda */
    const list = o.agendaOnly || (o.lean && !rows && v.agenda && v.status !== "live") ? ""
      : rows ? `${o.lean && v.agenda ? `<h4 class="hearing-sub" data-ui>Chapters and actions</h4>` : ""}<ol class="hearing-ch-l">${rows}</ol>`
      : `<p class="hearing-quiet"${tag(v.h.src, v.status === "live" ? "derived:clock-calibration" : null)}>${emptyText}</p>`;
    let agenda = "";
    if (v.agenda) {
      /* a bill row (kind "bill") has no text of its own: its number and printed caption, in sentence case */
      const agText = (it) => it.text || [it.bill, String(it.caption || it.subtitle || "").toLowerCase().replace(/^\s*\w/, (c) => c.toUpperCase())].filter(Boolean).join(" ");
      const items = v.agenda.items.map((it) => `<li><span class="hearing-ag-k">${esc(it.letter || it.order || "")}</span><span class="hearing-ag-t">${esc(agText(it)).replace(/(^|\s)([A-Za-z]{1,12}(?:-[A-Za-z]{1,12}){1,3})(?=[\s,.;:)]|$)/g, '$1<span class="hearing-ag-nw">$2</span>').replace(/ ([^\s<>]+)$/, "\u00a0$1")}${(it.sub_items || []).length ? `<ol class="hearing-ag-sub">${it.sub_items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}</span></li>`).join("");
      agenda = `<div class="hearing-ag"><h4 class="hearing-sub" data-ui>Agenda as posted</h4><ol class="hearing-ag-l"${tag(v.agenda.src)}>${items}</ol></div>`;
    }
    return `<div class="hearing-chs">${list}${agenda}</div>`;
  };

  /* a filmstrip of the hearing's stills; each opens the hearing at that second */
  ui.hearingStills = (stills = [], o = {}) => {
    if (!stills.length) return o.empty === false ? "" : `<p class="hearing-quiet" data-ui>${esc(o.empty || "No stills yet.")}</p>`;
    const crop = o.crop || "var(--crop-room)";
    const items = stills.slice(0, o.max || 6).map((s) => {
      const cite = o.seek ? null : L.citeRoute(o.hid || s.hearing_id, s.t_ms);
      const href = allow(cite) ? cite : null;
      const inner = `<span class="hearing-still-ph">${ui.still(s, { crop: L.isBoard(s) ? "none" : crop, pos: "50% 0%", as: "span", alt: s.alt || "", lazy: true, cls: L.isBoard(s) ? "hearing-board" : "" })}</span>` +
        `<span class="hearing-still-t"${tag(s.src, o.t0Src)}>${esc(o.label ? o.label(s) : L.clock(s.at))}</span>`;
      return `<li>${href ? `<a class="hearing-still" href="${esc(href)}">${inner}</a>` : cite ? `<span class="hearing-still">${inner}</span>` : `<button class="hearing-still" type="button" data-hearing-seek="${s.t_ms}">${inner}</button>`}</li>`;
    }).join("");
    return `<ol class="hearing-strip" style="--n:${Math.min(stills.length, o.max || 6)}">${items}</ol>`;
  };

  /* a hearing in the record: what, where, as posted, when the video says it ran, and its stills */
  ui.hearingCard = (x, o = {}) => {
    if (!x) return "";
    const full = o.full || (x.status !== "upcoming" ? L.full(x.hearing_id) : null);
    /* rule 30: the room in session, never a slate, title card, seal or exterior */
    const stills = (o.stills || (x.status !== "upcoming" ? db(() => SG.db.stills(x.hearing_id), []) || [] : [])).filter((s) => !s.pre_roll && s.in_session !== false && !/slate|title|seal|exterior/i.test(String(s.kind || "")));
    const crop = L.crop(x, stills[0]);
    /* rule 25 and 35: when it ran is the phrasebook's one label ("Since 8:57 AM", "Met until 8:37 AM", "Set for 9:30 AM") */
    const met = SG.say("met", x.hearing_id || x.id, { short: !!o.short });
    const where = L.place(x.location) ? `<span${tag(x.src)}>${esc(L.place(x.location))}</span>` : "";
    const meta = [met, where].filter(Boolean).join(`<i class="hearing-sep" aria-hidden="true"></i>`);
    const strip = ui.hearingStills(stills, { hid: x.hearing_id, crop, max: o.max || 3, t0Src: (full && full.t0 && full.t0.src) || [], empty: x.status === "live" ? "No still yet." : "No stills in the record." });
    return `<article class="hearing-card" data-status="${esc(x.status)}" data-item data-ref="${esc(x.id)}">` +
      (allow(x.route) ? `<a class="hearing-card-h" href="${esc(x.route)}"><span class="hearing-card-t"${tag(x.src)}>${SG.say("room", x.hearing_id || x.id) || esc(nbLast(x.title))}</span>${ui.icon("chev-r", "hearing-card-i")}</a>`
        : `<span class="hearing-card-h"><span class="hearing-card-t"${tag(x.src)}>${SG.say("room", x.hearing_id || x.id) || esc(nbLast(x.title))}</span></span>`) +
      `<p class="hearing-card-m">${meta}</p>${strip}</article>`;
  };

  /* the live band entry: the room's latest still, the replay label, what is up and the way in */
  ui.hearingLive = (x, o = {}) => {
    if (!x) return "";
    const v = o.view || L.view(x.hearing_id);
    if (!v) return "";
    const st = v.stills[v.stills.length - 1] || db(() => SG.db.roomStill(x.chamber), null);
    const crop = L.crop(x, st);
    const w = v.win;
    const since = SG.say("met", x.hearing_id || x.id) || "";
    const nowHtml = ui.hearingNow(L.nowOf(v));
    /* rule 56 (r5w2), one fact once per card: a still of this room drops the room the title names ("9:11 AM", not
       "Senate floor · 9:11 AM" over "Senate floor"), and the pill drops a time the card's lines already give ("since
       9:11 AM"); a pill left with nothing to say is not drawn */
    const plain = (h) => String(h || "").replace(/<[^>]*>/g, " ").replace(/\u00a0/g, " ");
    const roomTxt = (SG.say && SG.say.text && SG.say.text("room", x.hearing_id || x.id)) || x.title || "";
    let capTxt = st ? plain(L.stillCap(st, null, roomTxt)).trim() : "";
    const tm = capTxt.match(/(?:^|\s·\s)(\d{1,2}:\d\d [AP]M)$/);
    if (tm && plain(since + " " + nowHtml).indexOf(tm[1]) > -1) capTxt = capTxt.slice(0, tm.index).trim();
    const photo = st ? `<span class="hearing-live-ph">${ui.still(capTxt ? { ...st, caption: capTxt } : st, { crop, pos: "50% 0%", as: "span", alt: st.alt || "", cap: !!capTxt, capSrc: st.src, cls: L.isBoard(st) ? "hearing-board" : "" })}</span>` : "";
    const where = L.place(x.location) ? `<span${tag(x.src)}>${esc(L.place(x.location))}</span>` : "";
    const latest = v.moments[v.moments.length - 1];
    const watchOk = can("watch") && allow(x.route);
    const CV = SG.lane && SG.lane.coverage;
    const recapPill = CV ? CV.pillHtml(x) : "";
    const clip = latest && allow(L.citeRoute(v.id, latest.start_ms)) ? `<a class="hearing-live-clip" href="${esc(L.citeRoute(v.id, latest.start_ms))}">${ui.portrait(latest.speaker, { size: "s", alt: "" })}<span class="hearing-live-clip-t">${SG.say("latest", latest, { cls: "hearing-live-clip-k" })}<span${tag(latest.id, latest.speaker_src)}>${esc(latest.speaker ? latest.speaker.display_name : latest.speaker_name)}</span></span></a>` : "";
    return `<article class="hearing-live" data-item data-ref="${esc(x.id)}"><div class="hearing-live-in">${photo}<div class="hearing-live-b">` +
      linkOr(x.route, ` class="hearing-live-t"${tag(x.src)}`, SG.say("room", x.hearing_id || x.id) || esc(nbLast(x.title))) +
      `<p class="hearing-card-m">${[since, where].filter(Boolean).join(`<i class="hearing-sep" aria-hidden="true"></i>`)}</p>` +
      `${nowHtml}` +
      (watchOk || clip || recapPill ? `<div class="hearing-live-acts">${watchOk ? ui.button("Watch", { kind: "spruce", live: true, href: x.route }) : ""}${recapPill}${clip}</div>` : "") + `</div></div></article>`;
  };

  /* a calendar item: the time as posted, what, where, and for a past item when the video says it ran */
  ui.hearingCalItem = (it, o = {}) => {
    if (!it) return "";
    const p = it.posted || {};
    const when = p.unknown ? ui.unknown(p.label && !/^time not posted$/i.test(p.label) ? p.label : "TBA", { src: p.src }) : `<span class="hearing-cal-time"${tag(p.src)}>${esc(p.label)}</span>`;
    const bits = [];
    /* rules 57 and 62 (data's outcome-bill): a finished meeting says what it did and names the bill, with the time only,
       since every calendar row sits inside its day ("Recommended SB1 · 4:09 PM", "HB1001 sent to House Revenue &
       Taxation · 3:08 PM"); a meeting with no recorded action keeps the met line */
    const OUT = { bill: true, short: true };
    const outcome = it.kind === "hearing" && it.status === "done" && !(it.votes || []).length && SG.say && SG.say.text ? SG.say.text("outcome", it.ref, OUT) : "";
    const met = it.kind === "hearing" && it.status !== "upcoming" ? (outcome ? SG.say("outcome", it.ref, OUT) : SG.say("met", it.ref, { short: true })) : "";
    if (met && it.status === "live") bits.push(`<span class="hearing-cal-on">${ui.dot()}${met}</span>`);
    else if (met) bits.push(met);
    if (p.full && !o.compact) bits.push(`<span${tag(p.src)}>${esc(p.full)}</span>`);
    if (it.sub) bits.push(`<span${tag(it.src)}>${esc(it.sub)}</span>`);
    if (it.where && !o.compact) bits.push(`<span${tag(it.src)}>${esc(it.where)}</span>`);
    /* rule 35: the result in the phrasebook's words ("SB1 · Passed Senate 29-6"), as on Today and the hearing page */
    /* OWN-O35: no line starts with a dot; the dot holds to the word before it and the time to the dot ("27-6 · 9:17 AM") */
    /* the tally never splits at its hyphen ("29-6"): wrap it inside the say span's text, never inside an attribute */
    const nwTally = (h) => String(h).replace(/>([^<]*)</g, (x, t) => `>${t.replace(/(\d+-\d+)/g, `<span class="hearing-nw">$1</span>`)}<`);
    const said = (e) => { const vid = ids(e.src).find((x) => /^vote:/.test(x)); const r = vid && SG.say ? SG.say("result", vid) : ""; return r && e.bill ? `${esc(e.bill)}\u00a0· ${nwTally(r)}` : ""; };
    const votes = (it.votes || []).map((e) => linkOr(e.route || "#/today", ` class="hearing-cal-vote"${tag(e.src)}`, `<span>${said(e) || esc(e.title).replace(/(\d+-\d+)/g, `<span class="hearing-nw">$1</span>`)}\u00a0·\u00a0<span class="hearing-nw">${esc(L.clock(e.at))}</span></span>`)).join("");
    const textWhen = p.unknown || !/^\d{1,2}:\d{2}\s?[AP]M$/i.test(String(p.label || ""));
    return `<li class="hearing-cal-i" data-status="${esc(it.status || "upcoming")}" data-kind="${esc(it.kind)}"${textWhen ? ' data-when="text"' : ""}${it.route && allow(it.route) ? ` data-href="${esc(it.route)}"` : ""} data-item data-ref="${esc(it.ref || "")}">` +
      `<span class="hearing-cal-when">${when}</span><span class="hearing-cal-what">` +
      linkOr(it.route || "#/calendar", ` class="hearing-cal-t"${tag(it.src)}`, esc(keepLast(it.title))) +
      `${bits.length ? `<span class="hearing-cal-sub">${bits.join(`<i class="hearing-sep" aria-hidden="true"></i>`)}</span>` : ""}${o.extra || ""}${votes}</span></li>`;
  };

  /* the now line at the clock */
  ui.hearingNowLine = (o = {}) =>
    `<li class="hearing-nowline" aria-label="Now"><span class="hearing-nowline-t" data-src="${CLOCK}">${esc(o.text || L.clock(SG.clock.now()))}</span><i aria-hidden="true"></i></li>`;

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const SENATE = "a7a8e837-a168-466f-9612-dfaee5680ff8", JBC = "80bcc764-286c-4aec-b9fd-e43b141e8378";
    const page = (html) => `<div class="hearing-kit">${html}</div>`;
    const stack = (html) => `<div style="display:grid;gap:var(--s-4)">${html}</div>`;
    kit.add({ id: "hearing-stage", group: "Blocks", name: "Hearing stage and record bar", frame: "phone",
      helper: "SG.ui.hearingStage(view, {pos, still, label, time, crop}) · SG.ui.hearingBar(SG.lane.hearing.bar(view, pos)) · SG.lane.hearing.view(id)",
      variants: ["latest still between clips, labelled with its time", "a clip plays at its offset in the hearing", "record bar: cream clips where a confirmed speaker talks, ticks for votes and actions", "a live bar ends at the clock"],
      demo: () => { const v = L.view(SENATE); return page(v ? stack(ui.hearingStage(v) + ui.hearingNow(L.nowOf(v))) : ""); } });
    kit.add({ id: "hearing-transcript", group: "Blocks", name: "Transcript passages", frame: "phone",
      helper: "SG.ui.hearingSeg(segment, {moment, t0Src, cite, active, html, word}) · SG.lane.hearing.segWords(segment) · SG.lane.hearing.wordMs(segment, charOffset)",
      variants: ["start time to the second, taps play from there", "confirmed speaker with portrait, others unnamed", "the cited passage (?t=) carries the ink rule", "find hits marked in place"],
      demo: () => {
        const v = L.view(SENATE);
        if (!v) return "";
        const pick = v.segs.filter((s) => s.idx >= 9 && s.idx <= 11);
        return page(`<ol class="hearing-list-x">${pick.map((s) => ui.hearingSeg(s, { moment: v.named.get(s.idx), t0Src: v.t0Src, cite: s.idx === 10 })).join("")}</ol>`);
      } });
    kit.add({ id: "hearing-side", group: "Blocks", name: "Speakers, chapters and stills", frame: "phone",
      helper: "SG.ui.hearingSpeakers(view, {max}) · SG.ui.hearingChapters(view, {landed}) · SG.ui.hearingStills(stills, {hid, crop, max, seek}) · SG.ui.hearingNow(SG.lane.hearing.nowOf(view))",
      variants: ["time spoken per confirmed speaker", "votes and actions as chapters that play from their time", "agenda as posted, no times", "stills each open the hearing at that second", "now: live bill, latest from the record, or not known"],
      demo: () => { const v = L.view(JBC); return page(v ? stack(ui.panel({ title: "Speakers", body: ui.hearingSpeakers(v, { max: 3 }) }) + ui.panel({ title: "Chapters", body: ui.hearingChapters(v) }) + ui.panel({ title: "Stills", body: ui.hearingStills(v.stills, { hid: v.id, crop: v.crop, seek: true, t0Src: v.t0Src }) })) : ""); } });
    kit.add({ id: "hearing-record", group: "Blocks", name: "Hearings record and live band", frame: "phone",
      helper: "SG.ui.hearingLive(hearing, {view}) · SG.ui.hearingCard(hearing, {stills, max})",
      variants: ["live: latest still, the clock, what is up, Watch", "a hearing as posted and as the video ran", "stills by hearing, each opens that second"],
      demo: () => {
        const live = (db(() => SG.db.live(), null) || {}).hearings || [];
        const jbc = (db(() => SG.db.hearings({ date: "2026-05-06" }), []) || []).find((x) => x.hearing_id === JBC);
        return page(stack((live[0] ? ui.hearingLive(live[0]) : "") + (jbc ? ui.hearingCard(jbc) : "")));
      } });
    kit.add({ id: "hearing-cal", group: "Blocks", name: "Calendar items and the now line", frame: "phone",
      helper: "SG.ui.hearingCalItem(item, {compact, extra}) · SG.ui.hearingNowLine({text}) · SG.lane.hearing.day(day) · SG.lane.hearing.week()",
      variants: ["time exactly as posted", "no time when none is posted, and the agenda's adjournment wording", "ran to and from, from the video", "votes under their hearing", "the now line at the clock"],
      demo: () => {
        const d = L.week().find((x) => x.today);
        const items = d ? L.day(d) : [];
        const done = items.filter((x) => x.status === "done"), rest = items.filter((x) => x.status !== "done");
        return page(`<ol class="hearing-cal-l">${done.map((x) => ui.hearingCalItem(x)).join("")}${ui.hearingNowLine()}${rest.map((x) => ui.hearingCalItem(x)).join("")}</ol>`);
      } });
  }
})();
