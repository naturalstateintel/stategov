/* clip lane components: each reusable block is an SG.ui.<name> helper plus an SG.kit.add entry, so the master sheet shows it. Lane data helpers go on SG.lane.clip.
   A clip is cut from one moment's own record: its words, its word timing and its room video. A live moment comes
   from the clip service (core/clipapi.js) instead of the bundled record; the service makes its MP4, and the block
   ui.clipReady shows it with its download, share and public link. Nothing here posts anywhere on its own. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const L = ((SG.lane = SG.lane || {}).clip = SG.lane.clip || {});
  const ms = (x) => SG.time.ms(x);
  const srcA = (list) => (list && list.length ? ` data-src="${esc(list.join(" "))}"` : " data-ui");

  /* ---------- data: words, sentences, selection ---------- */
  const CAP = (L.CAP = 90000);
  const ABBR = new Set(["mr", "mrs", "ms", "dr", "sen", "rep", "st", "jr", "sr", "no", "vs", "gov", "lt", "gen", "hon"]);
  const norm = (L.norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, ""));
  /* said: the record's own word. word: what the caption shows, the reader's wording when they changed it (m.edits,
     word index to text, "" for a word left out). The record never changes; only the clip's captions do */
  const said = (L.said = (m, i) => String((m.words[i] && m.words[i].w) || "").trim());
  const word = (m, i) => (m.edits && m.edits[i] != null ? String(m.edits[i]).trim() : said(m, i));
  L.isEdited = (m, i) => !!(m.edits && m.edits[i] != null && String(m.edits[i]).trim() !== said(m, i));
  L.editedIn = (m, a, b) => { for (let i = a; i <= b; i++) if (L.isEdited(m, i)) return true; return false; };
  /* the render's captionEdits: the changed words inside the selection, keyed as the clip service counts them */
  L.captionEdits = (m, a, b, startMs, endMs) => {
    const out = {};
    const hasBounds = startMs != null && endMs != null;
    for (let i = a; i <= b; i++) {
      const w = m.words[i];
      if (!w) continue;
      if (hasBounds) {
        if (m.segs && w.seg != null) {
          const seg = m.segs.get(w.seg);
          if (seg && !(seg.s < endMs && seg.e > startMs)) continue;
        }
        const mid = (w.s + w.e) / 2;
        if (mid < startMs || mid > endMs) continue;
      }
      if (L.isEdited(m, i) && w.k) out[w.k] = String(m.edits[i]).trim();
    }
    return out;
  };
  /* the longest change the clip service takes for one word */
  L.EDIT_WORDS = 4;
  L.EDIT_CHARS = 60;

  /* {m, state}: ok, unconfirmed, nowords, notyet, live (still being spoken) or missing. A moment that has not
     ended by the clock hands back only its start time and room, never its speaker or words. */
  L.sampleAccount = () => !SG.account && location.hostname.replace(/\.$/, "") !== "app.stategov.io";
  L.get = (id, { pastOnly = true } = {}) => {
    const raw = String(id || "").replace(/^moment:/, "");
    let m = null, f = null;
    try { m = SG.db.moment(raw, { pastOnly }); } catch (e) { m = null; }
    if (m) {
      const state = !m.words || !m.words.length ? "nowords" : /^confirmed/i.test(m.speaker_status || "") ? "ok" : "unconfirmed";
      return { m, state };
    }
    try { f = SG.db.moment(raw, { pastOnly: false }); } catch (e) { f = null; }
    if (!f) return { m: null, state: "missing" };
    let h = null;
    try { h = SG.db.hearing(f.hearing_id); } catch (e) { h = null; }
    const now = SG.clock.now();
    /* the room as it last looked before now: the newest still the clock has passed, never the speaker's own frames */
    let still = null;
    try { const ss = SG.db.stills(f.hearing_id) || []; still = ss.length ? ss[ss.length - 1] : null; } catch (e) { still = null; }
    const wait = {
      id: f.id, at: f.at, end: ms(f.ends_at), chamber_name: f.chamber_name, hearing_id: f.hearing_id,
      still: still && still.file ? { file: still.file, alt: still.alt || "", at: still.at, src: ui.ids(still.src || still.id) } : null,
      hearing: h ? { short: h.short, status: h.status, route: h.route, src: ui.ids(h.src) } : null,
      src: ui.ids(f.timing_src, "derived:t0-" + String(f.hearing_id).slice(0, 8)),
      day_src: ui.ids(f.hearing_ref, "derived:t0-" + String(f.hearing_id).slice(0, 8)),
    };
    return { m: null, state: now < ms(f.at) ? "notyet" : "live", wait };
  };

  /* The replay records some passages with segment timing only. Keep their real
     boundaries for playback and leave word trimming to records with word times.
     A passage asked for by its exact times opens that passage. Otherwise, in order: a recorded moment of the
     hearing that overlaps the times (its own words and word timing), the hearing's transcript passages around the
     times over its own recording (segment timing, cited by their seg: ids), then the nearest recorded moment or
     passage of the hearing. Only a hearing with none of these has no preview. */
  const PRE_MIN_MS = 15000, PRE_MIN_WORDS = 12;
  const near = (a, b, s, e) => (b <= s ? s - b : a >= e ? a - e : 0);
  const fromPointer = (passage, tx, back) => {
    const watch = SG.lane.watch;
    return { state: "ok", m: {
      ...passage, passageOnly: true, route: back || watch.link(passage.id),
      cut_offset_ms: 0, chamber_name: passage.chamber === "S" ? "Senate" : passage.chamber === "H" ? "House" : "",
      video: tx.video_url, video_src: [passage.hearing_ref], timing_src: passage.src,
      poster: watch.pointerStill(passage)?.file,
      words: [{ w: passage.caption, s: passage.start_ms, e: passage.end_ms }],
    } };
  };
  const fromMoment = (mm, back) => {
    const g = L.get(mm.id);
    return g.m && (g.state === "ok" || g.state === "unconfirmed") ? { state: g.state, m: { ...g.m, route: back || g.m.route } } : null;
  };
  /* the transcript passages a clip can open on: past, with words, at least PRE_MIN_SAID words ("It." or "Thanks."
     alone is no clip) and never longer than CAP, since a passage is never cut inside without word times */
  const PRE_MIN_SAID = 3;
  const wordCount = (x) => String(x.text || "").trim().split(/\s+/).filter(Boolean).length;
  const txSegs = (tx) => (tx.segments || []).filter((x) => x && !x.future && !x.partial && x.end_ms > x.start_ms && x.end_ms - x.start_ms <= CAP && wordCount(x) >= PRE_MIN_SAID);
  /* whole passages from segs[i]: on through end, then on until the clip runs PRE_MIN_MS or PRE_MIN_WORDS, never past
     CAP and never across a gap a skipped passage leaves */
  const txPassage = (hid, tx, segs, i, end, back) => {
    const joins = (j) => j + 1 < segs.length && segs[j + 1].end_ms - segs[i].start_ms <= CAP && segs[j + 1].start_ms - segs[j].end_ms < PRE_MIN_MS;
    let j = i;
    while (joins(j) && segs[j + 1].start_ms < end) j++;
    const words = (b) => segs.slice(i, b + 1).reduce((n, x) => n + wordCount(x), 0);
    while (joins(j) && (segs[j].end_ms - segs[i].start_ms < PRE_MIN_MS || words(j) < PRE_MIN_WORDS)) j++;
    const pick = segs.slice(i, j + 1), first = pick[0], last = pick[pick.length - 1];
    const src = ui.ids(pick.map((x) => x.src));
    if (!src.length) return null;
    const caption = pick.map((x) => String(x.text).trim()).join(" ");
    let h = null;
    try { h = SG.db.hearing(hid); } catch (e) { h = null; }
    const hearingRef = ui.ids(`hearing:${hid}`, h && h.src)[0] || `hearing:${hid}`;
    const t0 = "derived:t0-" + String(hid).slice(0, 8);
    /* a name rides on the passage only when a person confirmed it: a confirmed moment's speaker, or a verified voice */
    const named = pick.every((x) => x.speaker && first.speaker && x.speaker.id === first.speaker.id) ? first.speaker : null;
    const voiced = !named && first.voice && first.voice.verified && first.voice.speaker &&
      pick.every((x) => x.voice && x.voice.verified && x.voice.speaker && x.voice.speaker.id === first.voice.speaker.id) ? first.voice.speaker : null;
    const spSrc = named ? ui.ids(pick.map((x) => x.speaker_src)) : voiced ? ui.ids(pick.map((x) => x.voice.src)) : [];
    const sp = spSrc.length ? named || voiced : null;
    const ch = (h && h.chamber) || "";
    let still = null;
    try { const ss = (SG.db.stills(hid) || []).filter((x) => x && x.file && x.t_ms <= first.start_ms); still = ss.length ? ss[ss.length - 1] : null; } catch (e) { still = null; }
    return { state: "ok", m: {
      id: first.id, hearing_id: hid, hearing_ref: hearingRef, at: first.at, date: tx.date,
      start_ms: first.start_ms, end_ms: last.end_ms, dur_ms: last.end_ms - first.start_ms,
      caption, excerpt: caption, passageOnly: true, route: back || first.route,
      cut_offset_ms: 0, chamber: ch || null, chamber_name: ch === "S" ? "Senate" : ch === "H" ? "House" : "",
      video: tx.video_url, video_src: [hearingRef], src, caption_src: src, timing_src: ui.ids(src, t0),
      poster: still ? still.file : null, poster_src: still ? ui.ids(still.src || still.id) : [],
      speaker: sp, speaker_name: sp ? sp.display_name : "", speaker_status: sp ? "confirmed" : null, speaker_src: sp ? spSrc : [],
      words: [{ w: caption, s: first.start_ms, e: last.end_ms }],
    } };
  };
  L.previewPassage = (hid, start, end, back) => {
    const watch = SG.lane.watch;
    let tx = null;
    try { tx = SG.db.transcript(hid); } catch (e) { tx = null; }
    const video = !!(tx && /^https?:\/\//.test(String(tx.video_url || "")));
    const own = video ? watch.pointers().filter((p) => p.hearing_id === hid) : [];
    const exact = own.find((p) => p.start_ms === start && p.end_ms === end);
    if (exact) return fromPointer(exact, tx, back);
    let moms = [];
    try { moms = (SG.db.moments({ hearing: hid }) || []).filter((x) => x && x.ends_at && SG.clock.isPast(x.ends_at)); } catch (e) { moms = []; }
    const span = (x) => Math.min(x.end_ms, end) - Math.max(x.start_ms, start);
    for (const x of moms.filter((y) => span(y) > 0).sort((a, b) => span(b) - span(a))) { const g = fromMoment(x, back); if (g) return g; }
    const segs = video ? txSegs(tx) : [];
    const hit = segs.findIndex((x) => x.end_ms > start && x.start_ms < end);
    if (hit >= 0) { const g = txPassage(hid, tx, segs, hit, end, back); if (g) return g; }
    /* nothing said in [start, end]: the nearest recorded moment, pointer passage or transcript passage of this hearing */
    const opts = [
      ...moms.map((x) => ({ x, d: near(x.start_ms, x.end_ms, start, end), r: 0, go: () => fromMoment(x, back) })),
      ...own.filter((p) => SG.clock.isPast(p.ends_at || p.at)).map((x) => ({ x, d: near(x.start_ms, x.end_ms, start, end), r: 1, go: () => fromPointer(x, tx, back) })),
      ...segs.map((x, k) => ({ x, d: near(x.start_ms, x.end_ms, start, end), r: 2, go: () => txPassage(hid, tx, segs, k, x.end_ms, back) })),
    ].sort((a, b) => a.d - b.d || a.r - b.r);
    for (const o of opts) { const g = o.go(); if (g) return g; }
    return { state: "noPreview" };
  };

  /* word times: words are timed from the start of the moment's own video, which starts cut_offset_ms into the hearing.
     Anchor on the hearing's video start (m.at is rounded to the second) so a shown time and its ?t= link agree. */
  const BASE = new WeakMap();
  const base = (m) => {
    if (m.live) return m.base || 0;
    let b = BASE.get(m);
    if (b == null) {
      let t0 = NaN;
      try { const h = SG.db.hearing(m.hearing_id); t0 = h && h.t0 && h.t0.at ? ms(h.t0.at) : NaN; } catch (e) { t0 = NaN; }
      b = isFinite(t0) ? t0 + m.cut_offset_ms : ms(m.at) - (m.start_ms - m.cut_offset_ms);
      BASE.set(m, b);
    }
    return b;
  };
  L.abs = (m, i) => base(m) + m.words[i].s;
  L.absEnd = (m, i) => base(m) + m.words[i].e;
  L.dur = (m, a, b) => Math.max(0, m.words[b].e - m.words[a].s);

  const isEnd = (L.isEnd = (w) => {
    const t = String((w && w.w) || "").trim();
    if (!/[.?!]["'”’)\]]*$/.test(t)) return false;
    const n = norm(t);
    return !!n && !ABBR.has(n) && !(n.length === 1 && /[a-z]/.test(n));
  });
  L.sentenceStart = (m, i) => { let j = Math.max(0, Math.min(i, m.words.length - 1)); while (j > 0 && !isEnd(m.words[j - 1])) j--; return j; };
  L.sentenceEnd = (m, i) => { const n = m.words.length; let j = Math.max(0, Math.min(i, n - 1)); while (j < n - 1 && !isEnd(m.words[j])) j++; return j; };

  /* the words on show: the selection plus a little either side, cut at sentence ends; earlier and later widen it */
  L.window = (m, a, b, pad = 12) => ({ lo: L.sentenceStart(m, a - pad), hi: L.sentenceEnd(m, b + pad) });
  L.earlier = (m, lo, step = 24) => L.sentenceStart(m, lo - step);
  L.later = (m, hi, step = 24) => L.sentenceEnd(m, hi + step);

  L.paragraphs = (m, lo, hi, min = 14) => {
    const out = [];
    let s = lo;
    for (let i = lo; i <= hi; i++) if ((isEnd(m.words[i]) && i - s + 1 >= min) || i === hi) { out.push([s, i]); s = i + 1; }
    return out;
  };

  /* keep a selection inside the moment and under 1:30, holding the anchored end still */
  L.clamp = (m, a, b, keep = "a") => {
    const n = m.words.length;
    a = Math.max(0, Math.min(n - 1, a | 0));
    b = Math.max(0, Math.min(n - 1, b | 0));
    if (a > b) { const t = a; a = b; b = t; }
    while (b > a && L.dur(m, a, b) > CAP) { if (keep === "a") b--; else a++; }
    return { a, b };
  };

  /* the opening selection: the longest part of the moment's checked excerpt, found word for word */
  L.defaultSel = (m) => {
    const toks = [];
    m.words.forEach((w, i) => { const t = norm(w.w); if (t) toks.push([i, t]); });
    const parts = String(m.excerpt || "").split(/\s*(?:\.\.\.|…)\s*/).map((p) => p.trim()).filter(Boolean);
    let best = null;
    for (const p of parts) {
      const q = p.split(/\s+/).map(norm).filter(Boolean);
      if (!q.length) continue;
      for (let k = 0; k + q.length <= toks.length; k++) {
        let ok = true;
        for (let j = 0; j < q.length; j++) if (toks[k + j][1] !== q[j]) { ok = false; break; }
        if (!ok) continue;
        const a = toks[k][0], b = toks[k + q.length - 1][0];
        if (!best || b - a > best.b - best.a) best = { a, b };
        break;
      }
    }
    if (!best) best = { a: 0, b: L.sentenceEnd(m, Math.min(m.words.length - 1, 8)) };
    return L.clamp(m, best.a, best.b, "a");
  };

  L.quote = (m, a, b) => { const out = []; for (let i = a; i <= b; i++) { const w = word(m, i); if (w) out.push(w); } return out.join(" "); };
  /* the words as said, whatever the captions say: the post text and the saved clip quote the record */
  L.saidQuote = (m, a, b) => L.quote({ ...m, edits: null }, a, b);
  L.hearingT = (m, a) => Math.floor((m.cut_offset_ms + m.words[a].s) / 1000);
  /* the hearing's own public video from the record (cited by the hearing's source id), at the clip's first word.
     Never this page's address: a local or app route means nothing to a reader, so with no public video the post
     names the hearing and the time and leaves the link out */
  L.link = (m, a) => {
    let h = null;
    try { h = SG.db.hearing(m.hearing_ref || m.hearing_id); } catch (e) { h = null; }
    const url = String((m.full_hearing && m.full_hearing.url) || (h && h.video_url) || "");
    if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1|\/#\//i.test(url)) return "";
    if (h && h.video_verified && h.video_verified.ok === false) return "";
    return `${url}#t=${L.hearingT(m, a)}`;
  };
  L.hearingName = (m) => {
    /* rule 35: one name per room; a post is read outside the app, so the long form ("Arkansas House floor") */
    let said = "";
    try { said = SG.say ? SG.say.text("room", m.hearing_id || m.hearing_ref, { long: true }) : ""; } catch (e) { said = ""; }
    if (said) return said;
    let h = null;
    try { h = SG.db.hearing(m.hearing_ref || m.hearing_id); } catch (e) { h = null; }
    const t = String((h && (h.title_plain || h.title)) || m.hearing_title || "").trim();
    const ch = String(m.chamber_name || "").trim();
    if (!t) return L.place(m);
    return ch && t.toLowerCase().startsWith(ch.toLowerCase()) ? `Arkansas ${t}` : `${t}, ${L.place(m)}`;
  };

  let FMT = null;
  L.clockS = (t) => {
    try {
      FMT = FMT || new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
      return FMT.format(new Date(t)).replace(/[  ]/g, " ");
    } catch (e) { return SG.time.clock(t); }
  };
  /* a span of time as m:ss, or h:mm:ss past an hour */
  L.span = (d) => {
    const s = Math.max(0, Math.round(d / 1000)), h = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return h ? `${h}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${mm}:${String(ss).padStart(2, "0")}`;
  };
  L.secs = (d) => Math.round(Math.max(0, d) / 1000);

  /* a live moment whose hearing has no wall-clock start in this app: its times read as time into the hearing */
  L.rel = (m) => !!(m && m.live && !m.base);
  /* the card's date and time line: "Fri, Nov 6, 2026, 9:12 AM", or "Wed, Nov 11, 2026, 1:02:13 in" when only the
     hearing's own clock is known */
  L.stamp = (m, a) => {
    if (L.rel(m)) {
      let day = "";
      try { day = m.date ? SG.time.long(`${m.date}T12:00:00-06:00`) : ""; } catch (e) { day = m.date || ""; }
      return [day, `${L.span(m.words[a].s)} in`].filter(Boolean).join(", ");
    }
    const t = L.abs(m, a);
    return `${SG.time.long(t)}, ${SG.time.clock(t)}`;
  };
  /* a live moment names the speaker of the selection's first word, since a window can hold several speakers */
  L.liveSpeaker = (m, a) => {
    if (!m || !m.live || !m.segOf || !SG.clipapi) return false;
    const seg = m.segOf(a) || {};
    const sp = SG.clipapi.person(seg.speaker);
    const key = (sp && (sp.legislatorId || sp.display_name)) || "";
    const was = (m.speaker && (m.speaker.legislatorId || m.speaker.display_name)) || "";
    m.speaker = sp;
    m.speaker_name = sp ? sp.display_name : "";
    m.speaker_status = seg.speaker ? seg.speaker.status : "unidentified";
    m.speaker_src = sp && sp.src ? sp.src : [];
    return key !== was;
  };

  L.place = (m) => `Arkansas ${m.chamber_name || ""}`.trim();
  /* the card file's name: what Download saves and what Share attaches */
  L.fileName = (m, ext = "png") => `clip-${(m.speaker || {}).slug || "moment"}-${String(m.at || m.date || "").slice(0, 10)}.${ext}`;
  /* the post names the hearing and the time to the minute; the clip travels as the card file, never as a video host's address */
  /* prose (kit-ui): decimal points open up, so "3.7" never reads "37" at 13 px; plain escape before the kit has it */
  const pz = (t) => (typeof ui.prose === "function" ? ui.prose(t) : esc(t));
  L.postText = (m, a, b) => {
    const sp = m.speaker || {}, t = L.abs(m, a);
    return [
      `“${L.saidQuote(m, a, b)}”`,
      [sp.display_name || m.speaker_name, sp.district_label].filter(Boolean).join(", "),
      `${L.hearingName(m)} · ${L.stamp(m, a)}`,
    ].filter(Boolean).join("\n");
  };

  /* source ids for each piece of the clip, so every printed fact points at its record */
  L.ids = (m) => {
    const t0 = "derived:t0-" + String(m.hearing_id).slice(0, 8);
    const segs = (m.src || []).filter((i) => /^seg:/.test(i));
    return {
      words: ui.ids(m.caption_src, segs, m.timing_src),
      time: ui.ids(m.timing_src, t0),
      place: ui.ids(m.hearing_ref, t0),
      speaker: ui.ids(m.speaker_src),
      leg: ui.ids(m.speaker && m.speaker.src),
      video: ui.ids(m.video_src, m.id),
      moment: ui.ids(m.id),
      post: ui.ids(m.caption_src, segs, m.speaker_src, m.timing_src, t0, m.hearing_ref),
    };
  };

  L.confirmed = (m) => /^confirmed/i.test((m && m.speaker_status) || "");

  /* quote size: the largest type step that fits the card, else the smallest with a fade */
  L.fitQuote = (card) => {
    const q = card && card.querySelector(".clip-quote");
    /* broadcast captions come in chunks sized for the frame (L.chunks), so only the editorial quote is fitted */
    if (!q || card.dataset.style === "broadcast") return;
    const steps = card.dataset.video === "off" ? ["t-52", "t-40", "t-30", "t-26", "t-22", "t-19", "t-17", "t-15"]
      : card.dataset.layout === "wide" ? ["t-30", "t-26", "t-22", "t-19", "t-17", "t-15"] : ["t-40", "t-30", "t-26", "t-22", "t-19", "t-17", "t-15"];
    q.removeAttribute("data-over");
    for (const s of steps) {
      q.style.setProperty("--clip-fs", `var(--${s})`);
      q.dataset.fs = s;
      if (q.scrollHeight <= q.clientHeight + 1) return;
    }
    q.setAttribute("data-over", "");
  };

  /* ---------- the card actions: Play, Clip and Share under every moment card and clip in Watch ---------- */
  /* Clip on a plan without clips opens the upgrade instead of the stage, so a reader can still watch anything */
  L.upgrade = () => (SG.ui && SG.ui.openUpgradeModal ? SG.ui.openUpgradeModal("clips") : SG.go("#/upgrade?stream=pro&from=clips"));
  L.absUrl = (h) => (/^https?:/.test(String(h || "")) ? String(h) : `${location.origin}${location.pathname}${h || ""}`);
  /* Share hands the link to the share sheet where there is one, else copies it */
  L.shareLink = (btn, url, title) => {
    const said = (r) => {
      if (r === "copied" || r === true) ui.toast("Link copied", { icon: "check", from: btn });
      else if (r === false) ui.toast("Copy is blocked in this browser", { icon: "x", from: btn });
    };
    if (SG.native && SG.native.share) return SG.native.share({ title: title || "StateGov", url }).then(said, () => said(false));
    const cb = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url).then(() => true, () => false) : Promise.resolve(false);
    return cb.then(said);
  };
  /* o: { play: href, clip: href or "" (no clips on this plan), share: href, title, label, small } */
  L.acts = (o) => {
    const pill = (cls, icon, label, attrs) => `${attrs}class="clip-act${cls}">${ui.icon(icon)}<span>${esc(label)}</span>`;
    const gateClips = !!(SG.features && typeof SG.features.isCommercialGate === "function" && SG.features.isCommercialGate("clips"));
    return `<span class="clip-acts${o.small ? " clip-acts--s" : ""}" role="group" aria-label="${esc(o.label || "Moment")}">` +
      (o.play ? `<a ${pill(" clip-act--play", "play", "Play", `href="${esc(o.play)}" `)}</a>` : "") +
      (o.clip ? `<a ${pill("", "clip", "Clip", `href="${esc(o.clip)}" `)}</a>`
        : o.clip === "" && gateClips ? `<button type="button" ${pill(" clip-act--pro", "clip", "Clip", 'data-clip-act="upgrade" ')}<b class="clip-act-pro" data-ui>Pro</b></button>` : "") +
      (o.share ? `<button type="button" ${pill("", "share", "Share", `data-clip-act="share" data-url="${esc(o.share)}" data-title="${esc(o.title || "")}" `)}</button>` : "") +
      `</span>`;
  };
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest("[data-clip-act]");
    if (!b) return;
    const k = b.getAttribute("data-clip-act");
    if (k === "upgrade") { e.preventDefault(); L.upgrade(); }
    else if (k === "share") { e.preventDefault(); L.shareLink(b, L.absUrl(b.getAttribute("data-url")), b.getAttribute("data-title")); }
  });

  /* ---------- W106D: what the studio and Your clips both do with a finished clip ----------
     One copy, one save and one share, so the two pages never drift apart. Nothing here publishes: a share hands over the
     file the reader already holds, else a link that is already on, else the post text. */
  L.copyText = (text) => {
    const fallback = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e) { return false; }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => fallback());
    return Promise.resolve(fallback());
  };
  L.saveFile = (href, name) => {
    const a = document.createElement("a");
    a.href = href;
    if (name) a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  /* resolves "shared", "link" (the link was copied), "text" (the post text was copied), "blocked" or "" (the reader closed the sheet) */
  L.shareClip = (o = {}) => {
    const copy = () => L.copyText(o.url || o.text || "").then((ok) => (ok ? (o.url ? "link" : "text") : "blocked"));
    const gone = (e) => (e && e.name === "AbortError" ? "" : copy());
    let fileOk = false;
    try { fileOk = !!(o.file && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [o.file] })); } catch (e) { fileOk = false; }
    if (fileOk && o.files !== false) return navigator.share({ files: [o.file], title: o.title, text: o.text }).then(() => "shared", gone);
    if (o.url && typeof navigator.share === "function") return navigator.share({ title: o.title, text: String(o.text || "").replace(o.url, "").trim(), url: o.url }).then(() => "shared", gone);
    const nat = SG.native;
    if (nat && nat.available && typeof nat.share === "function") return nat.share({ title: o.title, text: o.text }).then((r) => (r === "copied" ? "text" : "shared"), copy);
    return copy();
  };
  L.SHARE_SAY = { link: "Link copied", text: "Post text copied", blocked: "Copy is blocked in this browser" };
  /* the frame a finished clip sits in: tall (9:16), wide (16:9) or square (1:1) */
  L.shapeOf = (api) => L.layoutOf(api);

  /* ---------- formats: the card's export size, the clip service's layout name and the PNG width ---------- */
  L.FORMATS = {
    tall: { w: 360, h: 640, api: "9x16", ratio: "9:16", name: "Vertical", png: 1080 },
    wide: { w: 640, h: 360, api: "16x9", ratio: "16:9", name: "Widescreen", png: 1920 },
    square: { w: 480, h: 480, api: "1x1", ratio: "1:1", name: "Editorial", png: 1080 },
  };
  L.fmt = (layout) => L.FORMATS[layout] || L.FORMATS.tall;
  L.layoutOf = (api) => (api === "1x1" ? "square" : api === "16x9" ? "wide" : "tall");
  L.ratioOf = (api) => L.fmt(L.layoutOf(api)).ratio;
  /* 1:1 is always the editorial card; 9:16 and 16:9 take either presentation, broadcast by default */
  L.styleOf = (layout, style) => (layout === "square" || style === "editorial" ? "editorial" : "broadcast");
  L.STYLES = [{ value: "broadcast", label: "Broadcast" }, { value: "editorial", label: "Editorial" }];
  /* W106D: the three named caption styles. Clean Editorial is the quote card (the editorial engine). Broadcast
     Lower-Third is the room full bleed with the lower third and running captions. Bold Highlight is the room full
     bleed with a few large words at a time, the word being said lit. 1:1 is always Clean Editorial. */
  L.CAPS = [{ value: "clean", label: "Clean Editorial" }, { value: "bold", label: "Bold Highlight" }, { value: "l3", label: "Broadcast Lower-Third" }];
  L.capOf = (layout, cap) => (layout === "square" ? "clean" : L.CAPS.some((x) => x.value === cap) ? cap : "l3");
  L.capName = (cap) => (L.CAPS.find((x) => x.value === cap) || L.CAPS[2]).label;
  L.engineOf = (cap) => (cap === "clean" ? "editorial" : "broadcast");
  /* a clip the service or an older build made names its engine, not a caption style */
  L.capFrom = (r) => (r && L.CAPS.some((x) => x.value === r.cap) ? r.cap : r && r.style === "broadcast" ? "l3" : "clean");

  /* broadcast captions: the selection's words in short runs sized for the frame, broken at sentence ends and, once a
     run is most of a line, at a comma. [first, last] word index pairs; a word left out of the captions is skipped */
  L.CAP_CHARS = { tall: 24, wide: 46, square: 34 };
  L.CAP_CHARS_BOLD = { tall: 13, wide: 20, square: 16 };
  L.chunks = (m, a, b, layout, cap) => {
    const max = (cap === "bold" ? L.CAP_CHARS_BOLD : L.CAP_CHARS)[layout] || 24, out = [];
    let s = -1, last = -1, len = 0;
    for (let i = a; i <= b; i++) {
      const w = word(m, i);
      if (!w) continue;
      if (s >= 0 && len + 1 + w.length > max) { out.push([s, last]); s = -1; }
      if (s < 0) { s = i; len = w.length; } else len += 1 + w.length;
      last = i;
      if (isEnd(m.words[i]) || (/[,;:]["”’)]*$/.test(w) && len > max * 0.55)) { out.push([s, i]); s = -1; }
    }
    if (s >= 0) out.push([s, last]);
    return out.length ? out : (b >= a ? [[a, b]] : []);
  };
  /* which caption run holds word i: the last run that starts at or before it */
  L.chunkOf = (chunks, i) => { let k = 0; for (let j = 0; j < chunks.length; j++) if (chunks[j][0] <= i) k = j; return k; };

  /* the bill on the floor in this moment, as its short number (HB1001), for the broadcast source line */
  L.billTag = (m) => { const r = (m && m.bills && m.bills[0]) || ""; return r ? String(r).split(":").pop().replace(/\s+/g, "") : ""; };
  /* the day of the clip's first word, short ("Nov 12, 2026") */
  L.day = (m, a) => {
    try { return L.rel(m) ? (m.date ? SG.time.date(`${m.date}T12:00:00-06:00`) : "") : SG.time.date(L.abs(m, a)); } catch (e) { return ""; }
  };

  /* ---------- the timeline: what the deck under the stage draws ----------
     The track spans the whole moment when it runs three minutes or less, else the words on show (lo to hi), so a
     handle is always big enough to grab. Times are milliseconds on the moment's own word clock. */
  L.domain = (m, lo, hi) => {
    const n = m.words.length, all = m.words[n - 1].e - m.words[0].s;
    if (all <= 180000 || lo == null || hi == null) return { s: m.words[0].s, e: m.words[n - 1].e };
    return { s: m.words[Math.max(0, lo)].s, e: m.words[Math.min(n - 1, hi)].e };
  };
  const pctIn = (d, t) => Math.max(0, Math.min(100, ((t - d.s) / Math.max(1, d.e - d.s)) * 100));
  L.pctIn = pctIn;
  /* speech density across the track: characters said per slice, from the word timing (no audio is read) */
  L.wave = (m, d, n = 72) => {
    const out = new Array(n).fill(0), span = Math.max(1, d.e - d.s);
    m.words.forEach((w) => {
      if (w.e < d.s || w.s > d.e) return;
      const k = Math.max(0, Math.min(n - 1, Math.floor(((w.s + w.e) / 2 - d.s) / span * n)));
      out[k] += String(w.w || "").length + 1;
    });
    const top = Math.max(1, ...out);
    return out.map((v) => v / top);
  };
  /* the nearest word to time t: by its start for the In handle, by its end for the Out handle */
  L.wordAt = (m, t, end, lo = 0, hi = m.words.length - 1) => {
    let best = lo, bd = Infinity;
    for (let i = lo; i <= hi; i++) {
      const d = Math.abs((end === "b" ? m.words[i].e : m.words[i].s) - t);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  /* ---------- blocks ---------- */
  const LOOKS = [{ value: "paper", label: "Paper" }, { value: "walnut", label: "Walnut" }, { value: "slate", label: "Slate" }];
  const lookName = (v) => (LOOKS.find((x) => x.value === v) || LOOKS[0]).label;
  L.LOOKS = LOOKS;
  L.lookName = lookName;

  /* the card, drawn at its export size: 9:16 (360 x 640), 16:9 (640 x 360) or 1:1 (480 x 480).
     Broadcast (9:16 and 16:9): the room video full bleed, a lower third (portrait, name, district, room and bill) and
     captions that run word by word as it plays. Editorial: the room video over (or, at 16:9, beside) the verbatim
     quote, the speaker and the source bar, in Paper, Walnut or Slate. */
  ui.clipCard = (m, o = {}) => {
    if (!m || !m.words || !m.words.length) return "";
    const I = L.ids(m), sp = m.speaker || {};
    const sel = o.a != null && o.b != null ? { a: o.a, b: o.b } : L.defaultSel(m);
    const layout = L.FORMATS[o.layout] ? o.layout : "tall";
    /* o.cap names the caption style (clean, bold, l3); a caller that still passes o.style gets its engine's own */
    const cap = o.cap ? L.capOf(layout, o.cap) : L.styleOf(layout, o.style) === "broadcast" ? "l3" : "clean";
    const style = L.engineOf(cap), bc = style === "broadcast", bold = cap === "bold";
    const look = o.look === "walnut" || o.look === "slate" ? o.look : "paper";
    const video = bc || o.video !== false, brand = o.brand !== false, caps = o.caps !== false;
    /* the nameplate: only for a speaker a person confirmed, and only while the reader keeps it on */
    const named = !!(sp.display_name || m.speaker_name) && o.plate !== false;
    const chunks = bc ? L.chunks(m, sel.a, sel.b, layout, cap) : null;
    const kAt = (i) => (chunks ? L.chunkOf(chunks, i) : 0);
    const kA = (k) => (chunks ? ` data-k="${k}"` : "");
    const on = (k) => (chunks && k === 0 ? " is-k" : "");
    const words = [];
    for (let i = sel.a; i <= sel.b; i++) {
      const w = word(m, i);
      if (w) { const k = kAt(i); words.push(`<span class="clip-cw${on(k)}" data-i="${i}"${kA(k)}>${pz(w)}</span>`); }
    }
    /* OWN-O15 (rule 23): a selection that starts or stops inside a sentence carries the cut mark at that end, so the card
       never passes a cut ("will only provide about $50") off as the speaker's whole sentence */
    const ends = (i) => /[.?!]["”’)]*$/.test(said(m, i));
    const cut = (k) => `<span class="clip-cut${on(k)}" data-ui${kA(k)} aria-hidden="true">…</span>`;
    if (words.length && sel.a > 0 && !ends(sel.a - 1)) words[0] = cut(0) + words[0];
    if (words.length && sel.b < m.words.length - 1 && !ends(sel.b)) words[words.length - 1] += cut(kAt(sel.b));
    const senate = /senate/i.test(m.chamber_name || "");
    /* the speaker's own frame when the moment's poster is a slate or the room before they spoke (rule 4) */
    const T = (SG.lane || {}).today;
    let fr = null;
    try { fr = T && typeof T.frameOf === "function" ? T.frameOf(m) : null; } catch (e) { fr = null; }
    const poster = fr && fr.file ? fr.file : m.poster;
    const still = o.still && poster ? `<img class="clip-still" src="${esc(poster)}" alt="" decoding="async"${fr && fr.pos ? ` style="object-position:${esc(fr.pos)}"` : ""}>` : "";
    const tap = o.tap ? ` data-clip="play" data-tap role="button" tabindex="0" aria-label="Play the selection"` : "";
    const vid = video ? `<div class="clip-vid" data-chamber="${senate ? "senate" : "house"}"${srcA(I.video)}${tap}>${still}${o.tap ? `<span class="clip-vplay" aria-hidden="true">${ui.icon("play")}</span>` : ""}</div>` : "";
    const quote = `<blockquote class="clip-quote" data-quote${L.editedIn(m, sel.a, sel.b) ? " data-edited" : ""}${srcA(I.words)}>${words.join(" ")}</blockquote>`;
    const name = `<span class="clip-name" data-paint${srcA(I.speaker)}>${esc(sp.display_name || m.speaker_name || "")}</span>`;
    const dist = sp.district_label ? `<span class="clip-dist" data-paint${srcA(I.leg)}>${esc(sp.district_label)}</span>` : "";
    const brandEl = brand ? `<span class="clip-brand" data-paint-bg>${ui.mark(18).replace('class="sg-mark"', 'class="clip-mark"')}<span data-paint data-ui>StateGov</span></span>` : "";
    /* paper is the light palette and the fields the dark one in either app theme, so the card exports the same */
    const theme = bc || look !== "paper" ? "dark" : "light";
    const head = `<article class="clip-card" data-layout="${layout}" data-style="${style}" data-cap="${cap}" data-plate="${named ? "on" : "off"}" data-look="${look}" data-video="${video ? "on" : "off"}" data-brand="${brand ? "on" : "off"}" data-caps="${caps ? "on" : "off"}" data-theme="${theme}"${srcA(I.moment)} aria-label="Clip preview">`;
    if (bc) {
      const bill = L.billTag(m), day = L.day(m, sel.a);
      const line = [L.place(m), bill || day].filter(Boolean).join(" · ");
      const src = `<span class="clip-chy-src" data-paint${srcA(ui.ids(I.place, bill ? m.bill_src : []))}>${esc(line)}</span>`;
      /* with no nameplate the lower third is the source line alone: never an empty portrait beside an empty name */
      const chy = bold
        ? (named ? `<div class="clip-plate" data-paint-bg>${name}${dist ? `<span class="clip-plate-d" data-paint${srcA(I.leg)}>${esc(sp.district_label)}</span>` : ""}</div>` : "")
        : named
          ? `<div class="clip-chy" data-paint-bg${look === "paper" ? ' data-theme="light"' : ""}>` +
            `<i class="clip-chy-rule" data-paint-bg aria-hidden="true"></i>` +
            ui.portrait(sp, { size: "l", cls: "clip-pt", square: true }) +
            `<span class="clip-chy-t">${name}${dist}${src}</span></div>`
          : `<div class="clip-chy clip-chy--src" data-paint-bg${look === "paper" ? ' data-theme="light"' : ""}><i class="clip-chy-rule" data-paint-bg aria-hidden="true"></i><span class="clip-chy-t">${src}</span></div>`;
      return head + vid +
        `<i class="clip-scrim" data-paint-bg aria-hidden="true"></i>` +
        `<div class="clip-top">${brandEl}${day ? `<span class="clip-when" data-paint${srcA(I.time)}>${esc(day)}</span>` : ""}</div>` +
        `<div class="clip-low">` +
          `<div class="clip-cap" data-paint-bg${caps ? "" : " hidden"}>${quote}</div>` + chy +
        `</div></article>`;
    }
    return head + vid +
      `<div class="clip-body">` +
        `<div class="clip-qbox"><i class="clip-qbar" data-paint-bg aria-hidden="true"></i>${quote}</div>` +
        /* no speaker row when nobody is named (a transcript passage with an unconfirmed voice), so no empty portrait */
        (named ? `<div class="clip-spk">${ui.portrait(sp, { size: "l", cls: "clip-pt" })}<div class="clip-spk-t">${name}${dist}</div></div>` : "") +
      `</div>` +
      `<footer class="clip-bar"><span class="clip-src"><span class="clip-src-1" data-paint${srcA(I.place)}>${esc(L.hearingName(m))}</span>` +
        `<span class="clip-src-2" data-paint${srcA(I.time)}>${esc(L.stamp(m, sel.a))}</span></span>` +
        brandEl +
      `</footer></article>`;
  };

  /* the words of the moment, in timed paragraphs, with the selection washed in spruce */
  ui.clipWords = (m, o = {}) => {
    const n = m.words.length, I = L.ids(m);
    const a = o.a != null ? o.a : 0, b = o.b != null ? o.b : -1, pend = o.pending != null ? o.pending : null;
    const lo = o.lo != null ? o.lo : 0, hi = o.hi != null ? o.hi : n - 1;
    const inSel = (i) => (pend != null ? i === pend : i >= a && i <= b);
    /* o.edit: the wording step. A changed word shows its new wording (the record's word on hover); a word left out
       shows struck through, so the reader always sees what was said */
    const paras = L.paragraphs(m, lo, hi).map(([s, e]) => {
      const t = L.abs(m, s), ws = [];
      for (let i = s; i <= e; i++) {
        const c = ["clip-w"];
        if (inSel(i)) c.push("is-in");
        if (pend != null && i === pend) c.push("is-a", "is-b", "is-pend");
        else if (b >= a) { if (i === a) c.push("is-a"); if (i === b) c.push("is-b"); }
        const ed = L.isEdited(m, i), gone = ed && !word(m, i);
        if (ed) c.push(gone ? "is-del" : "is-ed");
        if (i > s) ws.push(`<span class="clip-sp${inSel(i) && inSel(i - 1) ? " is-in" : ""}"> </span>`);
        const tip = ed ? ` title="${esc(`Said: ${said(m, i)}`)}"` : "";
        const tap = o.edit && inSel(i) ? ` role="button" tabindex="0" aria-label="${esc(`Change the word ${word(m, i) || said(m, i)}`)}"` : "";
        ws.push(`<span class="${c.join(" ")}" data-clip-w="${i}"${tip}${tap}>${pz(gone ? said(m, i) : word(m, i))}</span>`);
      }
      const tt = L.rel(m) ? L.span(m.words[s].s) : L.clockS(t).replace(/\s?[AP]M$/, "");
      return `<p class="clip-para"><time class="clip-para-t"${L.rel(m) ? "" : ` datetime="${esc(new Date(t).toISOString())}"`}${srcA(I.time)}>${esc(tt)}</time>` +
        `<span class="clip-para-w"${srcA(I.words)}>${ws.join("")}</span></p>`;
    }).join("");
    /* W106I: the edges of the moment need no label; only the way to more words shows */
    const top = lo > 0 ? `<button class="clip-more" type="button" data-clip="earlier">${ui.icon("arrow-up")}<span data-ui>Earlier words</span></button>` : "";
    const bot = hi < n - 1 ? `<button class="clip-more" type="button" data-clip="later">${ui.icon("arrow-up")}<span data-ui>Later words</span></button>` : "";
    return `<div class="clip-words${o.edit ? " is-editing" : ""}" role="group" aria-label="Words in this moment">${top}${paras}${bot}</div>`;
  };

  /* how long the selection runs, against the 1:30 cap: one quiet line over the words */
  ui.clipMeter = (m, o = {}) => {
    const I = L.ids(m);
    /* OWN-O26: a first word picked and no end yet: the line asks for the end word instead of the length */
    if (o.pending != null) {
      return `<div class="clip-meter is-pend" role="group" aria-label="Clip length">` +
        `<p class="clip-meter-t"><span class="clip-meter-pend" data-ui>Pick an end word</span>` +
        `<span class="clip-meter-l" data-ui>Up to <span class="clip-num">${L.span(CAP)}</span></span></p></div>`;
    }
    const durMs = o.startMs != null && o.endMs != null ? Math.max(0, o.endMs - o.startMs) : L.dur(m, o.a, o.b);
    const used = L.secs(durMs), left = Math.max(0, CAP / 1000 - used);
    return `<div class="clip-meter${left <= 10 ? " is-near" : ""}" role="group" aria-label="Clip length">` +
      `<p class="clip-meter-t"><span${srcA(I.time)}><b class="clip-num">${L.span(used * 1000)}</b><span class="clip-meter-sel"> selected</span></span>` +
      `<span class="clip-meter-l" data-ui>Up to <span class="clip-num">${L.span(CAP)}</span></span></p></div>`;
  };

  /* Fine trim, opened on demand: the start and the end each move 0.5 s or one word at a time (keys [ ] and { }, or Alt and
     Shift with the arrows, do the same), and the turn's first or last sentence. One stepper per end, never a wall of boxes */
  ui.clipNudge = (o = {}) => {
    const keyOf = (keys) => esc(SG.singleKeys() ? keys : keys.replace(/^\S+ /, ""));
    const word = (end, dir, label, keys) =>
      `<button class="cs-step-b" type="button" data-clip="nudge" data-end="${end}" data-dir="${dir}" aria-label="${esc(label)}" aria-keyshortcuts="${keyOf(keys)}" title="${esc(label)}">${ui.icon("chev-r", dir < 0 ? "cs-step-flip" : "")}</button>`;
    const half = (end, msVal, label, text) =>
      `<button class="cs-step-b cs-step-b--ms" type="button" data-clip="nudge-ms" data-end="${end}" data-ms="${msVal}" aria-label="${esc(`${text}: ${label}`)}" title="${esc(label)}"><span class="clip-num" data-ui>${text}</span></button>`;
    const row = (end, name, keysA, keysB) => {
      const lc = name.toLowerCase();
      return `<div class="cs-fine-row"><span class="cs-fine-l" data-ui>${name}</span>` +
        `<span class="cs-step" role="group" aria-label="${esc(`Move the ${lc}`)}">` +
        half(end, -500, `${name} 0.5 seconds earlier`, "-0.5s") +
        word(end, -1, `${name} one word earlier`, keysA) +
        word(end, 1, `${name} one word later`, keysB) +
        half(end, 500, `${name} 0.5 seconds later`, "+0.5s") + `</span></div>`;
    };
    const sent = o.sentences === false ? "" : `<div class="cs-fine-row"><span class="cs-fine-l" data-ui>Sentence</span><span class="cs-fine-s">` +
      `<button class="cs-pill cs-pill--s" type="button" data-clip="trim" data-val="first" aria-label="First sentence"><span data-ui>First</span></button>` +
      `<button class="cs-pill cs-pill--s" type="button" data-clip="trim" data-val="last" aria-label="Last sentence"><span data-ui>Last</span></button></span></div>`;
    return `<div class="cs-fine" role="group" aria-label="Fine trim">` +
      row("a", "Start", "[ Alt+ArrowLeft", "] Alt+ArrowRight") +
      row("b", "End", "Shift+[ Shift+ArrowLeft", "Shift+] Shift+ArrowRight") +
      sent + `</div>`;
  };

  /* who is speaking: a compact row that opens the sheet, or the sheet body itself.
     W106D: an unconfirmed name is a voice match, said so with a badge. Confirming it names the speaker on this reader's
     clips only: the public transcript and the member's record keep what they say (the row carries the action) */
  ui.clipWho = (m, o = {}) => {
    const sp = m.speaker || {}, I = L.ids(m), ok = L.confirmed(m);
    const named = !!(sp.display_name || m.speaker_name);
    /* a live moment: the transcript's guess until the reader confirms it */
    const stLabel = ok ? "Speaker confirmed" : !m.live ? "Not confirmed" : named ? "Voice match" : "Speaker not named";
    const badge = ok ? `<span class="clip-whobtn-s is-ok"${srcA(I.moment)}><span class="clip-ic">${ui.icon("check")}</span>${stLabel}</span>`
      : `<span class="clip-whobtn-s"${srcA(I.moment)}><span class="clip-vm${named && m.live ? " is-vm" : ""}" data-ui>${stLabel}</span></span>`;
    if (!o.sheet) {
      /* W106I: the speaker's own row: a face (or their initials), the name and its state, then one quiet action. Confirm
         (or Edit speaker, once confirmed) names them on this clip only */
      const act = !m.live || o.confirm === false ? ""
        : !ok ? ui.button(named ? "Confirm" : "Name speaker", { kind: "secondary", size: "s", cls: "clip-whoc", attrs: `data-clip="confirm"${named ? ' aria-label="Confirm speaker"' : ""}` })
        : `<button class="clip-textbtn clip-whoe" type="button" data-clip="respeak">Edit speaker</button>`;
      const nm = sp.display_name || m.speaker_name || "";
      const ini = nm.replace(/^(Rep|Sen|Gov|Lt|Mr|Mrs|Ms|Dr)\.?\s+/i, "").split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c) => /[a-z]/i.test(c));
      const face = sp.portrait && (sp.portrait.thumb || sp.portrait.file || sp.portrait.full) ? ui.portrait(sp, { size: "s", alt: "", cls: "clip-whoav" })
        : `<span class="clip-whoav clip-whoav--i" aria-hidden="true">${ini.length ? esc((ini[0] + (ini.length > 1 ? ini[ini.length - 1] : "")).toUpperCase()) : ui.icon("person")}</span>`;
      return `<div class="clip-whorow"><button class="clip-whobtn" type="button" data-clip="who" aria-haspopup="dialog">` +
        face +
        `<span class="clip-whobtn-t"><span class="clip-whobtn-n"${srcA(I.speaker)}>${esc(nm || (m.live ? "Unnamed speaker" : ""))}</span>${badge}</span>` +
        `</button>${act}</div>`;
    }
    return `<div class="clip-who">` +
      `<div class="clip-who-id">${ui.portrait(sp, { size: "l" })}<div class="clip-who-tx">` +
        `<p class="clip-who-n"${srcA(I.speaker)}>${esc(sp.display_name || m.speaker_name || "")}</p>` +
        (sp.district_label ? `<p class="clip-who-d"${srcA(I.leg)}>${esc(sp.district_label)}</p>` : "") +
        `<p class="clip-who-st${ok ? " is-ok" : ""}"${srcA(I.moment)}><span class="clip-ic">${ui.icon(ok ? "check" : m.live ? "person" : "x")}</span><span>${m.live ? stLabel : ok ? "Speaker confirmed" : "Speaker not confirmed"}</span></p>` +
      `</div></div>` +
      `<div class="clip-who-acts">${sp.route && allow(sp.route) ? ui.button("Open profile", { kind: "secondary", icon: "person", href: sp.route }) : ""}</div>` +
      `</div>`;
  };

  /* the Look tab: theme, captions on or off (the two video styles), room video (Clean Editorial) and the source mark.
     Format, the caption style, the nameplate and the reframe live under the stage (ui.clipFormat). */
  ui.clipStyle = (o = {}) => {
    const layout = L.FORMATS[o.layout] ? o.layout : "tall";
    const cap = o.cap ? L.capOf(layout, o.cap) : L.styleOf(layout, o.style) === "broadcast" ? "l3" : "clean";
    const look = LOOKS.some((x) => x.value === o.look) ? o.look : "paper";
    const off = (v) => v === "off" || v === false;
    const video = !off(o.video), brand = !off(o.brand), caps = !off(o.caps), bc = cap !== "clean";
    const sws = `<div class="clip-sws" role="group" aria-label="Theme">` + LOOKS.map((x) =>
      `<button class="clip-sw" type="button" data-clip="look" data-val="${x.value}" aria-pressed="${x.value === look}"${x.value === look ? ' aria-disabled="true"' : ""} aria-label="${x.label}" title="${x.label}"><i data-look="${x.value}"${x.value === "paper" ? ' data-theme="light"' : ""}>${x.value === look ? ui.icon("check") : ""}</i><span data-ui>${x.label}</span></button>`).join("") + `</div>`;
    /* one toggle grammar (OWN-E26): a check when on, no glyph when off */
    const tog = (act, on, label, aria) => `<button class="clip-tog" type="button" data-clip="${act}" aria-pressed="${on}"${aria ? ` aria-label="${esc(aria)}"` : ""}>${on ? ui.icon("check") : ""}<span data-ui>${label}</span></button>`;
    const onoff = (name, on, aria) => tog(name, on, on ? "On" : "Off", `${aria}: ${on ? "On" : "Off"}`);
    const row = (label, html, cls) => `<div class="clip-row${cls ? " " + cls : ""}"><span class="clip-row-l" data-ui>${label}</span>${html}</div>`;
    return `<div class="clip-style clip-style--rows">` +
      row("Theme", sws) +
      (bc ? row("Captions", onoff("caps", caps, "Captions")) : row("Room video", onoff("video", video, "Room video"))) +
      row("Source mark", onoff("brand", brand, "Source mark")) + `</div>`;
  };

  /* W106I: the studio dock, one quiet bar under the stage: Format (9:16, 16:9, 1:1), Style (Clean, Bold, Lower-Third, the
     three named caption styles), the Nameplate switch, then Reframe and More, each opening its popover over the stage
     only when asked (the room's zoom with Reset; Theme, Captions or Room video, and the source mark). o.frame: the room's
     framing when the room video is in the clip. o.plate: "on" | "off"; o.plateLock: why the nameplate cannot be on (no
     confirmed speaker), which disables the switch and says so in its title. o.pop: the popover that is open. */
  const CAP_SHORT = { clean: "Clean", bold: "Bold", l3: "Lower-Third" };
  ui.clipFormat = (o = {}) => {
    const layout = L.FORMATS[o.layout] ? o.layout : "tall";
    const cap = o.cap ? L.capOf(layout, o.cap) : L.styleOf(layout, o.style) === "broadcast" ? "l3" : "clean";
    const fmt = Object.keys(L.FORMATS).map((k) => {
      const f = L.FORMATS[k];
      return `<button class="cs-seg-b" type="button" data-clip="layout" data-val="${k}" aria-pressed="${k === layout}" aria-label="${esc(`${f.ratio} ${f.name}`)}">` +
        `<i class="cs-fmt-g" data-shape="${k}" aria-hidden="true"></i><span class="cs-fmt-r" data-ui>${f.ratio}</span></button>`;
    }).join("");
    const fz = o.frame ? Math.min(Math.max(+o.frame.zoom || 1, 1), 4) : 1;
    const fzt = `${fz % 1 ? fz.toFixed(2).replace(/0$/, "") : fz}x`;
    const plain = !o.frame || (fz === 1 && o.frame.x === 0.5 && o.frame.y === 0);
    const fixed = layout === "square" || o.fixed;
    const caps = L.CAPS.map((x) =>
      `<button class="cs-seg-b" type="button" data-clip="cap" data-val="${x.value}" aria-pressed="${x.value === cap}" aria-label="${esc(x.label)}"${fixed && x.value !== "clean" ? ` disabled title="${o.fixed ? "This passage has no word timing" : "1:1 is Clean Editorial"}"` : ` title="${esc(x.label)}"`}><span data-ui>${CAP_SHORT[x.value]}</span></button>`).join("");
    const lock = o.plateLock || "";
    const on = !lock && o.plate !== "off" && o.plate !== false;
    const plate = `<button class="cs-sw" type="button" role="switch" data-clip="plate" aria-checked="${on}"${lock ? ` disabled title="${esc(lock)}"` : ""}><i aria-hidden="true"></i><span data-ui>Nameplate</span>${lock ? ui.icon("lock", "cs-sw-lock") : ""}</button>`;
    const pop = o.pop || "";
    const trig = (k, inner, extra) => `<button class="cs-dock-b${extra || ""}" type="button" data-clip="pop" data-val="${k}" aria-haspopup="dialog" aria-expanded="${pop === k}" aria-controls="cs-pop-${k}"${k === "reframe" && !o.frame ? ' disabled title="Reframe needs the room video"' : ""}>${inner}</button>`;
    const sep = `<i class="cs-dock-sep" aria-hidden="true"></i>`;
    const reframe = `<div class="cs-pop cs-pop--frame" id="cs-pop-reframe" data-pop="reframe" data-theme="dark" role="dialog" aria-label="Reframe"${pop === "reframe" ? "" : " hidden"}>` +
      `<label class="cs-zoom${o.frame ? "" : " is-off"}"><span class="cs-zoom-l" data-ui>Zoom</span>` +
      `<input class="clip-zoom-r" type="range" min="1" max="4" step="0.25" value="${fz}" data-clip-zoom aria-label="Reframe: zoom the room video" aria-valuetext="${fzt}"${o.frame ? "" : " disabled"}>` +
      `<output class="clip-zoom-v clip-num" data-clip-zv aria-hidden="true">${fzt}</output></label>` +
      `<button class="cs-reset" type="button" data-clip="frame-reset" aria-label="Reset the framing"${plain ? " disabled" : ""}><span data-ui>Reset</span></button></div>`;
    const more = `<div class="cs-pop cs-pop--look" id="cs-pop-look" data-pop="look" data-theme="dark" role="dialog" aria-label="More look options"${pop === "look" ? "" : " hidden"}>` +
      `<div data-style="rows">${ui.clipStyle(o)}</div></div>`;
    return `<div class="cs-dock-in" role="group" aria-label="Look">` +
        `<div class="cs-seg" role="group" aria-label="Format">${fmt}</div>` + sep +
        `<div class="cs-seg cs-seg--caps" role="group" aria-label="Caption style">${caps}</div>` + sep +
        plate + sep +
        trig("reframe", `<span data-ui>Reframe</span>`) +
        trig("look", `${ui.icon("more")}<span class="vh" data-ui>More look options</span>`, " cs-dock-b--icon") +
      `</div>` + reframe + more;
  };

  /* the deck under the stage: the transport (back 5 s, play, forward 5 s, timecode, speed) over the timeline track
     (speech density, the selection window, In and Out handles, the playhead). o: {a, b, lo, hi, t, playing, speed}.
     L.deckSet moves it in place, so a handle keeps the pointer and focus while it is dragged. */
  const deckO = (m, o) => {
    const d0 = L.domain(m, o.lo, o.hi);
    const sa = o.startMs != null ? o.startMs : m.words[o.a].s;
    const eb = o.endMs != null ? o.endMs : m.words[o.b].e;
    const d = { s: Math.min(d0.s, sa), e: Math.max(d0.e, eb) };
    return { d, sa, eb, t: o.t != null ? Math.max(sa, Math.min(eb, o.t)) : sa };
  };
  const tc = (m, o, x) => `${L.span(Math.max(0, x.t - x.sa))} / ${L.span(x.eb - x.sa)}`;
  ui.clipDeck = (m, o = {}) => {
    if (!m || !m.words || !m.words.length) return "";
    const I = L.ids(m), x = deckO(m, o), sp = o.speed || 1;
    const wave = L.wave(m, x.d).map((v) => `<i style="height:${Math.round(14 + v * 86)}%"></i>`).join("");
    const h = (end, at, label) => `<span class="cs-tl-h" data-tl-h="${end}" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="${L.secs(x.d.e - x.d.s)}" aria-valuenow="${L.secs(at - x.d.s)}" aria-valuetext="${L.span(at - x.d.s)}" style="left:${pctIn(x.d, at).toFixed(3)}%"><i></i></span>`;
    return `<div class="cs-deck-in">` +
      `<div class="cs-tp" role="group" aria-label="Playback">` +
        `<button class="cs-tp-b" type="button" data-clip="back5" aria-label="Back 5 seconds" aria-keyshortcuts="J" title="Back 5 seconds">${ui.icon("undo")}<span class="clip-num" data-ui>5</span></button>` +
        `<button class="cs-tp-play" type="button" data-clip="play" aria-label="${o.playing ? "Pause" : "Play"}" aria-keyshortcuts="Space K">${ui.icon(o.playing ? "pause" : "play")}</button>` +
        `<button class="cs-tp-b" type="button" data-clip="fwd5" aria-label="Forward 5 seconds" aria-keyshortcuts="L" title="Forward 5 seconds">${ui.icon("redo")}<span class="clip-num" data-ui>5</span></button>` +
        `<span class="cs-tp-tc clip-num" data-pos aria-live="off"${srcA(I.time)}>${esc(tc(m, o, x))}</span>` +
        `<button class="cs-tp-sp clip-num" type="button" data-clip="speed" aria-label="Playback speed ${sp}x" data-ui>${sp}x</button>` +
      `</div>` +
      `<div class="cs-tl" role="group" aria-label="Timeline">` +
        `<div class="cs-tl-track" data-tl-track data-key="${x.d.s}-${x.d.e}">` +
          `<span class="cs-tl-clip" aria-hidden="true"><span class="cs-tl-wave" data-tl-wave>${wave}</span>` +
          `<span class="cs-tl-sel" data-tl-sel data-start-ms="${Math.round(x.sa)}" data-end-ms="${Math.round(x.eb)}" style="left:${pctIn(x.d, x.sa).toFixed(3)}%;width:${(pctIn(x.d, x.eb) - pctIn(x.d, x.sa)).toFixed(3)}%"></span></span>` +
          `<span class="cs-tl-ph" data-ph aria-hidden="true" style="left:${pctIn(x.d, x.t).toFixed(3)}%"></span>` +
          h("a", x.sa, "Clip start") + h("b", x.eb, "Clip end") +
        `</div>` +
        `<div class="cs-tl-f"${srcA(I.time)}><span><span class="cs-tl-k" data-ui>In</span> <b class="clip-num" data-tl-in>${L.span(x.sa - x.d.s)}</b></span>` +
          `<span><span class="cs-tl-k" data-ui>Out</span> <b class="clip-num" data-tl-out>${L.span(x.eb - x.d.s)}</b></span></div>` +
      `</div></div>`;
  };
  L.deckSet = (box, m, o = {}) => {
    if (!box || !m) return;
    const x = deckO(m, o), track = box.querySelector("[data-tl-track]");
    if (!track) { box.innerHTML = ui.clipDeck(m, o); return; }
    const key = `${x.d.s}-${x.d.e}`;
    if (track.dataset.key !== key) {
      track.dataset.key = key;
      const wv = track.querySelector("[data-tl-wave]");
      if (wv) wv.innerHTML = L.wave(m, x.d).map((v) => `<i style="height:${Math.round(14 + v * 86)}%"></i>`).join("");
    }
    const set = (sel, fn) => { const el = box.querySelector(sel); if (el) fn(el); };
    set("[data-tl-sel]", (el) => { el.dataset.startMs = String(Math.round(x.sa)); el.dataset.endMs = String(Math.round(x.eb)); el.style.left = `${pctIn(x.d, x.sa).toFixed(3)}%`; el.style.width = `${(pctIn(x.d, x.eb) - pctIn(x.d, x.sa)).toFixed(3)}%`; });
    set("[data-ph]", (el) => { el.style.left = `${pctIn(x.d, x.t).toFixed(3)}%`; });
    [["a", x.sa], ["b", x.eb]].forEach(([end, at]) => set(`[data-tl-h="${end}"]`, (el) => {
      el.style.left = `${pctIn(x.d, at).toFixed(3)}%`;
      el.setAttribute("aria-valuemax", String(L.secs(x.d.e - x.d.s)));
      el.setAttribute("aria-valuenow", String(L.secs(at - x.d.s)));
      el.setAttribute("aria-valuetext", L.span(at - x.d.s));
    }));
    set("[data-tl-in]", (el) => { el.textContent = L.span(x.sa - x.d.s); });
    set("[data-tl-out]", (el) => { el.textContent = L.span(x.eb - x.d.s); });
    const len = L.secs(x.eb - x.sa);
    set("[data-tl-len]", (el) => { el.classList.toggle("is-near", len >= L.CAP / 1000 - 10); const b = el.querySelector("b"); if (b) b.textContent = L.span(len * 1000); });
    set("[data-pos]", (el) => { el.textContent = tc(m, o, x); });
  };

  /* the honest wait: a moment the replay has not reached yet, or one still being spoken */
  ui.clipNotYet = (w, o = {}) => {
    const now = o.now != null ? o.now : SG.clock.now();
    const at = ms(w.at), live = now >= at;
    const h = w.hearing || {};
    const kicker = h.short ? ui.kind(h.short, { live: h.status === "live", src: h.src }) : "";
    const big = live ? L.span(now - at) : L.span(at - now);
    /* the still is the room before the moment, labelled with its own time so nobody reads it as the speaker */
    /* the room as it stands; its older frame time is not printed beside the clock (OWN-E29) */
    const ph = w.still ? `<img class="clip-ghost-img" src="${esc(w.still.file)}" alt="${esc(w.still.alt)}"${srcA(w.still.src)} decoding="async">` : "";
    const senate = /senate/i.test(w.chamber_name || "");
    return `<article class="clip-card clip-ghost" data-layout="tall" data-look="paper" data-video="on" data-theme="light" aria-label="Not ready to clip">` +
      `<div class="clip-ghost-top"${ph ? ` data-photo data-chamber="${senate ? "senate" : "house"}" data-theme="dark"` : ""}>${ph}${kicker}` +
        `<p class="clip-ghost-n" data-clip-count${srcA(w.src)}>${esc(big)}</p>` +
        `<p class="clip-ghost-l" data-clip-countl data-ui>${live ? "into the moment" : "until it starts"}</p></div>` +
      `<div class="clip-body clip-ghost-b">` +
        `<h1 class="clip-ghost-t" data-ui>${live ? "Still being spoken" : "Not spoken yet"}</h1>` +
        `<p class="clip-ghost-p"><span data-ui>${live ? "Started at" : "Starts at"} </span><time class="clip-num"${srcA(w.src)} datetime="${esc(new Date(at).toISOString())}">${esc(L.clockS(at))}</time></p>` +
      `</div>` +
      `<footer class="clip-bar"><span class="clip-src"><span class="clip-src-1"${srcA(w.day_src)}>${esc(L.hearingName(w))}</span>` +
        `<span class="clip-src-2"${srcA(w.day_src)}>${esc(SG.time.long(at))}</span></span></footer></article>`;
  };

  /* ---------- a clip the clip service made: its progress, then the MP4's download, share and public link ----------
     r is the service's render (status, progress, shareText, durationMs, layout, theme, publicUrl), o.pub the public
     link once published ({publicUrl, videoUrl, downloadUrl}), o.m the live moment when the clip was just made here.
     Social links open the network's own share page with the public link; nothing posts from the app. */
  const RLOOK = { "sg1-paper": "Paper", "sg1-walnut": "Walnut", "sg1-slate": "Slate" };
  L.socials = (url, text) => {
    const u = encodeURIComponent(url || ""), t = encodeURIComponent(text || "");
    return [
      { id: "x", label: "X", href: `https://twitter.com/intent/tweet?text=${t}&url=${u}` },
      { id: "facebook", label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
      { id: "linkedin", label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    ];
  };
  L.shortUrl = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  ui.clipReady = (r, o = {}) => {
    if (!r) return "";
    const C = SG.clipapi;
    const rid = r.local ? (o.srcIds || []) : (C ? ui.ids(C.renderSrc(r.id)) : []);
    const pub = o.pub || (r.publicUrl ? { publicUrl: r.publicUrl } : null);
    const cap = L.capFrom(r);
    const bits = [L.ratioOf(r.layout), L.capName(cap)];
    if (cap === "clean") { if (RLOOK[r.theme]) bits.push(RLOOK[r.theme]); else if (r.look) bits.push(lookName(r.look)); }
    if (r.roomVideo === false) bits.push("no room video");
    const dur = `<span class="clip-num"${srcA(rid)}>${L.span(r.durationMs || Math.max(0, (r.endMs || 0) - (r.startMs || 0)))}</span>`;
    const edit = o.edit ? ui.button("Edit words", { kind: "quiet", size: "s", icon: "back", attrs: 'data-clip="edit"' }) : "";
    if (r.status === "failed") {
      return `<div class="clip-ready is-failed" role="status"><div class="clip-done-h"><div class="clip-done-ht">` +
        `<h2 class="clip-done-t" data-ui>The clip could not be made</h2>` +
        `<p class="clip-done-m" data-ui>${esc(o.error || "The clip service stopped while making it. Try again.")}</p></div>${edit}</div>` +
        `<div class="clip-done-acts">${ui.button("Try again", { kind: "clip", icon: "clip", attrs: 'data-clip="make"' })}</div></div>`;
    }
    if (r.status !== "done") {
      const pct = Math.round(Math.max(0, Math.min(1, r.progress || 0)) * 100);
      const title = r.local ? `Exporting ${pct}%` : "Making your clip";
      const say = r.local ? (pct < 90 ? "Encoding video" : "Packaging MP4") : (r.status === "queued" ? "Waiting its turn" : pct < 8 ? "Cutting the video" : pct < 90 ? "Drawing the captions" : "Finishing the file");
      const cancel = r.local ? ui.button("Cancel", { kind: "secondary", size: "s", attrs: 'data-clip="cancel-render"' }) : "";
      return `<div class="clip-ready is-busy" role="status" aria-live="polite"><div class="clip-done-h"><div class="clip-done-ht">` +
        `<h2 class="clip-done-t" data-ready-title data-ui>${esc(title)}</h2>` +
        `<p class="clip-done-m"><span data-ready-say data-ui>${esc(say)}</span><span data-ui> · </span>${dur}<span data-ui> · ${esc(bits.join(" · "))}</span></p></div>` +
        `<div class="clip-ready-r"><b class="clip-ready-pct clip-num" data-ready-pct>${pct}%</b>${cancel}</div></div>` +
        `<span class="clip-ready-bar" aria-hidden="true"><i data-ready-bar style="width:${Math.max(4, pct)}%"></i></span></div>`;
    }
    const post = o.post || r.shareText || "";
    const head = `<div class="clip-done-h">${ui.badge("check", { cls: "clip-ok" })}<div class="clip-done-ht">` +
      `<h2 class="clip-done-t" data-ui>Clip ready</h2>` +
      `<p class="clip-done-m">${dur}<span data-ui> · MP4 · ${esc(bits.join(" · "))}</span></p></div>${edit}</div>`;
    const live = !!(pub && pub.publicUrl);
    /* Download MP4 is the primary action once ready, with Share beside it. A link is only ever copied once it exists */
    const acts = `<div class="clip-done-acts clip-done-acts--2">` +
      ui.button("Download MP4", { kind: "clip", icon: "download", attrs: 'data-clip="download"' }) +
      ui.button("Share", { kind: "secondary", icon: "share", attrs: 'data-clip="share"' }) + `</div>`;
    /* W106D: the public link is a switch the reader turns on, never a side effect of making the clip. Off: the clip is
       a file on this device (and in Your clips). On: anyone with the link can watch it, until it is turned off */
    const canPub = o.canPublish !== false;
    const sw = canPub ? `<button class="cs-sw cs-sw--ink" type="button" role="switch" data-clip="${live ? "unpublish" : "publish"}" aria-checked="${live}"${o.publishing ? ' aria-busy="true" disabled' : ""}><i aria-hidden="true"></i><span data-ui>Public link</span></button>` : "";
    const url = live ? `<div class="clip-link-row"><a class="clip-link-u" href="${esc(pub.publicUrl)}" target="_blank" rel="noopener"${srcA(rid)}>${esc(L.shortUrl(pub.publicUrl))}</a>` +
      ui.button("Copy link", { kind: "secondary", size: "s", icon: "copy", attrs: 'data-clip="copylink"' }) + `</div>` : "";
    /* the phone's bar under the stage: the two actions and the switch; the panel above it carries the rest */
    if (o.compact) return `<div class="clip-done clip-done--bar clip-ready" role="group" aria-label="Clip ready">${acts}${canPub ? `<div class="clip-link clip-link--bar">${sw}${url}</div>` : ""}</div>`;
    const link = canPub ? `<div class="clip-link"><div class="clip-link-top">${sw}<span class="clip-link-st" data-ui>${o.publishing ? "Making the link" : live ? "Anyone with the link can watch" : "Off"}</span></div>` +
      (o.pubError ? `<p class="clip-link-note" role="alert" data-ui>${esc(o.pubError)}</p>` : "") + url +
      (live ? `<p class="clip-link-net"><span class="clip-link-l" data-ui>Post to</span>` +
        L.socials(pub.publicUrl, post.split("\n")[0]).map((x) => `<a class="clip-net" href="${esc(x.href)}" target="_blank" rel="noopener" data-net="${x.id}" data-ui>${esc(x.label)}</a>`).join("") + `</p>` : "") +
      `</div>` : "";
    const text = post ? `<figure class="clip-pv"><figcaption class="clip-pv-h" data-ui>Post text</figcaption><p class="clip-post"${srcA(rid)}>${pz(post)}</p>` +
      `<div class="clip-pv-acts">${ui.button("Copy post text", { kind: "quiet", size: "s", icon: "doc", attrs: 'data-clip="copy"' })}</div></figure>` : "";
    return `<div class="clip-done clip-ready" role="status">${head}${acts}${link}${text}</div>`;
  };

  /* ---------- PNG of the card, drawn from the live card and its local media ---------- */
  const clear = (c) => !c || c === "transparent" || /,\s*0\)$/.test(c);
  const splitTop = (s) => {
    const out = [];
    let d = 0, cur = "";
    for (const ch of s) {
      if (ch === "(") d++;
      if (ch === ")") d--;
      if (ch === "," && d === 0) { out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const gradients = (bg) => {
    const out = [], re = /(linear|radial)-gradient\(/g;
    let mm;
    while ((mm = re.exec(bg))) {
      let d = 1, j = re.lastIndex;
      while (j < bg.length && d) { if (bg[j] === "(") d++; else if (bg[j] === ")") d--; j++; }
      out.push({ type: mm[1], args: splitTop(bg.slice(re.lastIndex, j - 1)) });
      re.lastIndex = j;
    }
    return out;
  };
  const addStops = (g, args) => {
    const st = args.map((s) => { const x = s.match(/^(.*?)\s+(-?[\d.]+)%$/); return x ? { c: x[1], p: +x[2] / 100 } : { c: s, p: null }; });
    st.forEach((s, i) => { if (s.p == null) s.p = st.length > 1 ? i / (st.length - 1) : 0; });
    st.forEach((s) => { try { g.addColorStop(Math.max(0, Math.min(1, s.p)), s.c); } catch (e) { /* a colour canvas cannot read */ } });
  };
  const paintBg = (ctx, cs, x, y, w, h) => {
    if (!clear(cs.backgroundColor)) { ctx.fillStyle = cs.backgroundColor; ctx.fillRect(x, y, w, h); }
    const layers = gradients(cs.backgroundImage || "").reverse();
    for (const g of layers) {
      if (g.type === "linear") {
        let args = g.args, ang = 180;
        const a0 = String(args[0]).match(/^(-?[\d.]+)deg$/);
        if (a0) { ang = +a0[1]; args = args.slice(1); } else if (/^to /.test(args[0])) args = args.slice(1);
        const r = (ang * Math.PI) / 180, dx = Math.sin(r), dy = -Math.cos(r);
        const len = Math.abs(w * dx) + Math.abs(h * dy), cx = x + w / 2, cy = y + h / 2;
        const lg = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
        addStops(lg, args);
        ctx.fillStyle = lg;
        ctx.fillRect(x, y, w, h);
      } else {
        const sz = String(g.args[0]).match(/^([\d.]+)%\s+([\d.]+)%\s+at\s+([\d.]+)%\s+([\d.]+)%$/);
        if (!sz) continue;
        const rx = Math.max(1, (w * +sz[1]) / 100), ry = Math.max(1, (h * +sz[2]) / 100), cx = x + (w * +sz[3]) / 100, cy = y + (h * +sz[4]) / 100;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.translate(cx, cy);
        ctx.scale(1, ry / rx);
        const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        addStops(rg, g.args.slice(1));
        ctx.fillStyle = rg;
        ctx.fillRect(x - cx, ((y - cy) * rx) / ry, w, (h * rx) / ry);
        ctx.restore();
      }
    }
  };
  const posOf = (s) => { const p = String(s || "50% 50%").match(/(-?[\d.]+)%/g) || []; return [p[0] ? parseFloat(p[0]) / 100 : 0.5, p[1] ? parseFloat(p[1]) / 100 : 0.5]; };
  const tainted = (el) => {
    try { const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"); x.drawImage(el, 0, 0, 1, 1); x.getImageData(0, 0, 1, 1); return false; } catch (e) { return true; }
  };
  const loadImg = (u) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = u; });
  const cover = (ctx, media, r, clip, pos, filter) => {
    const iw = media.videoWidth || media.naturalWidth, ih = media.videoHeight || media.naturalHeight;
    if (!iw || !ih) return;
    const s = Math.max(r.w / iw, r.h / ih), dw = iw * s, dh = ih * s, [px, py] = posOf(pos);
    ctx.save();
    ctx.beginPath();
    if (clip.r && ctx.roundRect) ctx.roundRect(clip.x, clip.y, clip.w, clip.h, clip.r); else ctx.rect(clip.x, clip.y, clip.w, clip.h);
    ctx.clip();
    const f = filter || (media.isConnected ? getComputedStyle(media).filter : "");
    if (f && f !== "none") ctx.filter = f;
    try { ctx.drawImage(media, r.x + (r.w - dw) * px, r.y + (r.h - dh) * py, dw, dh); } catch (e) { /* not decoded yet */ }
    ctx.restore();
  };
  /* one line of text where the browser laid it out: inline boxes are as tall as the font, blocks as tall as their line */
  const text = (ctx, el, r) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || !el.getClientRects().length) return;
    let t = el.textContent.replace(/\s+/g, " ").trim();
    if (!t) return;
    if (s.textTransform === "uppercase") t = t.toUpperCase();
    ctx.save();
    ctx.globalAlpha = parseFloat(s.opacity) || 1;
    ctx.fillStyle = s.color;
    ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    try { ctx.fontStretch = /condensed|^7\d/.test(s.fontStretch) ? "condensed" : "normal"; } catch (e) { /* older canvas */ }
    try { ctx.letterSpacing = s.letterSpacing === "normal" ? "0px" : s.letterSpacing; } catch (e) { /* older canvas */ }
    ctx.textBaseline = "alphabetic";
    const mt = ctx.measureText(t), fs = parseFloat(s.fontSize);
    const asc = mt.fontBoundingBoxAscent || fs * 0.8, desc = mt.fontBoundingBoxDescent || fs * 0.2;
    const inline = s.display === "inline";
    /* an inline box's rect holds its side padding (the caption's current word); its top and bottom pad evenly */
    const pl = parseFloat(s.paddingLeft) || 0, pt = inline ? 0 : parseFloat(s.paddingTop) || 0;
    const w = r.w - (pl + (parseFloat(s.paddingRight) || 0));
    const lh = inline ? r.h : parseFloat(s.lineHeight) || asc + desc;
    const sx = mt.width > w + 0.5 ? w / mt.width : 1;
    ctx.translate(r.x + pl, r.y + pt + (lh - (asc + desc)) / 2 + asc);
    ctx.scale(sx, 1);
    ctx.fillText(t, 0, 0);
    ctx.restore();
  };
  const markImg = (svg) => new Promise((res) => {
    const sprite = document.getElementById("sg-sprite"), sym = sprite && sprite.querySelector("#sg");
    if (!sym) { res(null); return; }
    const cs = getComputedStyle(svg), star = cs.getPropertyValue("--mark-star").trim() || cs.color;
    const defs = sprite.querySelector("defs");
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="240" height="240" style="color:${cs.color}">${defs ? defs.outerHTML : ""}${sym.innerHTML.replace(/var\(--mark-star\)/g, star)}</svg>`;
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  });

  /* draws the card as it stands into a PNG blob at `width` pixels wide; null when the browser will not allow it */
  L.png = async (card, o = {}) => {
    if (!card || location.protocol === "file:") return null;
    const W = card.offsetWidth, H = card.offsetHeight;
    const S = (o.width || L.fmt(card.dataset.layout).png) / W;
    const cv = document.createElement("canvas");
    cv.width = Math.round(W * S);
    cv.height = Math.round(H * S);
    const ctx = cv.getContext("2d");
    if (!ctx || !cv.toBlob) return null;
    ctx.scale(S, S);
    const box = card.getBoundingClientRect(), k = box.width / W || 1;
    const rel = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - box.left) / k, y: (r.top - box.top) / k, w: r.width / k, h: r.height / k }; };
    const cs = getComputedStyle(card);
    ctx.save();
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, 0, W, H, parseFloat(cs.borderTopLeftRadius) || 0); else ctx.rect(0, 0, W, H);
    ctx.clip();
    paintBg(ctx, cs, 0, 0, W, H);
    const slot = card.querySelector(".clip-vid");
    if (slot) {
      const sr = rel(slot);
      paintBg(ctx, getComputedStyle(slot), sr.x, sr.y, sr.w, sr.h);
      const media = slot.querySelector("video, img");
      /* a room video served from another site cannot be read back from a canvas: the card takes its poster frame */
      let src = media;
      if (media && (tainted(media) || (media.tagName === "VIDEO" && !media.videoWidth))) {
        src = media.tagName === "VIDEO" && media.poster ? await loadImg(media.poster) : null;
        if (src && tainted(src)) src = null;
      }
      if (src) cover(ctx, src, rel(media), sr, getComputedStyle(media).objectPosition, getComputedStyle(media).filter);
    }
    /* scrims, the lower third's plate and rule, the quote's accent bar: their own fills, in page order */
    const shape = (el, fill) => {
      const es = getComputedStyle(el);
      if (es.display === "none" || es.visibility === "hidden" || !el.getClientRects().length) return;
      const r = rel(el), rad = parseFloat(es.borderTopLeftRadius) || 0, op = parseFloat(es.opacity);
      ctx.save();
      ctx.globalAlpha = isNaN(op) ? 1 : op;
      ctx.beginPath();
      if (rad && ctx.roundRect) ctx.roundRect(r.x, r.y, r.w, r.h, rad); else ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      fill(es, r);
      ctx.restore();
    };
    card.querySelectorAll("[data-paint-bg]").forEach((el) => shape(el, (es, r) => paintBg(ctx, es, r.x, r.y, r.w, r.h)));
    const bar = card.querySelector(".clip-bar");
    if (bar) {
      const bs = getComputedStyle(bar), bw = parseFloat(bs.borderTopWidth) || 0, br = rel(bar);
      if (bw && !clear(bs.borderTopColor)) { ctx.fillStyle = bs.borderTopColor; ctx.fillRect(br.x, br.y, br.w, bw); }
    }
    card.querySelectorAll(".clip-qm, [data-paint]").forEach((el) => text(ctx, el, rel(el)));
    const q = card.querySelector(".clip-quote");
    if (q) {
      /* only the words the card shows: the quote box clips the rest */
      const qr = rel(q);
      ctx.save();
      ctx.beginPath();
      ctx.rect(qr.x - 8, qr.y, qr.w + 16, qr.h);
      ctx.clip();
      /* the cut marks (OWN-O15) export with the words they stand beside */
      q.querySelectorAll(".clip-cw, .clip-cut").forEach((el) => {
        /* the caption's current word wears its highlight in the file too */
        if (!clear(getComputedStyle(el).backgroundColor)) shape(el, (es, r) => { ctx.fillStyle = es.backgroundColor; ctx.fillRect(r.x, r.y, r.w, r.h); });
        text(ctx, el, rel(el));
      });
      ctx.restore();
    }
    const pt = card.querySelector("img.clip-pt");
    if (pt && pt.complete && pt.naturalWidth) {
      const pr = rel(pt);
      cover(ctx, pt, pr, { ...pr, r: parseFloat(getComputedStyle(pt).borderTopLeftRadius) || 0 }, getComputedStyle(pt).objectPosition);
    }
    const mk = card.querySelector(".clip-brand .clip-mark");
    if (mk) { const img = await markImg(mk); if (img) { const r = rel(mk); ctx.drawImage(img, r.x, r.y, r.w, r.h); } }
    ctx.restore();
    return new Promise((res) => { try { cv.toBlob((b) => res(b), "image/png"); } catch (e) { res(null); } });
  };

  /* ---------- the master sheet ---------- */
  const kitM = () => { try { return SG.db.moment("c82dcf93-1170320"); } catch (e) { return null; } };
  const none = (what) => `<p class="clip-kit-none" data-ui>${esc(what)} needs a moment the clock has passed.</p>`;
  const fitBox = (html, layout, k) => `<div class="clip-fit" data-layout="${layout}" style="--clip-k:${k}">${html}</div>`;
  const row = (html) => `<div style="display:flex;flex-wrap:wrap;gap:var(--s-4);align-items:flex-start">${html}</div>`;
  const panel = (html, w) => `<div class="clip-panel clip-panel--kit" style="width:min(100%,${w || 360}px)">${html}</div>`;
  if (SG.kit && typeof SG.kit.add === "function") {
    SG.kit.add({ id: "clip-card", group: "Blocks", name: "Clip card", helper: "SG.ui.clipCard", variants: ["9:16 broadcast", "16:9 broadcast, walnut lower third", "9:16 editorial paper", "16:9 editorial slate", "1:1 editorial walnut, no mark"], panes: "one",
      demo: () => {
        const m = kitM();
        if (!m) return none("The clip card");
        const s = L.defaultSel(m);
        return row(fitBox(ui.clipCard(m, { ...s, still: true }), "tall", 0.5) +
          fitBox(ui.clipCard(m, { ...s, layout: "wide", look: "walnut", still: true }), "wide", 0.5) +
          fitBox(ui.clipCard(m, { ...s, style: "editorial", still: true }), "tall", 0.5) +
          fitBox(ui.clipCard(m, { ...s, layout: "wide", style: "editorial", look: "slate", still: true }), "wide", 0.5) +
          fitBox(ui.clipCard(m, { ...s, look: "walnut", layout: "square", brand: false, still: true }), "square", 0.5));
      } });
    SG.kit.add({ id: "clip-format", group: "Blocks", name: "Clip format and captions", helper: "SG.ui.clipFormat", variants: ["9:16 Bold Highlight, nameplate on", "1:1 Clean Editorial, nameplate locked"],
      demo: () => `<div class="sg-field sg-field--photo" style="display:grid;gap:var(--s-5);padding:var(--s-5);border-radius:var(--r-card)"><div class="cs-dock">${ui.clipFormat({ layout: "tall", cap: "bold", plate: "on", frame: { zoom: 1.5, x: 0.4, y: 0 } })}</div><div class="cs-dock">${ui.clipFormat({ layout: "square", plateLock: "Confirm the speaker to add a nameplate" })}</div></div>` });
    SG.kit.add({ id: "clip-deck", group: "Blocks", name: "Clip transport and timeline", helper: "SG.ui.clipDeck", variants: ["paused at the start", "playing at 1.5x"],
      demo: () => {
        const m = kitM();
        if (!m) return none("The timeline");
        const s = L.defaultSel(m);
        const mid = (m.words[s.a].s + m.words[s.b].e) / 2;
        return `<div class="sg-field sg-field--ink" style="display:grid;gap:var(--s-5);padding:var(--s-5);border-radius:var(--r-card);max-width:720px">` +
          `<div class="cs-deck">${ui.clipDeck(m, s)}</div><div class="cs-deck">${ui.clipDeck(m, { ...s, t: mid, playing: true, speed: 1.5 })}</div></div>`;
      } });
    SG.kit.add({ id: "clip-words", group: "Blocks", name: "Clip words", helper: "SG.ui.clipWords", variants: ["selection with grips", "first word picked, waiting for the end word", "wording changed: one word changed, one left out"],
      demo: () => {
        const m = kitM();
        if (!m) return none("The words panel");
        const s = L.defaultSel(m), w = L.window(m, s.a, s.b, 4);
        const p = Math.min(m.words.length - 1, s.b + 20), lo = L.sentenceStart(m, p), hi = L.sentenceEnd(m, p + 6);
        /* a copy carries the changed wording, so the other demos keep the record's words */
        const ed = { ...m, edits: { [s.a + 1]: "that", [s.a + 3]: "" } };
        return row(panel(`<div class="clip-pane">${ui.clipWords(m, { ...s, ...w })}</div>`) +
          panel(`<div class="clip-pane">${ui.clipWords(m, { ...s, pending: p, lo, hi })}</div>`) +
          panel(`<div class="clip-pane">${ui.clipWords(ed, { ...s, ...w, edit: true })}</div>`));
      } });
    SG.kit.add({ id: "clip-meter", group: "Blocks", name: "Clip length meter", helper: "SG.ui.clipMeter", variants: ["short selection", "the whole moment"],
      demo: () => {
        const m = kitM();
        if (!m) return none("The meter");
        const s = L.defaultSel(m);
        const far = L.clamp(m, 0, m.words.length - 1, "a");
        return panel(`<div class="clip-head">${ui.clipMeter(m, s)}${ui.clipMeter(m, far)}</div>`);
      } });
    SG.kit.add({ id: "clip-nudge", group: "Blocks", name: "Clip fine trim", helper: "SG.ui.clipNudge", variants: ["start, end and sentence", "start and end only"],
      demo: () => panel(`<div class="cs-fine-w">${ui.clipNudge()}</div><div class="cs-fine-w">${ui.clipNudge({ sentences: false })}</div>`) });
    SG.kit.add({ id: "clip-who", group: "Blocks", name: "Who is speaking", helper: "SG.ui.clipWho", variants: ["row", "sheet body"],
      demo: () => {
        const m = kitM();
        if (!m) return none("Who is speaking");
        return panel(`<div class="clip-head">${ui.clipWho(m)}</div><div class="clip-pane">${ui.clipWho(m, { sheet: true })}</div>`, 400);
      } });
    SG.kit.add({ id: "clip-style", group: "Blocks", name: "Clip look", helper: "SG.ui.clipStyle", variants: ["a video style: theme, captions, source mark", "Clean Editorial: theme, room video, source mark"],
      demo: () => `<div style="display:grid;gap:var(--s-4);justify-items:start">${panel(`<div class="clip-pane">${ui.clipStyle({ layout: "tall", cap: "l3", look: "paper", caps: "on", brand: "on" })}</div>`)}${panel(`<div class="clip-pane">${ui.clipStyle({ layout: "square", look: "walnut", video: "off", brand: "on" })}</div>`)}</div>` });
    SG.kit.add({ id: "clip-notyet", group: "Blocks", name: "Clip, not yet", helper: "SG.ui.clipNotYet", variants: ["before it starts"], panes: "one",
      demo: () => {
        const g = L.get("a7a8e837-949760");
        if (!g.wait) return none("The wait card");
        return row(fitBox(ui.clipNotYet(g.wait), "tall", 0.5));
      } });
    SG.kit.add({ id: "clip-done", group: "Blocks", name: "Clip ready", helper: "SG.ui.clipReady", variants: ["ready, public link off", "ready, public link on", "exporting", "phone bar under the card"],
      demo: () => {
        const m = kitM();
        if (!m) return none("The ready panel");
        const r = { id: "kit", local: true, status: "done", layout: "9x16", cap: "l3", durationMs: 24000 }, srcIds = L.ids(m).video;
        const pub = { publicUrl: "https://app.stategov.io/c/example" };
        return row(panel(`<div class="clip-pane">${ui.clipReady(r, { srcIds, edit: true })}</div>`, 400) + panel(`<div class="clip-pane">${ui.clipReady(r, { srcIds, pub })}</div>`, 400) +
          panel(`<div class="clip-pane">${ui.clipReady({ ...r, status: "rendering", progress: 0.4 }, { srcIds })}</div>`, 400) + panel(`<div class="clip-pane">${ui.clipReady(r, { srcIds, compact: true })}</div>`, 390));
      } });
  }
})();
