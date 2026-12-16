/* Today: what do I need to know or do right now, and why. Route: /today
   One page at every width (Tal, Nov 5): the Start here guide (three steps that tick off, hidden once done or closed), the
   Now item when something is on a floor (a compact dark strip on desktop, a compact card on the phone: the room frame,
   where and since when, the head, the count's line, View count and Watch), then the feed rows at one weight (the new mark
   and the order carry importance), the bills you follow, and caught up. On desktop the rail holds Coming up and Local, plus the
   count when no Now strip carries it (folded under the feed from 1024 to 1279); on the phone Coming up and Local follow the bills.
   Signature: the vote lands (the roll call lands on the vote's clock; the head and status roll, the room frame turns to
   the board, and the vote row arrives above the reader with its brass tile). A quote or a moment opens Watch at its word.
   Data only through SG.db; every item keeps its source ids. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* Coming up: a meeting whose page is walled off stays as text, and the Week link needs the calendar */
  const nextRail0 = (M) => ui.railNext((M.next || []).map((it) => (it && it.route && !allow(it.route) ? Object.assign({}, it, { route: null }) : it)), can("calendar") ? { title: "Coming up" } : { title: "Coming up", week: false });
  /* the rail's Coming up carries data-td-next-rail so a tick redraws only it; a quiet day with nothing coming draws none
     (Tal, Pixel 7, Dec 1: no empty buckets) */
  /* a quiet day leads with the Next meeting banner, so the rail leaves that one meeting out rather than show it twice */
  const railItems = (M) => {
    const xs = M.next || [];
    if (hasNow(M)) return xs;
    const up = db(() => L.nextMeeting(), null);
    return up ? xs.filter((it) => it.ref !== up.id) : xs;
  };
  const nextRail = (M) => {
    const xs = railItems(M);
    if (!hasNow(M) && !xs.length) return "";
    return String(nextRail0(Object.assign({}, M, { next: xs })) || "").replace(/^\s*<([a-z][a-z0-9]*)/i, "<$1 data-td-next-rail");
  };
  SG.lane = SG.lane || {};
  const L = (SG.lane.today = SG.lane.today || {});
  const db = (fn, fb) => { try { const v = fn(); return v == null ? fb : v; } catch (e) { return fb; } };
  const srcA = (...xs) => { const a = ui.ids(...xs); return a.length ? ` data-src="${esc(a.join(" "))}"` : ""; };
  const past = (t) => !!t && db(() => SG.clock.isPast(t), false);
  const ms = (t) => SG.time.ms(t);
  const SEEN = "today_seen";
  const CLOCK = "derived:clock-calibration";
  const reduced = () => !ui.motion("dur-2");
  const haptic = (k) => { try { if (SG.native && SG.native.available) SG.native.haptic(k); } catch (e) { /* web */ } };

  /* ---------- model: everything Today shows, from SG.db at the clock ---------- */
  const shortId = (id) => String(id || "").replace(/^moment:/, "");
  /* a clock time never breaks before AM or PM */
  const nb = (t) => String(t || "").replace(/ (AM|PM)\b/g, "\u00a0$1");
  L.watchHref = (m, o = {}) => {
    if (!m || !m.id) return "#/watch";
    const W = SG.lane.watch;
    const words = (m.words && m.words.length ? m.words : db(() => SG.db.moment(m.id, { pastOnly: false }).words, [])) || [];
    let w = o.w;
    if (w == null && W && W.excerptWord) w = db(() => W.excerptWord(m), 0);
    const t = w != null && words[w] ? Math.floor(words[w].s / 1000) : null;
    if (W && W.link) return W.link(m.id, { w: w || 0, t });
    return `#/watch?m=${encodeURIComponent(shortId(m.id))}${t != null ? `&t=${t}` : ""}${w != null ? `&w=${w}` : ""}`;
  };
  /* Coming up covers the rest of the day (at least the next two hours): every meeting still to come before midnight, Central */
  const dayHours = () => {
    const now = SG.clock.now(), today = SG.time.ymd(now);
    let h = 2;
    while (h < 24 && SG.time.ymd(now + (h + 1) * 3600e3) === today) h++;
    return h;
  };
  L.dayHours = dayHours;
  L.sinceLabel = () => {
    if (SG.account) return null; // The bundled last visit belongs to the sample account.
    const lc = db(() => SG.db.clock.last_checked, null);
    if (!lc) return null;
    const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short" }).format(new Date(ms(lc)));
    return `Since ${day} ${SG.time.clock(lc)}`;
  };
  L.model = () => {
    const live = db(() => SG.db.live(), {}) || {};
    const bl = live.bill_live || null;
    const lv = live.last_vote || null;
    const billRef = (bl && bl.bill_ref) || (lv && lv.bill_ref) || (live.bill && live.bill.id) || null;
    const bill = billRef ? db(() => SG.db.bill(billRef), null) : null;
    const ch = (bl && bl.chamber) || (lv && lv.chamber) || live.chamber || "S";
    const count = bill ? db(() => SG.db.count(bill.bill_id, ch), null) : null;
    const res = count && count.result && count.result.vote && past(count.result.vote.at) ? count.result : null;
    /* the roll call the count waits for today (read for its seats and its time; the roll-call object draws no position before vote.at) */
    const vote = res ? db(() => SG.db.vote(res.vote.id), null) : (() => {
      if (!bill) return null;
      const day = SG.time.ymd(SG.clock.now());
      const up = (db(() => SG.db.votes({ bill: bill.bill_id, chamber: ch, pastOnly: false }), []) || []).find((v) => v.at && !past(v.at) && SG.time.ymd(v.at) === day);
      return up ? db(() => SG.db.vote(up.id, { pastOnly: false }), null) : null;
    })();
    const hid = live.hearing && live.hearing.hearing_id;
    /* the latest confirmed moment on the live bill in today's room that has ended */
    const quote = billRef ? (db(() => SG.db.moments({ bill: billRef }), []) || [])
      .filter((m) => m && m.speaker && m.hearing_id === hid && past(m.ends_at || m.at))
      .sort((a, b) => ms(b.at) - ms(a.at))[0] || null : null;
    const qm = quote ? db(() => SG.db.moment(quote.id), quote) : null;
    /* the face on the live item: the speaker's own frame on the bill once that instant is past, else the room still */
    const framed = billRef ? (db(() => SG.db.moments({ bill: billRef }), []) || [])
      .filter((m) => m && m.speaker && m.hearing_id === hid && /^confirmed/.test(m.speaker_status || ""))
      .map((m) => ({ m, f: L.frameOf(m) })).filter((x) => x.f && past(x.f.at))
      .sort((a, b) => ms(b.f.at) - ms(a.f.at))[0] || null : null;
    const since = db(() => SG.db.since(), []) || [];
    const next = db(() => SG.db.next({ hours: dayHours() }), []) || [];
    const follows = db(() => SG.db.follows(), []) || [];
    /* less a bill of a session Past sessions hides (core/sg.js): "bill:2026F:HB1103" names its session, a bare "bill:HB1001" is the core's */
    const sesOf = (ref) => { const p = String(ref || "").replace(/^bill:/, "").split(":"); return p.length > 1 ? p[0] : (SG.db.session || {}).code; };
    const threads = follows.filter((f) => f.type === "bill" && f.level !== "Off" && !SG.hidesSession(sesOf(f.ref)))
      .map((f) => ({ f, th: db(() => SG.db.thread(f.ref), null) })).filter((x) => x.th);
    /* the room at the replay minute: the latest real floor frame at or before now (a result board only from the vote's time) */
    const now = SG.clock.now();
    const still = db(() => SG.db.roomStill(ch, now), null) || live.still || null;
    return { live, bl, bill, billRef, ch, count, res, vote, quote: qm, frame: framed, since, next, threads, followCount: follows.length, still, now };
  };
  /* a speaker's own frame from the moment's recording (the clip opens on the chamber's title card, so its poster
     is no face): file, and the offset into the recording file. The frame is cited to that recording. */
  L.FRAMES = { "a7a8e837-949760": { file: "media/frames/a7a8e837-949760.jpg", t: 16500, pos: "54% 0%", posDesk: "62% 4%" } };
  L.frameOf = (m) => {
    const f = m && L.FRAMES[shortId(m.id)];
    if (!f || !m.at) return null;
    const lead = (+m.start_ms || 0) - (+m.cut_offset_ms || +m.start_ms || 0);
    return { ...f, at: new Date(ms(m.at) - lead + f.t).toISOString(), src: ui.ids(m.video_src, m.id) };
  };
  /* the bill sentence the speaker said, verbatim, cut at a full stop within 30 words (data's line when it carries one) */
  L.quoteLine = (m) => {
    if (!m) return null;
    const given = m.quote_line || m.quote_text;
    if (given && (given.text || typeof given === "string")) return typeof given === "string" ? { text: given } : { text: given.text, at: given.at, src: given.src };
    const w = Array.isArray(m.words) ? m.words : [];
    const bills = (m.bills || []).map((b) => String(b).split(":").pop().replace(/^([A-Z]+)(\d+)$/, "$1 ?$2"));
    const onBill = new RegExp(`\\b(?:bill|${bills.join("|") || "HB ?1001"})\\b`, "i");
    let i = 0;
    while (i < w.length) {
      let j = i;
      while (j < w.length && !/[.?!]["”]?$/.test(w[j].w)) j++;
      const s = w.slice(i, j + 1).map((x) => x.w);
      if (s.length <= 30 && /^[A-Z"“]/.test(s[0] || "") && onBill.test(s.join(" "))) return { text: s.join(" "), at: new Date(ms(m.at) + w[i].s).toISOString() };
      i = j + 1;
    }
    return null;
  };

  /* ---------- small parts ---------- */
  const followSrc = (ref) => SG.account ? [ref] : [ref, "demo:follows"];
  const seen = () => new Set(db(() => SG.store.get(SEEN, []), []) || []);
  const markSeen = (ref) => { const s = seen(); if (s.has(ref)) return; s.add(ref); SG.store.set(SEEN, [...s]); };
  /* rule 49: "Next" is a label, never "Next:": the end row prints the label in its own span, then the step, no period */
  /* W106F: a meeting with no posted time says no time at all (never "time not posted") */
  const postedTime = (t) => (t && !/not\s+posted/i.test(String(t)) ? String(t) : "");
  const nextLine = (x) => (x ? `${x.title} ${x.at ? postedTime(x.time_text) || SG.time.clock(x.at) : postedTime(x.time_text).toLowerCase()}`.trim() : null);
  const nextLabel = () => esc(db(() => SG.say.label("next"), "Next") || "Next");
  /* a followed bill's next step: the phrasebook's label form ("Next" in its own span, then "House convenes 9:30 AM") */
  const nextP = (th, next) => {
    if (!next) return "";
    const said = db(() => SG.say.of("next", th.ref), null);
    if (said && said.text === next.text) return `<p class="td-th-next">${SG.say("next", th.ref, { label: "td-th-next-k" })}</p>`;
    return `<p class="td-th-next"${srcA(next.src)}><span class="td-th-next-k" data-ui>${nextLabel()}</span> ${esc(next.text)}</p>`;
  };

  /* the voice on the live item: the speaker's bill sentence once the moment has ended, else nothing */
  const voice = (M, size) => {
    const m = M.quote;
    if (!m) return "";
    const line = L.quoteLine(m);
    /* the rag: the last two words travel together, so "$50 ..." never sits alone on the last line (line 5) */
    const text = line ? String(line.text).replace(/ (\S+) (\S+)$/, "\u00a0$1\u00a0$2") : null;
    const q = ui.quote(m, line ? { size, text, at: line.at, about: false } : { size, about: false });
    return q ? `<div class="td-voice"${line && line.src ? srcA(line.src) : ""} data-moment="${esc(m.id)}"${can("watch") ? ` data-href="${esc(L.watchHref(m, line ? { w: wordIndex(m, line.at) } : {}))}"` : ""}>${q}</div>` : "";
  };
  const wordIndex = (m, at) => {
    const w = Array.isArray(m.words) ? m.words : [];
    const t = ms(at) - ms(m.at);
    const i = w.findIndex((x) => x.s >= t - 5);
    return i < 0 ? 0 : i;
  };
  /* the count or the quote, never both: the quote between the moment's end and the roll call */
  const showQuote = (M) => !M.res && !!M.quote && !!voice(M, "s");
  const voiceKey = (M) => (M.quote ? M.quote.id : "") + (M.res ? ":landed" : "");

  /* ---------- the live item, as a card (phone) and as the hero (desktop) ---------- */
  /* one meta line: where and since when (or the roll call once it has landed), then why you see it */
  const liveKicker = (M, desk) => {
    if (M.res) {
      const v = M.res.vote;
      return { text: `${v.chamber_name} vote`, src: ui.ids(v.src), at: v.at, atSrc: ui.ids(v.src, CLOCK) };
    }
    /* one wording on every width: "On the Senate floor since 9:11 AM" */
    if (M.bl && M.bl.since) {
      const where = String(M.bl.text || "On the floor").replace(/\s+now$/i, "");
      return { text: `${where} since ${nb(SG.time.clock(M.bl.since))}`, live: true, src: ui.ids(M.bl.src) };
    }
    if (M.bl) return { text: M.bl.text, live: true, src: M.bl.src };
    /* on the live feed the headline already names the room: the kicker says since when ("Since 1:38 PM") */
    const oh = M.live.hearing;
    if (oh && oh.on_air && oh.when_label) return { text: oh.when_label, live: true, src: ui.ids(oh.when_src, oh.on_air.src) };
    return { text: (M.live.hearing && M.live.hearing.short) || "Live", live: true, src: M.live.src };
  };
  /* the head says the result once: "Passed Senate 27-6" after the roll call, the bill before it */
  const liveTitle = (M) => {
    if (M.res) return { text: `Passed ${M.res.vote.chamber_name} ${M.res.vote.margin}`, src: ui.ids(M.res.vote.src) };
    if (M.bl && M.bl.bill) return { text: `${M.bl.bill} is up.`, src: ui.ids(M.bl.src, M.billRef) };
    return { text: M.live.headline, src: M.live.src };
  };
  /* the room at the replay minute (SG.db.roomStill): the latest real floor frame at or before the clock, with its one
     caption "<who or what> · <time>" from the frame's own record. A board frame keeps its whole picture (no lower-third cut) */
  /* rule 46, one photo: while the hero carries the quote, its picture is the frame Watch's player shows for that moment
     (SG.lane.watch.poster: the same still record and file), so quote to room moves one image and never swaps it.
     Only a frame already past on the clock; otherwise the room still stays */
  const posterPhoto = (M, desk) => {
    const m = M.quote, W = (SG.lane || {}).watch;
    if (!m || !W || !W.poster || !showQuote(M)) return null;
    const wp = db(() => W.poster(m), null);
    const fr = L.frameOf(m);
    if (!wp || !wp.file || !fr || fr.file !== wp.file || !past(fr.at)) return null;
    const sp = m.speaker || {};
    const name = sp.display_name || sp.name || "";
    return { file: wp.file, alt: name ? `${name} speaking` : "", src: ui.ids(wp.src), at: fr.at, caption: name ? `${name} · ${SG.time.clock(fr.at)}` : null,
      board: false, who: name ? { name, src: ui.ids(sp.src || sp.id) } : null, vote: null, crop: "var(--crop-senate)", pos: desk ? "53% 6%" : "53% 0%" };
  };
  const livePhoto = (M, desk) => {
    const own = posterPhoto(M, desk);
    if (own) return own;
    const st = M.still;
    if (!st || !st.file) return null;
    const board = st.shows === "board" || /^board/.test(st.kind || "");
    const who = st.shows === "person" && st.person ? { name: st.person.display_name || st.cap, src: ui.ids(st.src) } : null;
    return { file: st.file, alt: st.alt, src: st.src, at: st.at, caption: st.caption || null, board, who, vote: st.vote || null,
      crop: board ? "0" : "var(--crop-senate)", pos: board ? "50% 50%" : desk ? "53% 6%" : "53% 0%" };
  };
  /* the quote's byline names its speaker: while it shows the person in the photo, the caption names the room (the name appears once) */
  const whoShown = (M, ph) => (ph && ph.who && !(showQuote(M) && M.quote && M.quote.speaker && M.quote.speaker.display_name === ph.who.name) ? ph : null);
  const capTag = (M, ph) => {
    if (!ph || !ph.caption) return "";
    /* rule 35: the room is the phrasebook's one name ("Senate floor"), never worded here */
    const hid = M.live && M.live.hearing && M.live.hearing.hearing_id;
    const roomHtml = hid && SG.say ? db(() => SG.say("room", hid), "") : "";
    const roomText = roomHtml ? db(() => SG.say.text("room", hid), "") : `${M.ch === "H" ? "House" : "Senate"} floor`;
    const byRoom = !!(ph.who && !whoShown(M, ph) && ph.at);
    /* rule 56, one time per card: the status line under it gives the time ("On the Senate floor since 9:11 AM", "Senate vote
       9:17 AM"), so the pill keeps its place word only ("Senate floor", "Senate board"); the frame's time stays behind Sources */
    const k = liveKicker(M, true);
    const timed = !!(k && (k.at || / since /.test(k.text || "")));
    const bare = (c) => String(c || "").replace(/\s*·\s*\d{1,2}:\d{2}(?:\s|\u00a0)?[AP]M$/i, "");
    const text = byRoom ? (timed ? roomText : `${roomText} · ${SG.time.clock(ph.at)}`) : timed ? bare(ph.caption) : ph.caption;
    const html = byRoom && roomHtml ? (timed ? roomHtml : `${roomHtml} · ${esc(nb(SG.time.clock(ph.at)))}`) : esc(nb(text));
    return `<button type="button" class="td-who sg-photo-cap" data-act="sources"${srcA(ph.src)} aria-label="${esc(`${text}. Photo sources`)}">${html}</button>`;
  };
  /* into the live room it is a live action (teal dot); onto the quote's own moment it plays */
  /* the hero's one button is spruce on the photo at every width (rule 14); live, it carries the live dot */
  /* a meeting on the platform's live feed has no clip yet: Watch opens its live page, the legislature's stream */
  const onAirHref = (M) => { const h = M.live && M.live.hearing; return h && h.on_air ? h.route : null; };
  const watchAct = (M) => (can("watch") ? liveWatch(M) : null);
  const liveWatch = (M) => ({ label: "Watch", kind: "spruce", icon: "play", live: !M.quote, href: M.quote ? L.watchHref(M.quote) : onAirHref(M) || "#/watch", attrs: "data-td-watch" });
  /* the Now item is compact (Tal, Nov 5): the roll-call arc lives on the count page, one tap away */
  const countHref = (M) => (M.count ? M.count.route || db(() => SG.db.route(M.count.ref), null) : null);
  const viewCount = (M) => { const href = can("whip") ? countHref(M) : null; return href && allow(href) ? { label: "View count", kind: "secondary", icon: "count", href } : null; };
  /* something is on a floor or in a room right now: otherwise the Now item takes no space */
  const hasNow = (M) => !!(M && M.live && M.live.hearing);
  const liveReason = (M) => (M.live.reason && M.billRef ? { text: M.live.reason, src: followSrc(M.billRef) } : null);


  /* the reason joins the meta line (one line: where and since when, then why) */
  const metaJoin = (html, M) => {
    const r = liveReason(M);
    if (!r) return html;
    return html.replace(/(<div class="sg-card-top">[\s\S]*?)(<\/div>)/, `$1${ui.reason(r.text, { src: r.src })}$2`);
  };
  /* Sim 1 (W36B): the live head opens its bill on every width ("HB1001 is up." reads as the link), so no reader has to search for it */
  const headLink = (html, M) => {
    const href = M.billRef ? db(() => SG.db.route(M.billRef), null) : null;
    if (!href || !allow(href)) return html;
    return html.replace(/(<h2 class="sg-(?:card|hero)-h"[^>]*>)([\s\S]*?)(<\/h2>)/, (m, a, b, c) => `${a}<a class="td-now-link" href="${esc(href)}">${b}</a>${c}`);
  };
  const liveCard = (M) => {
    const ph = livePhoto(M, false);
    const quote = showQuote(M);
    const html = ui.card({
      ref: M.billRef, src: M.live.src, tone: "photo", onair: false,
      photo: ph ? { ...ph, caption: null } : null,
      kicker: liveKicker(M), reason: null, title: liveTitle(M),
      lamps: null, count: null, action: watchAct(M),
    });
    return metaJoin(headLink(ph && ph.board ? html.replace('<div class="sg-photo" ', '<div class="sg-photo td-board" ') : html, M), M)
      /* phone hero (kit-shell): the still sits under the title and the replay line, the words start at its lower edge;
         the status line under the still names the room and the time, so the card carries no caption chip */
      /* the Now card (Nov 5): a compact card in the list, the frame on top, the lines, View count and Watch */
      .replace('<article class="sg-card ', `<article data-td-hero class="td-live td-now sg-card sg-card--inline `)
      .replace('<div class="sg-card-act">', () => { const vc = viewCount(M); return `<div class="sg-card-act">${vc ? ui.button(vc.label, { kind: vc.kind, icon: vc.icon, href: vc.href }) : ""}`; })
      /* rule 53: the quote sits in its own cell above Watch (td-swap), which holds its height from the first frame, so the
         card keeps its size when the quote leaves at the roll call and Watch stays put */
      /* a list card's buttons stand at the page's height (44 px), not the deck's 52 */
      .replace(/ sg-btn--lg/g, "")
      .replace('<div class="sg-card-foot">', `<div class="sg-card-foot"><div class="td-swap"><div class="td-voice-slot">${quote ? voice(M, "s") : ""}</div></div>`);
  };
  const liveHero = (M) => {
    const ph = livePhoto(M, true);
    const vc = viewCount(M);
    return headLink(ui.hero({
      ref: M.billRef, src: M.live.src, onair: false,
      photo: ph ? { ...ph, caption: null } : null,
      kicker: liveKicker(M, true), reason: liveReason(M), title: liveTitle(M),
      /* Tal, Nov 6: the Now strip carries no count line; View count opens it and the head says the result once it lands */
      count: null,
      dek: null, quote: null, actions: [vc, watchAct(M)].filter(Boolean),
    }), M).replace('<article class="sg-hero"', '<article class="sg-hero sg-hero--strip td-now"')
      .replace('<div class="sg-hero-top"><span></span>', `<div class="sg-hero-top">${capTag(M, ph) || "<span></span>"}`);
  };

  /* ---------- a followed bill as one row: its last vote as the lamp tile (the roll-call arc in miniature), the bill,
     its stage now, what is next, and the week's day bars; the row opens the bill ---------- */
  const threadRow = (M, th, o = {}) => {
    if (!th) return "";
    const b = db(() => SG.db.bill(th.ref), null);
    const vs = (db(() => SG.db.votes({ bill: th.ref, pastOnly: true }), []) || []).filter((v) => v.at && past(v.at)).sort((a, z) => ms(a.at) - ms(z.at));
    const v = vs[vs.length - 1] || null;
    const full = v && v.id ? db(() => SG.db.vote(v.id), null) : null;
    const seats = full && full.members && full.members.length ? full.members.map((x) => x.pos) : null;
    const tile = v && v.tally ? ui.tile({ kind: "vote", yes: v.tally.yes, no: v.tally.no, seats, tone: "slate", src: v.src }) : ui.tile({ icon: "doc", src: th.ref });
    /* the live bill says its stage in the one wording ("On the Senate floor since 9:11 AM") */
    const live = !!(M && th.ref === M.billRef && M.bl && M.bl.since && !M.res);
    const stage = live ? liveKicker(M) : th.head && th.head.text ? th.head : null;
    const next = th.next && th.next.text ? th.next : null;
    return `<article class="td-th td-th--row${o.paper ? " td-th--paper" : ""}" data-item data-ref="${esc(th.ref)}"${th.route && allow(th.route) ? ` data-href="${esc(th.route)}" tabindex="0"` : ""}${srcA(th.src)}>` +
      tile +
      `<div class="td-th-txt"><div class="td-th-h"><h3 class="td-th-n"${srcA(th.ref)}>${esc(th.bill)}</h3>` +
      /* rule 31: twins share a title, so the row says which version ("Income tax cut, the House's version") */
      (b && b.title_plain ? `<span class="td-th-t${b.twin && b.version_label ? " td-th-t--v" : ""}"${srcA(b.src || th.ref)}>${esc(b.title_plain)}${b.twin && b.version_label ? esc(`, ${b.version_label}`).replace(/ (\S+)$/, "\u00a0$1") : ""}</span>` : "") + `</div>` +
      (stage ? `<p class="td-th-stage${live ? ` is-live sg-live-t${o.paper ? "" : " sg-live-t--field"}` : ""}"${srcA(stage.src)}>${live ? ui.dot() : ""}${esc(nb(stage.text))}</p>` : "") +
      nextP(th, next) + `</div>` +
      (th.days && th.days.length ? `<div class="td-th-bars">${ui.bars(th.days, { labels: true, src: th.src })}</div>` : "") +
      ui.moreBtn(th.ref, { size: "s", follow: o.follow }) + `</article>`;
  };

  /* ---------- since items ---------- */
  /* a spec whose text is not generated keeps only the record ids (the topic line is never shown here) */
  const isGen = (id) => ((window.__PROV__ || {})[id] || {}).kind === "generated";
  const noGen = (src) => (src == null ? src : ui.ids(src).filter((i) => !isGen(i)));
  /* a committee's name with the chamber and the filler words out, to tell when a line only repeats its card's title */
  const core = (t) => String(t || "").toLowerCase().replace(/&/g, " and ").replace(/\b(senate|house|joint|committee|on|the|and|of)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const specOf = (x, o0 = {}) => {
    /* inGroup: the row sits under its committee's card, so the card title already names the room */
    const { inGroup, ...o } = o0;
    const s = db(() => ui.spec(x, o), null);
    if (!s) return null;
    const out = { ...s, src: noGen(s.src) };
    ["kicker", "title", "dek", "reason", "tile"].forEach((k) => { if (s[k] && s[k].src != null) out[k] = { ...s[k], src: noGen(s[k].src) }; });
    /* rule 49: a meeting's end says it in the phrasebook's one wording ("Joint Budget met until 8:37 AM", as King's page
       does), so the row has a verb and no start-like time in its meta line */
    const hid = x && x.kind === "hearing" && x.ended_at && past(x.ended_at) ? x.hearing_id || x.ref : null;
    const room = !inGroup;
    const met = hid && SG.say ? db(() => SG.say.of("met", hid, { room }), null) : null;
    if (met && met.text) {
      out.title = { text: met.text, src: met.src };
      out.titleSay = db(() => SG.say("met", hid, { room }), "");
      out.at = null;
      if (out.kicker) out.kicker = { ...out.kicker, at: null, atSrc: null };
    }
    return out;
  };
  /* the items since the last visit that the page shows (the live quote rides on the live item, not in the list) */
  L.shown = (M) => M.since.filter((x) => !(M.quote && x.ref === M.quote.id)).sort((a, b) => ms(b.at) - ms(a.at));
  const lastSrc = () => SG.account ? null : db(() => SG.db.clock.last_checked_src, null) || CLOCK;
  /* a reason that repeats the headline ("HB1001 cleared Senate Revenue & Tax" over "Senate Revenue & Tax") says why instead */
  const billOfRef = (ref) => { const m = /^ev:([^:]+):([A-Z]+\d+):/.exec(String(ref || "")); return m ? `bill:${m[1]}:${m[2]}` : null; };
  const sinceSpec = (x, o) => {
    const s0 = specOf(x, o);
    const s = s0 && s0.kicker && s0.kicker.at && s0.title && s0.title.text && String(s0.title.text).indexOf(SG.time.clock(s0.kicker.at)) >= 0
      ? { ...s0, at: null, kicker: { ...s0.kicker, at: null, atSrc: null } } : s0;
    if (!s || !s.reason || !s.reason.text || !s.title || !s.title.text) return s;
    if (String(s.title.text).indexOf(s.reason.text) < 0) return s;
    const b = x.bill_ref || billOfRef(x.ref);
    const lvl = b ? db(() => SG.db.followLevel(b), null) : null;
    if (!b || !(lvl === "All" || lvl === "Major")) return { ...s, reason: null };
    return { ...s, reason: { text: `You follow ${b.split(":").pop()}`, src: followSrc(b) } };
  };
  /* a vote from the day (27-6) is the result: its new row's tile is brass (rule 65); an earlier unread result (79-17,
     29-6) keeps its own tile and the calm unread dot */
  const replayDay = (at) => { try { return !!at && SG.time.date(at) === SG.time.date(SG.clock.now()); } catch (e) { return false; } };
  /* W106F: the end never repeats Coming up: with a Coming up block on the page it carries no Next line and no calendar
     button, and it is never titled "Coming up" itself */
  const endOf = (M, row, o = {}) => {
    const n = o.upShown ? null : M.next.find((x) => x.at) || M.next[0];
    /* rule 55: ui.end prints the one "Next" label; Today passes the step only.
       round 5 (optional): the week's results under the title, one line each, its vote as the source
       ("SB1 · Passed Senate 29-6 · Tue 9:21 AM"); db.votes keeps past votes only and the phrase is null before a vote lands */
    const results = db(() => SG.db.votes({})
      .filter((v) => ms(v.at) >= M.now - 7 * 864e5)
      .map((v) => SG.say.of("result", v.vote_id, { bill: true })).filter(Boolean)
      .map((p) => ({ text: p.text, src: p.src })), []);
    if (!n && !results.length) return '<div class="sg-end" hidden></div>';
    return ui.end({ title: SG.account && results.length ? "Recent votes" : undefined, next: n ? { text: nextLine(n), src: n.src } : null, results, action: can("calendar") && !o.upShown ? { label: "Open calendar", icon: "calendar", href: "#/calendar" } : null, row: !!row });
  };

  /* ---------- Start here: the first-use guide (Tal, Nov 5, round 2) ---------- */
  /* A progress ring, a greeting with the viewer's first name (SG.db.team.me), one line on what StateGov does, then three
     steps, each a real action on today's data with its own button: Follow (Edit opens Following), Watch (the live or latest
     moment) and Report (starts a report on the reader's first watch list). Steps tick from app state: a follow
     (SG.db.follows), a visit to Watch (sg1:guide_watched) and a saved report (components/reports.js). Hide closes it for good (sg1:guide_hide); it also stays closed once all three are
     done. On the phone it is one card: the ring, the next step's title, its sentence and its button. */
  const GUIDE_HIDE = "guide_hide", GUIDE_WATCHED = "guide_watched", GUIDE_LISTS = "guide_lists", GUIDE_AMEND = "guide_amend";
  /* a university's first two steps tick on a visit: the watch lists (#/lists, #/list/<id>) and the amendments (#/bills/amendments) */
  const markWatched = () => {
    const h = location.hash || "";
    const once = (k) => { if (!SG.store.get(k, false)) SG.store.set(k, true); };
    if (/^#\/(?:watch|hearing)\b/.test(h)) once(GUIDE_WATCHED);
    if (/^#\/lists?\b/.test(h)) once(GUIDE_LISTS);
    if (/^#\/(bills\/)?amendments\b/.test(h)) once(GUIDE_AMEND);
  };
  try { window.addEventListener("hashchange", markWatched); markWatched(); } catch (e) { /* no window */ }
  const billNo = (ref) => String(ref || "").split(":").pop();
  const followed = (ref) => { const l = ref ? db(() => SG.db.followLevel(ref), null) : null; return l === "All" || l === "Major"; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const listAnd = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  /* the moment the Watch step opens: the bill on a floor now, else the live item's quote, else the latest confirmed moment */
  const watchTarget = (M) => {
    if (hasNow(M) && M.bl && M.bl.since && !M.res) {
      const where = String(M.bl.text || "On the floor").replace(/\s+now$/i, "");
      return { text: `${M.bl.bill} has been ${where.charAt(0).toLowerCase()}${where.slice(1)} since ${nb(SG.time.clock(M.bl.since))}.`,
        src: ui.ids(M.bl.src), label: `Watch ${M.bl.bill}`, live: !M.quote, href: liveWatch(M).href };
    }
    const m = M.quote || (M.since.filter((x) => x.kind === "moment" && x.moment && /^confirmed/.test(x.moment.speaker_status || "")).sort((a, b) => ms(b.at) - ms(a.at))[0] || {}).moment || null;
    if (m) return { text: `${m.speaker_name || (m.speaker && m.speaker.display_name) || "A member"} on ${(m.bills && m.bills[0] ? billNo(m.bills[0]) : "the bill")}, ${SG.time.when(m.at)}.`, src: ui.ids(m.id, m.speaker_src), label: "Watch", live: false, href: L.watchHref(m) };
    const latest = (() => {
      const days = db(() => SG.lane && SG.lane.watch && SG.lane.watch.shelf ? SG.lane.watch.shelf() : [], []) || [];
      for (const d of days) for (const it of d.items || []) if (it && it.route && allow(it.route)) return it;
      return null;
    })();
    if (latest) return { text: `${latest.title}${latest.when ? `, ${latest.when}` : ""}.`, src: ui.ids(latest.src), label: "Watch", live: false, href: latest.route };
    return { text: "", src: null, label: "Watch", live: false, href: "#/watch" };
  };
  /* the university's guide (P0-1): the watch lists, the amendments on them, and an outside read of one bill */
  const orgSteps = () => {
    const C = SG.lane && SG.lane.college;
    const lists = C && C.ready && C.ready() ? db(() => C.lists(), []) : [];
    const keys = [...new Set(lists.flatMap((l) => l.keys))];
    const create = SG.account && !lists.length && C && C.ready() && (!SG.workspace || SG.workspace.canWrite());
    const demo = lists.some((l) => !l.mine);
    const am = lists.length ? (db(() => C.amendments(), []) || []).filter((a) => keys.includes(a.key) && C.inRange(a.d, "30")) : [];
    const first = lists.slice().sort((a, b) => b.keys.length - a.keys.length)[0] || null;
    return [
      { key: "lists", label: "Lists", title: create ? "Build your first watch list" : "Open your watch lists", done: !!db(() => SG.store.get(GUIDE_LISTS, false), false),
        sub: lists.length ? { text: `${plural(lists.length, "list", "lists")} hold ${plural(keys.length, "bill", "bills")}.`, src: lists.map((l) => l.src), demo } : { text: "" },
        btn: create ? { label: "New watch list", icon: "plus", attrs: 'data-cd="new-list" aria-haspopup="dialog"' } : { label: "Open watch lists", href: "#/lists", icon: "list" } },
      { key: "amend", label: "Amendments", title: "Check amendment alerts", done: !!db(() => SG.store.get(GUIDE_AMEND, false), false),
        sub: lists.length ? { text: `${plural(am.length, "amendment", "amendments")} on your lists in 30 days.`, src: am.length ? am.slice(0, 30).map((a) => a.src) : lists.map((l) => l.src) } : { text: "" },
        btn: { label: "Open amendments", href: "#/bills/amendments", icon: "amend" } },
      { key: "report", label: "Review", title: "Send a bill for review", done: (db(() => SG.store.get("review_sends", []), []) || []).length > 0,
        sub: { text: "Ask a campus office to read a bill, with a response deadline.", src: ["demo:college-sends"], demo: true },
        btn: { label: "Send a bill", href: first ? `#/list/${encodeURIComponent(first.id)}` : "#/lists", icon: "share" } },
    ].filter((s) => !(SG.account && s.key === "report"))
      .filter((s) => can({ lists: "watch_lists", amend: "amendments", report: "feedback" }[s.key]) && (s.key !== "report" || can("watch_lists")));
  };
  const isOrg = () => db(() => SG.lane.college.isOrg(), false);
  const guideSteps = (M) => {
    if (isOrg()) return orgSteps();
    const fl = (db(() => SG.db.follows(), []) || []).filter((f) => f && f.level !== "Off");
    const nOf = (t) => fl.filter((f) => f.type === t).length;
    const parts = [[nOf("bill"), "bill", "bills"], [nOf("committee"), "committee", "committees"]]
      .filter((p) => p[0] > 0).map((p) => plural(...p));
    /* the report step (W57A): a report on the reader's first watch list, the one kind of list */
    const C = SG.lane && SG.lane.college;
    const lists = C && C.ready && C.ready() ? db(() => C.lists(), []) || [] : [];
    const first = lists.slice().sort((x, y) => y.keys.length - x.keys.length)[0] || null;
    const made = (db(() => SG.lane.reports.saved(), []) || []).length;
    const w = watchTarget(M);
    return [
      { key: "follow", label: "Follow", title: fl.length ? "What you follow" : "Follow your first bill", done: fl.length > 0,
        sub: parts.length ? { text: `You follow ${listAnd(parts)}.`, src: fl.flatMap((f) => followSrc(f.ref)) } : { text: "" },
        btn: { label: fl.length ? "Edit follows" : "Browse bills", href: fl.length ? "#/following" : "#/bills", icon: fl.length ? null : "plus" } },
      { key: "watch", label: "Watch", title: "Watch the legislature", done: !!db(() => SG.store.get(GUIDE_WATCHED, false), false),
        sub: { text: w.text, src: w.src }, btn: { label: w.label, href: w.href, live: w.live, icon: w.live ? null : "play", watch: true } },
      { key: "report", label: "Report", title: "Report on a watch list", done: made > 0,
        sub: first ? { text: `Start a report on ${first.name}.`, src: [first.src], demo: !first.mine } : { text: "" },
        btn: { label: "Start a report", href: first ? `#/reports/new?kind=list&scope=${encodeURIComponent(first.id)}` : "#/reports", icon: "report" } },
    ].filter((s) => !(SG.account && s.key === "report"))
      .filter((s) => s.key === "follow" || can(s.key === "watch" ? "watch" : "reports"));
  };
  const guideShown = (M) => !db(() => SG.store.get(GUIDE_HIDE, false), false) && guideSteps(M).some((s) => !s.done);
  /* the ring: done steps of three, one stroke on the rule's ring */
  const ring = (n, of) => {
    const C = 2 * Math.PI * 15;
    return `<span class="td-ring" role="img" aria-label="${n} of ${of} steps done" data-ui><svg viewBox="0 0 36 36" aria-hidden="true">` +
      `<circle class="td-ring-bg" cx="18" cy="18" r="15"/><circle class="td-ring-fg" cx="18" cy="18" r="15" stroke-dasharray="${((C * n) / of).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 18 18)"/></svg>` +
      `<span class="td-ring-n" aria-hidden="true">${n}/${of}</span></span>`;
  };
  /* a step's sentence: the record's words with their sources, and the Demo mark beside a Demo client */
  const glue = (t) => String(t || "").replace(/ (\S+)$/, "\u00a0$1");
  const stepSub = (s) => !s.sub.text ? "" : `<p class="td-guide-s"${s.sub.src ? srcA(s.sub.src) : " data-ui"}>${esc(glue(s.sub.text))}${s.sub.demo ? ` ${ui.flag("demo", { inline: true })}` : ""}</p>`;
  /* P1-9: only the next open step is filled; a Watch step takes the live fill when it is that step */
  const stepBtn = (s, primary) => {
    const b = s.btn;
    const kind = primary && !s.done ? (b.watch ? "spruce" : "fill") : "secondary";
    return ui.button(b.label, { kind, size: "s", href: b.href, icon: b.icon || undefined, live: b.live && !s.done, act: b.act, attrs: `data-td-step="${s.key}"${b.attrs ? " " + b.attrs : ""}` });
  };
  const guideHtml = (M, phone, force) => {
    if (!force && !guideShown(M)) return "";
    if (db(() => SG.store.get(GUIDE_HIDE, false), false)) return "";
    const steps = guideSteps(M);
    const done = steps.filter((s) => s.done).length;
    const cur = steps.findIndex((s) => !s.done);
    const hide = ui.button("Hide", { kind: "quiet", size: "s", attrs: "data-td-guide-hide" });
    if (phone) {
      const s = steps[cur];
      return `<section class="td-guide td-guide--one${s ? "" : " is-all"}" aria-label="Start here" data-mark-scope>` +
        ring(done, steps.length) +
        `<div class="td-guide-txt">${s ? `<p class="td-guide-t" data-ui>${esc(s.title)}</p>${stepSub(s)}` : `<p class="td-guide-t" data-ui>You are set</p>`}</div>` +
        `<div class="td-guide-foot"><span class="td-guide-k" data-ui>${s ? `${done} of ${steps.length} done` : "Done"}</span>${hide}${s ? stepBtn(s, true) : ""}</div></section>`;
    }
    /* W30B: one hairline card, the ring and the head at the left, then the three steps side by side, each its number,
       title, sentence and button */
    const step = (s, i) => `<li class="td-guide-step${s.done ? " is-done" : ""}${i === cur ? " is-cur" : ""}" data-step="${s.key}">` +
      (s.done ? `<span class="td-guide-n" role="img" aria-label="Done" data-ui>${ui.icon("check")}</span>` : `<span class="td-guide-n" aria-hidden="true" data-ui>${i + 1}</span>`) +
      `<div class="td-guide-b"><h3 class="td-guide-t" data-ui><span class="vh">Step ${i + 1}, ${esc(s.label)}: </span>${esc(glue(s.title))}</h3>${stepSub(s)}<div class="td-guide-act">${stepBtn(s, i === cur)}</div></div></li>`;
    return `<section class="td-guide td-guide--desk${cur < 0 ? " is-all" : ""}" aria-labelledby="td-guide-h" data-mark-scope>` +
      `<header class="td-guide-top">${ring(done, steps.length)}<div class="td-guide-hd">` +
      `<h2 class="td-guide-h" id="td-guide-h" data-ui>${cur < 0 ? "You are set" : "Start here"}</h2>${hide}</div></header>` +
      `<ol class="td-guide-steps">${steps.map(step).join("")}</ol></section>`;
  };

  /* ---------- the feed as story cards (Tal, Nov 5, round 2) ---------- */
  /* One card per followed bill or committee with news since the last visit. Companion bills with the same text (bill.twin,
     relation identical) share one card under the plain short name (bill.title_plain, as on Following). A bill card draws
     each bill's path from its own record (SG.db.thread steps); every event under it is one row with one tile and one tag by
     kind. The live floor row rides at the top of its bill's card while the bill is up. */
  const CHN = { H: "House", S: "Senate" };
  const keyOf = (x) => x.bill || x.bill_ref || billOfRef(x.ref) || (x.committee && x.committee.id) || x.ref;
  const twinRef = (ref) => { const b = /^bill:/.test(ref) ? db(() => SG.db.bill(ref), null) : null; return b && b.twin && b.twin.relation === "identical" && b.twin_ref ? b.twin_ref : null; };
  const floorUp = (M) => !!(M.bl && M.bl.since && !M.res && hasNow(M) && M.billRef && followed(M.billRef));
  const evKey = (r) => (r.floor ? `floor:${r.ref}` : r.x.ref);
  L.groups = (M) => {
    const G = new Map();
    const gid = (k) => { const t = twinRef(k); return t ? [k, t].sort((a, b) => billNo(a).localeCompare(billNo(b))).join(" ") : k; };
    const add = (k, row) => {
      const id = gid(k);
      if (!G.has(id)) G.set(id, { id, key: k, refs: /^bill:/.test(k) ? id.split(" ") : [], rows: [] });
      G.get(id).rows.push(row);
    };
    L.shown(M).forEach((x) => add(keyOf(x), { x }));
    if (floorUp(M)) add(M.billRef, { floor: true, ref: M.billRef });
    const at = (r) => (r.floor ? M.now : ms(r.x.at));
    const list = [...G.values()];
    list.forEach((g) => { g.rows.sort((a, b) => at(b) - at(a)); g.top = at(g.rows[0]); });
    return list.sort((a, b) => b.top - a.top);
  };

  /* the path: committee, floor, the other chamber's committee and floor, Governor. A step is done when its record is in the
     thread (its result and day under it); a step the record skips before a done one shows done with no date; the floor the
     bill is on is now (teal, the halo); the first open step after the last done one is next (dashed); the rest are later */
  const track = (M, ref, phone) => {
    const b = db(() => SG.db.bill(ref), null);
    const th = db(() => SG.db.thread(ref), null);
    if (!b) return "";
    const o = b.chamber === "S" ? "S" : "H", x = o === "H" ? "S" : "H";
    const steps = ((th && th.steps) || []).filter((s) => s && (!s.at || past(s.at)));
    const by = (st) => steps.filter((s) => s.stage === st).pop() || null;
    const defs = [
      { st: `committee_${o}`, long: `${CHN[o]} committee`, short: "Cmte", ch: o },
      { st: `passed_${o}`, long: `${CHN[o]} floor`, short: CHN[o], ch: o, floor: true },
      { st: `committee_${x}`, long: `${CHN[x]} committee`, short: "Cmte", ch: x },
      { st: `passed_${x}`, long: `${CHN[x]} floor`, short: CHN[x], ch: x, floor: true },
      { st: "governor", long: "Governor", short: "Gov" },
    ];
    const live = floorUp(M) && M.billRef === ref ? M.bl : null;
    defs.forEach((d) => {
      d.rec = d.st === "governor" ? by("enacted") : by(d.st);
      d.sent = d.st === "governor" ? by("to_governor") : null;
      d.now = !d.rec && ((live && d.floor && d.ch === live.chamber) || !!d.sent);
    });
    const reach = defs.reduce((n, d, i) => (d.rec || d.now ? i : n), -1);
    let nextSet = defs.some((d) => d.now);
    defs.forEach((d, i) => {
      d.state = d.rec ? "done" : d.now ? "now" : i < reach ? "done" : "later";
      if (d.state === "later" && !nextSet && i > reach) { d.state = "next"; nextSet = true; }
    });
    const awaiting = b.status && b.status.awaiting ? b.status : null;
    const sub = (d) => {
      if (d.state === "done" && d.rec) {
        const m = /(\d{1,3}-\d{1,3})/.exec(d.rec.label || "");
        const act = /\b(Act \d+)\b/.exec(d.rec.label || "");
        const t = [m && d.floor ? m[1] : act ? act[1] : null, phone ? null : d.rec.day].filter(Boolean).join(" · ") || (phone ? "" : d.rec.day || "");
        return t ? `<span class="td-step-s"${srcA(d.rec.src)}>${esc(t)}</span>` : "";
      }
      if (d.state === "now" && live) return `<span class="td-step-s td-step-s--now"${srcA(live.src)}>${esc(phone ? "Now" : `Since ${nb(SG.time.clock(live.since))}`)}</span>`;
      if (d.state === "now" && d.sent) return `<span class="td-step-s td-step-s--now"${srcA(d.sent.src)}>${esc(phone ? "Now" : `Sent ${d.sent.day || ""}`.trim())}</span>`;
      if (d.state === "next" && awaiting && d.ch === awaiting.awaiting && d.floor) return `<span class="td-step-s"${srcA(awaiting.src)}>Awaiting</span>`;
      return "";
    };
    const label = (d) => `${d.long}${d.state === "now" ? ", now" : d.state === "next" ? ", next" : d.state === "done" ? ", done" : ""}`;
    return `<div class="td-track" data-bill="${esc(ref)}"><span class="td-track-n"${srcA(ref)}>${esc(billNo(ref))}</span>` +
      `<ol class="td-steps" aria-label="${esc(`${billNo(ref)} path`)}">` +
      defs.map((d) => `<li class="td-step is-${d.state}" aria-label="${esc(label(d))}"><i class="td-step-dot" aria-hidden="true"></i>` +
        `<span class="td-step-l" data-ui>${esc(phone ? d.short : d.long)}</span>${sub(d)}</li>`).join("") + `</ol></div>`;
  };

  /* one event row: one tile and one tag by kind, the title, one line under it, the time at the right, the row's menu */
  const TAGS = { pass: "Passed", fail: "Failed", rec: "Recommended", spoke: "Spoke", floor: "On the floor", met: "Met", item: "Update" };
  const evKind = (x) => {
    if (x.kind === "vote") return x.vote && x.vote.result && x.vote.result !== "passed" ? "fail" : "pass";
    if (x.kind === "committee") return "rec";
    if (x.kind === "moment") return x.moment && x.moment.speaker && /^confirmed/.test(x.moment.speaker_status || "") ? "spoke" : "item";
    if (x.kind === "hearing") return "met";
    return "item";
  };
  const tag = (k) => `<span class="td-tag td-tag--${k}" data-ui>${esc(TAGS[k])}</span>`;
  /* P1-10: no tag when the headline already says it in its first words ("SB1 recommended for passage", "Joint Budget met") */
  const saysTag = (k, text) => {
    const w = TAGS[k] && k !== "floor" && k !== "item" ? TAGS[k].toLowerCase() : "";
    return !!w && new RegExp(`^(\\S+\\s+){0,3}${w}\\b`, "i").test(String(text || ""));
  };
  const evTime = (at, src, phone) => {
    if (!at) return "";
    const today = replayDay(at);
    const t = phone && !today ? String(SG.time.when(at)).split(" ")[0] : null;
    return `<span class="td-ev-at">${ui.time(at, { src, text: t || undefined })}</span>`;
  };
  const floorRow = (M, phone) => {
    const k = liveKicker(M);
    const href = can("watch") ? liveWatch(M).href : db(() => SG.db.route(M.billRef), null);
    return `<article class="td-ev td-ev--floor" data-item data-ev="floor:${esc(M.billRef)}" data-ref="${esc(M.billRef)}"${href ? ` data-href="${esc(href)}" tabindex="0"` : ""}${srcA(M.bl.src)}>` +
      `<span class="td-ev-ic td-ev-ic--floor" aria-hidden="true">${ui.icon("play")}</span>` +
      `<div class="td-ev-txt"><p class="td-ev-h">${tag("floor")} <span${srcA(M.bl.src, M.billRef)}>${esc(`${M.bl.bill} is up`)}</span></p>` +
      `<p class="td-ev-s"${srcA(k.src)}>${esc(nb(k.text))}</p></div>` +
      `<span class="td-ev-at td-ev-now" data-ui>${ui.dot()}Now</span>${ui.moreBtn(M.billRef, { size: "s" })}</article>`;
  };
  /* group: the committee card's title, when the row sits under one (Tal, Pixel 7, Dec 1: the committee's name once) */
  const evRow = (M, x, isNew, phone, group) => {
    const s = sinceSpec(x, { lamps: false, inGroup: !!group });
    if (!s) return "";
    const k = evKind(x);
    const title = s.title && s.title.text ? s.title : { text: x.title, src: x.src };
    const titleHtml = s.titleSay && s.title && s.title.text === title.text ? s.titleSay : `<span${srcA(title.src)}>${esc(nb(title.text))}</span>`;
    let ic = "";
    const v = x.vote || {};
    if (k === "pass" || k === "fail") {
      const yes = (x.tally && x.tally.yes) != null ? x.tally.yes : v.tally && v.tally.yes;
      const brass = isNew && replayDay(x.at);
      ic = `<span class="td-ev-ic td-ev-ic--${k}${brass ? " td-ev-ic--brass" : ""}"${srcA(v.src || x.src)} role="img" aria-label="${esc(`${yes} yes`)}">${esc(yes)}</span>`;
    } else if (k === "rec") ic = `<span class="td-ev-ic td-ev-ic--rec" aria-hidden="true">${ui.icon("committee")}</span>`;
    else if (k === "spoke") ic = `<span class="td-ev-ic td-ev-ic--spoke">${ui.portrait(x.moment.speaker, { size: "s", square: true, alt: "" })}<span class="td-ev-play" aria-hidden="true">${ui.icon("play")}</span></span>`;
    else if (k === "met") ic = `<span class="td-ev-ic td-ev-ic--met" aria-hidden="true">${ui.icon("record")}</span>`;
    else ic = `<span class="td-ev-ic td-ev-ic--met" aria-hidden="true">${ui.icon("doc")}</span>`;
    /* the line under the title: where it happened, said by the record */
    const room = x.moment && x.moment.hearing_title ? { text: x.moment.hearing_title, src: x.moment.hearing_ref || x.ref } : null;
    let line = k === "pass" || k === "fail" ? (v.chamber_name ? { text: `${v.chamber_name} vote`, src: v.src } : null)
      : k === "rec" ? (x.outcome ? { text: x.outcome, src: x.src } : x.committee ? { text: x.committee.short, src: x.committee.src } : null)
      : k === "spoke" ? room
      : k === "met" ? { text: "Open the hearing", ui: true } : s.dek && s.dek.text ? s.dek : null;
    if (line && group && !line.ui && core(line.text) === core(group)) line = null;
    const lineHtml = line ? `<p class="td-ev-s"${line.ui ? " data-ui" : srcA(line.src)}>${esc(nb(line.text))}</p>` : "";
    return `<article class="td-ev${isNew ? " td-ev--new" : ""}" data-item data-ev="${esc(x.ref)}" data-ref="${esc(x.ref)}"${x.route && allow(x.route) ? ` data-href="${esc(x.route)}" tabindex="0"` : ""}${srcA(s.src || x.src)}>` +
      ic + `<div class="td-ev-txt"><p class="td-ev-h">${saysTag(k, title.text) ? "" : `${tag(k)} `}${titleHtml}</p>${lineHtml}</div>` +
      (k === "met" ? "" : evTime(x.at, x.src, phone)) + ui.moreBtn(x.ref, { size: "s" }) + `</article>`;
  };
  /* the subtitle in sentence case ("TO REDUCE THE INCOME TAX RATES ..." reads "To reduce the income tax rates ...") */
  const sentence = (t) => { const s = String(t || "").trim(); if (!s || s !== s.toUpperCase()) return s; const l = s.toLowerCase().replace(/\barkansas\b/g, "Arkansas"); return l.charAt(0).toUpperCase() + l.slice(1); };
  const PHONE_ROWS = 3;
  const storyCard = (M, g, S, phone, open, pos) => {
    const bills = g.refs.map((r) => db(() => SG.db.bill(r), null)).filter(Boolean);
    const fresh = g.rows.filter((r) => r.x && !S.has(r.x.ref));
    let kick, title, sub = "";
    if (bills.length) {
      const fol = g.refs.filter(followed);
      kick = fol.length ? { text: `You follow ${listAnd(fol.map(billNo))}`, src: fol.flatMap(followSrc) } : { text: listAnd(g.refs.map(billNo)), src: g.refs };
      const b = bills[0];
      const twin = bills.length > 1 && b.twin ? b.twin.src : null;
      title = { text: b.title_plain || b.label || billNo(b.ref || g.refs[0]), src: ui.ids(b.src, twin) };
      if (b.subtitle) sub = `<p class="td-story-sub"${srcA(b.subtitle_src || b.src)}>${esc(sentence(b.subtitle))}</p>`;
    } else {
      const c = /^committee:/.test(g.key) ? db(() => SG.db.committee(g.key), null) : null;
      const x0 = (g.rows.find((r) => r.x) || {}).x || {};
      const short = (x0.committee && x0.committee.short) || (c && c.name) || x0.title || "";
      kick = followed(g.key) ? { text: `You follow ${short}`, src: followSrc(g.key) } : x0.reason ? { text: x0.reason, src: followSrc(g.key) } : null;
      title = { text: (c && (c.name_plain || c.name)) || short, src: c ? c.id : x0.src };
    }
    const rows = g.rows.map((r) => (r.floor ? floorRow(M, phone) : evRow(M, r.x, !S.has(r.x.ref), phone, bills.length ? null : title.text)));
    const extra = phone && !open ? Math.max(0, rows.length - PHONE_ROWS) : 0;
    const badge = `<span class="td-story-new"${srcA(fresh.map((r) => r.x.src), lastSrc())}${fresh.length ? "" : " hidden"}>${fresh.length} new</span>`;
    /* a feed's children are articles (WCAG 1.3.1, 4.1.2) */
    return `<article class="td-story${open ? " is-open" : ""}" data-story="${esc(g.id)}" aria-label="${esc(title.text)}"${pos ? ` aria-posinset="${pos[0]}" aria-setsize="${pos[1]}"` : ""}>` +
      `<header class="td-story-h">${kick ? `<p class="td-story-k"${srcA(kick.src)}>${esc(kick.text)}</p>` : ""}` +
      `<h3 class="td-story-t"${srcA(title.src)}>${esc(title.text)}</h3>${badge}${sub}</header>` +
      (bills.length ? `<div class="td-tracks">${g.refs.map((r) => track(M, r, phone)).join("")}</div>` : "") +
      `<div class="td-evs">${rows.join("")}</div>` +
      (extra ? `<button class="td-story-more" type="button" data-td-more data-ui>Show ${extra} more</button>` : "") + `</article>`;
  };

  /* Ended moments from the same ranked list as Watch. */
  const MO_MAX = 8;
  const srcG = (...xs) => { const a = noGen(xs) || []; return a.length ? ` data-src="${esc(a.join(" "))}"` : ""; };
  const tagG = (...xs) => srcG(...xs) || " data-ui";
  const confirmed = (m) => !!(m && /^confirmed/.test(m.speaker_status || "") && m.speaker && (m.speaker.display_name || m.speaker.name));
  /* a short verbatim cut: the hook (Watch's hookExcerpt: the excerpt from its first real sentence, opening courtesy
     skipped) up to about 22 words, closing at a full stop when one falls past the tenth word */
  const moCut = (m) => {
    const W = SG.lane.watch;
    const ex = String((m && (W && W.hookExcerpt ? db(() => W.hookExcerpt(m), "") : "") || (m && (m.excerpt || m.caption))) || "").trim();
    const lead = /^\.\.\.\s/.test(ex) ? "... " : "";
    const w = ex.replace(/^\.\.\.\s*/, "").replace(/\s*\.\.\.$/, "").split(/\s+/).filter(Boolean);
    const tail = /\s\.\.\.$/.test(ex);
    if (w.length <= 22) return lead + w.join(" ") + (tail ? " ..." : "");
    let end = -1;
    for (let i = 21; i >= 9; i--) if (/[^.][.?!]["”]?$/.test(w[i])) { end = i; break; }
    const kept = w.slice(0, end >= 0 ? end + 1 : 22);
    while (kept.length && /^(?:\.\.\.|…)$/.test(kept[kept.length - 1])) kept.pop();
    return lead + kept.join(" ") + (end >= 0 ? "" : " ...");
  };
  /* Watch's thumb(row) when it gives a picture ({still, href}); else the moment's own frame (a pointer moment's still, or
     Watch's poster, which puts the speaker's frame over a chamber title card) */
  const moThumb = (x) => {
    const W = SG.lane.watch || {};
    const t = typeof W.thumb === "function" ? db(() => W.thumb(x), null) : null;
    const m = x.m;
    const still = t && t.still && (t.still.file || typeof t.still === "string") ? (typeof t.still === "string" ? { file: t.still } : t.still) : null;
    const own = m.still && (m.still.file || typeof m.still === "string") ? (typeof m.still === "string" ? { file: m.still, src: m.still_src } : m.still) : null;
    const pic = still || own || (W.poster ? db(() => W.poster(m), null) : null) || (m.poster ? { file: m.poster, src: m.poster_src } : null);
    /* the poster shows the excerpt, so Watch starts at its first word; a pointer moment (no clip) takes Watch's own link */
    const href = (m.pointer && t && typeof t.href === "string" && /^#\/watch\b/.test(t.href) && t.href) || (W.link ? W.link(m.id, { excerpt: true }) : L.watchHref(m));
    return { pic: pic && pic.file ? pic : null, href };
  };
  L.moPlayable = (x) => {
    const W = SG.lane.watch, m = x && x.m;
    if (!m || !m.id || !W) return false;
    const r = (typeof W.isPointer === "function" && W.isPointer(m.id) ? db(() => W.pointer(m.id), null) : db(() => SG.db.moment(m.id), null)) || m;
    if (r.video || m.video) return true;
    const full = r.pointer && typeof W.fullVideo === "function" ? db(() => W.fullVideo(r), null) : null;
    return !!(full && full.url);
  };
  L.moments = (M) => {
    const W = SG.lane.watch;
    /* rule 66, one fact in one place: the quote the Now item carries is not a poster too (as the since list leaves it out) */
    const held = M && M.quote && db(() => showQuote(M), false) ? M.quote.id : null;
    if (!can("watch") || !W || typeof W.list !== "function") return { rows: [], scope: "following" };
    const ended = (x) => !!(x && x.m && past(x.m.ends_at || x.m.at)) && x.m.id !== held;
    let scope = "following";
    let rows = (db(() => W.list({ scope: "following", filters: {} }), []) || []).filter(ended);
    /* Watch's "following" keeps its whole list when nothing followed has a moment (lead 2 or less is what you follow and
       the live bill); then the row is everything, titled so */
    if (!rows.some((x) => x.lead == null || x.lead <= 2)) {
      scope = "all";
      rows = (db(() => W.list({ scope: "all", filters: {} }), []) || []).filter(ended);
    }
    /* a pointer (a transcript passage with no clip) that holds a clip in the list says the same moment twice: the clip stays */
    const clips = rows.filter((x) => !x.m.pointer);
    rows = rows.filter((x) => !x.m.pointer || !clips.some((c) => c.m.hearing_id === x.m.hearing_id && ms(c.m.at) >= ms(x.m.at) && ms(c.m.at) <= ms(x.m.ends_at || x.m.at)));
    /* W106F: a moment with nothing to play (no clip, no recording behind a passage) is a dead card: it is not drawn */
    rows = rows.filter(L.moPlayable);
    const deck = L.moDeck(rows, MO_MAX);
    /* Lead with a confirmed voice when the same lead hearing and bill already have a recorded turn in the deck. */
    const first = deck[0];
    if (first?.m.pointer) {
      const featured = deck.findIndex((x) => confirmed(x.m) && !L.moProc(x) && x.lead === first.lead &&
        x.m.hearing_id === first.m.hearing_id && x.m.bills?.[0] === first.m.bills?.[0]);
      if (featured > 0) deck.unshift(deck.splice(featured, 1)[0]);
    }
    return { rows: deck, scope };
  };
  /* The deck from Watch's ranked rows: what was said decides inside each tier (lead first, then Watch's score, which carries
     salience), substance before procedure (the roll call machine, the clerk, prayer, motions never lead while a real
     moment is there), and the first four slots hold one moment per voice and at most two per room while others wait. */
  const moVoice = (m) => {
    const sp = m && m.speaker, v = m && m.voice;
    if (sp && (sp.id || sp.name)) return `p:${sp.id || sp.name}`;
    if (v && v.name) return `v:${v.name}`;
    return m && m.pointer ? `h:${m.hearing_id}` : null; /* an unnamed passage: one per room's unnamed voices */
  };
  L.moProc = (x) => {
    const W = SG.lane.watch, m = x && x.m;
    if (!m) return true;
    if ((x.reason && x.reason.tier === 4) || x.kind === "procedure" || x.kind === "routine motion") return true;
    return !!(W && (db(() => W.procedural(m), false) || db(() => W.rollCall(m), false)));
  };
  L.moDeck = (rows, max = MO_MAX) => {
    const list = (rows || []).filter((x) => x && x.m);
    const tier = (x) => (x.lead == null ? 9 : Math.min(x.lead, 2)); /* what you follow (0 to 2) holds its place; the rest by score */
    const ranked = list.map((x, i) => ({ x, i, proc: L.moProc(x) }))
      .sort((a, b) => (a.proc - b.proc) || (tier(a.x) - tier(b.x)) || ((b.x.score || 0) - (a.x.score || 0)) || (a.i - b.i));
    const deck = [], voices = new Set(), rooms = new Map();
    const take = (r) => { deck.push(r); const v = moVoice(r.x.m); if (v) voices.add(v); rooms.set(r.x.m.hearing_id, (rooms.get(r.x.m.hearing_id) || 0) + 1); };
    for (const r of ranked) {
      if (deck.length >= Math.min(4, max)) break;
      const v = moVoice(r.x.m);
      if ((v && voices.has(v)) || (rooms.get(r.x.m.hearing_id) || 0) >= 2) continue;
      take(r);
    }
    for (const r of ranked) { if (deck.length >= max) break; if (!deck.includes(r)) take(r); }
    /* the first four keep rank order among themselves; the rest follow in rank order */
    const head = deck.slice(0, Math.min(4, max)).sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
    return head.concat(deck.slice(head.length)).map((r) => r.x);
  };
  const moSig = (MO) => JSON.stringify([MO.scope, can("clips"), ...MO.rows.map(({ m, reason }) => [m.id, reason?.text, reason?.demo])]);
  const moCard = (x) => {
    const W = SG.lane.watch, { m, room, reason: r } = x, sp = confirmed(m) && m.speaker;
    const th = moThumb(x), href = esc(th.href), bill = (m.bills || [])[0];
    const roomName = `<span${tagG(room.src)}>${room.html || esc(room.short)}</span>`;
    const when = W.say("moment-time", m) || `<span${tagG(m.id, m.timing_src)}>${esc(nb(SG.time.when(m.at)))}</span>`;
    const badge = bill ? `<span${tagG(bill, m.bill_src)}>${esc(billNo(bill))}</span>` : room.short && roomName;
    /* W106J: the poster link's name holds the words it shows (the badge and the length), so a voice user can say what
       they see (axe label-content-name-mismatch) */
    const plain = (h) => String(h || "").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const phName = ["Watch the moment", bill ? billNo(bill) : room.short ? plain(room.html) || room.short : "the meeting", m.dur_ms > 0 ? SG.time.mmss(m.dur_ms) : ""].filter(Boolean).join(", ");
    const dur = m.dur_ms > 0 ? `<span class="td-mo-duration"${tagG(m.id, m.timing_src)}>${esc(SG.time.mmss(m.dur_ms))}</span>` : "";
    const who = sp ? `<span${tagG(sp.src, m.speaker_src)}>${esc(sp.display_name || sp.name)}</span>` : roomName;
    const face = sp ? ui.portrait(sp, { size: "s", square: true, alt: "" }) : `<span class="td-mo-room" aria-hidden="true">${ui.icon("hearings")}</span>`;
    const why = r?.text && (!r.roomOnly || r.demo) ? `<p class="td-mo-why"${tagG(r.src)}>${esc(r.text)}${r.demo ? " " + ui.flag("demo", { inline: true }) : ""}</p>` : "";
    const clip = can("clips") ? (m.pointer ? W.liveClipHref(m) || `#/clip/live/${encodeURIComponent(m.hearing_id)}?s=${m.start_ms}&e=${m.end_ms}` : W.clipHref(m)) : "";
    return `<li class="td-mo-i"><article class="td-mo" data-mo="${esc(m.id)}" data-ref="${esc(m.id)}">` +
      /* W106F: the poster is a link to Watch at the moment (no player on Today). Under the picture sits a quiet panel with
         the room's mark (and its name, when the badge carries the bill), which shows when the keyframe is missing or does
         not load (.is-nopic) */
      `<a class="td-mo-ph${th.pic ? "" : " is-nopic"}" href="${href}" data-mo-watch tabindex="-1" aria-label="${esc(phName)}">` +
      `<span class="td-mo-fb" aria-hidden="true">${ui.icon("hearings")}${bill && room.short ? `<span class="td-mo-fb-n">${esc(room.short)}</span>` : ""}</span>` +
      (th.pic ? `<img src="${esc(th.pic.file)}" alt="" decoding="async" loading="lazy"${srcG(th.pic.src)}>` : "") +
      `${badge ? `<span class="td-mo-badge">${badge}</span> ` : ""}` +
      `<span class="td-mo-controls"><span class="td-mo-control" aria-hidden="true">${ui.icon("play")}</span>${dur}</span></a>` +
      `<div class="td-mo-body"><a href="${href}" data-mo-watch><q class="td-mo-q" data-quote${tagG(m.excerpt_src, m.caption_src)}>${esc(moCut(m))}</q></a>` +
      `<div class="td-mo-credit"><a href="${href}" data-mo-watch class="td-mo-by">${face}<span><strong>${who}</strong><small>${sp && room.short ? roomName + " · " : ""}${when}</small></span></a>${why}</div></div>` +
      `<footer class="td-mo-actions"><a href="${href}" data-mo-watch data-ui>${ui.icon("play")}Watch</a>` +
      `<button type="button" data-mo-share data-ui>${ui.icon("share")}Share</button>` +
      (clip ? `<a href="${esc(clip)}" data-ui>${ui.icon("clip")}Clip</a>` : (SG.features && typeof SG.features.isCommercialGate === "function" && SG.features.isCommercialGate("clips") ? `<button type="button" data-mo-upgrade data-ui>${ui.icon("clip")}Clip <small>Pro</small></button>` : "")) +
      `</footer></article></li>`;
  };
  const momentsSec = (MO, desk) => {
    if (!MO.rows.length) return "";
    const title = MO.scope === "following" ? "Moments you follow" : "Moments";
    /* W106F: the row is a scroller of whole cards (three on a desk, two on a tablet, one on a phone; today.css), stepped by
       the arrows at every width, so no card rests half cut at the edge */
    const arrows = `<span class="td-mo-nav">${ui.button("Earlier moments", { kind: "secondary", size: "s", icon: "back", iconOnly: true, attrs: 'data-td-mo-step="-1" disabled' })}` +
      `${ui.button("More moments", { kind: "secondary", size: "s", icon: "chev-r", iconOnly: true, attrs: `data-td-mo-step="1"${MO.rows.length < 2 ? " disabled" : ""}` })}</span>`;
    return `<section class="td-sec td-mos" data-sec="moments" data-mo-sig="${esc(moSig(MO))}"><header class="td-sec-h"><h2 class="sg-sec" data-ui>${title}</h2>` +
      `<a class="td-mo-all" href="#/watch" data-ui>See all in Watch${ui.icon("chev-r")}</a>${arrows}</header>` +
      `<ol class="td-mo-row" aria-label="${esc(title)}">${MO.rows.map(moCard).join("")}</ol></section>`;
  };
  /* the arrows (desktop) step about a view of posters and grey out at either end */
  const moArrows = (sec) => {
    const row = sec && sec.querySelector(".td-mo-row");
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth - 2;
    sec.querySelectorAll("[data-td-mo-step]").forEach((b) => { b.disabled = +b.dataset.tdMoStep < 0 ? row.scrollLeft <= 2 : row.scrollLeft >= max; });
    /* every card in view: no arrows to press */
    const nav = sec.querySelector(".td-mo-nav");
    if (nav) nav.hidden = max <= 0;
  };

  const moRecord = (card) => {
    const W = SG.lane.watch, id = card.dataset.mo;
    return W.isPointer(id) ? W.pointer(id) : SG.db.moment(id);
  };
  const shareMoment = async (card, button) => {
    const m = moRecord(card);
    if (!m) return;
    const W = SG.lane.watch, room = W.room(m);
    const name = confirmed(m) && (m.speaker.display_name || m.speaker.name);
    const cite = [name, (m.bills || []).map(billNo).join(", "), room.short, SG.time.long(m.at), SG.say.text("moment-time", m, { short: true }) || SG.time.clock(m.at)].filter(Boolean).join(" · ");
    const base = /^https?:/i.test(location.protocol) ? `${location.origin}${location.pathname}` : `${String((window.SG_CONFIG && window.SG_CONFIG.appUrl) || "").replace(/\/+$/, "")}/`;
    const href = card.querySelector("[data-mo-watch]").getAttribute("href");
    const url = base && base !== "/" ? `${base}${href}` : href;
    const text = `“${moCut(m)}”\n${cite}`, payload = { title: "StateGov", text, url };
    try {
      if (SG.native?.available && (await SG.native.share(payload)) === "native") return;
      if (navigator.share) { await navigator.share(payload); return; }
    } catch (e) { if (e.name === "AbortError") return; }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      ui.toast("Quote and citation copied", { icon: "check", from: button, near: button });
    } catch (e) { ui.toast("Could not copy the quote", { icon: "share", from: button, near: button }); }
  };


  /* ---------- the feed, at one weight on every width: the guide, the Now item, then the story cards ---------- */
  const sec =(key, title, body, aside = "") => `<section class="td-sec" data-sec="${key}"><header class="td-sec-h">${title}${aside}</header>${body}</section>`;
  const sinceSec = (M, phone, open, compact) => {
    const S = seen();
    const groups = L.groups(M);
    /* "N new" counts the rows that carry the new mark, nothing else */
    const fresh = L.shown(M).filter((x) => !S.has(x.ref));
    const lbl = L.sinceLabel();
    /* B redesign: "What's new", with the since line at its end */
    const sinceH = `<h2 class="sg-sec" data-ui>What’s new</h2>`;
    const newN = lbl ? `<span class="td-sec-aside"${srcA(lastSrc())}>${esc(lbl)}</span>` : "";
    /* W106F: nothing new, no section: an empty slot holds the place, so a row that arrives later opens here (arrivals) */
    if (!groups.length) return `<section class="td-sec" data-sec="since" hidden></section>`;
    const body = `<div class="td-stories" role="feed" aria-label="${esc(lbl || "What’s new")}">${groups.map((g, i) => storyCard(M, g, S, phone, open && open.has(g.id), [i + 1, groups.length])).join("")}</div>`;
    return sec("since", sinceH, body, newN);
  };
  /* pre-filing: the next session's bills are filed before it convenes. Tal, Pixel 7 (Dec 1): the bills themselves, not a
     button to them. The latest filed lead (number, title, filed day and sponsor), with View all N to the full list; the
     count is the record's (session.next, scripts/build_present.py) */
  const PF_ROWS = { phone: 3, desk: 4 };
  const prefileSec = (phone) => {
    const nx = db(() => SG.db.session.next, null);
    const BC = SG.lane && SG.lane.bills;
    if (!nx || !nx.code || !BC) return "";
    const rows = (db(() => BC.all(), []) || []).filter((b) => b.session === nx.code);
    const n = Math.max(nx.bills_filed || 0, rows.length);
    if (!n || !rows.length) return "";
    const top = rows.slice().sort((a, z) => String(z.filed || "").localeCompare(String(a.filed || "")) || String(z.last_at || "").localeCompare(String(a.last_at || "")) || (z.number || 0) - (a.number || 0))
      .slice(0, phone ? PF_ROWS.phone : PF_ROWS.desk);
    const all = `#/bills?session=${encodeURIComponent(nx.code)}`;
    /* W106F: the same row and List button as #/bills (surfaces/bills.js ui.billsPageRow), in the Bills page's own scope */
    const draw = typeof ui.billsPageRow === "function" ? ui.billsPageRow : ui.billsRow;
    const rows2 = top.map((b) => db(() => draw(b, { filed: true, sec: "today" }), "")).join("");
    /* W106F: "Pre-filed", no sentence after it (the page's kicker names the session) */
    const head = `<h2 class="sg-sec" data-ui>Pre-filed</h2>`;
    const more = allow(all) ? `<a class="td-sec-aside td-sec-link" href="${esc(all)}"${srcA(nx.src)}>${esc(`View all ${n}`)}</a>` : "";
    return sec("prefile", head, `<div class="bl-b td-pf"><div class="bl-list sg-list td-pf-l" data-td-pf>${rows2}</div></div>`, more);
  };
  /* Tal, Pixel 7 (Dec 1): "I couldn't tell when the next meeting was". On a day with nothing on a floor the page leads with
     the next meeting on the calendar: its day and time large, the committee, the room, and it opens the meeting */
  const UP_DAYS = 21;
  L.nextMeeting = () => {
    const now = SG.clock.now();
    for (let i = 0; i < UP_DAYS; i++) {
      const hs = (db(() => SG.db.hearings({ date: SG.time.ymd(now + i * 864e5) }), []) || [])
        .filter((h) => h.status === "upcoming" && (!h.scheduled || !h.scheduled.at || SG.time.ms(h.scheduled.at) >= now))
        .sort((a, z) => (a.scheduled && a.scheduled.at ? SG.time.ms(a.scheduled.at) : Infinity) - (z.scheduled && z.scheduled.at ? SG.time.ms(z.scheduled.at) : Infinity));
      if (hs.length) return hs[0];
    }
    return null;
  };
  const dayWord = (ymd) => {
    const now = SG.clock.now();
    if (ymd === SG.time.ymd(now)) return { text: "Today", ui: true };
    if (ymd === SG.time.ymd(now + 864e5)) return { text: "Tomorrow", ui: true };
    return { text: SG.time.date(`${ymd}T12:00:00-05:00`) };
  };
  const upSec = (h) => {
    if (!h) return "";
    const at = h.scheduled && h.scheduled.at;
    const d = dayWord(h.date);
    const day = `<span class="td-up-d"${d.ui ? " data-ui" : srcA(h.src)}>${esc(d.text)}</span>`;
    const time = at ? `<span class="td-up-t"${srcA(h.scheduled.src, h.src)}>${esc(nb(SG.time.clock(at)))}</span>` : "";
    const room = h.location || db(() => SG.lane.hearing.place(h.location_record), "");
    const href = cmRoute(h);
    const body = `<span class="td-up-when">${day}${time}</span><span class="td-up-n"${srcA(h.src)}>${esc(h.short || h.title)}</span>` +
      (room ? `<span class="td-up-r"${srcA(h.location_src || h.src)}>${esc(room)}</span>` : "");
    return `<section class="td-up" data-sec="up" aria-labelledby="td-up-h"><h2 class="td-up-k" id="td-up-h" data-ui>Next meeting</h2>` +
      (href ? `<a class="td-up-i" href="${esc(href)}">${body}${ui.icon("chev-r", "td-up-c")}</a>` : `<div class="td-up-i">${body}</div>`) + `</section>`;
  };
  const threadsSec = (M) => {
    if (!M.threads.length) return "";
    const n = (db(() => SG.db.follows(), []) || []).length;
    return sec("threads", `<h2 class="sg-sec" data-ui>Following</h2>`, `<div class="td-threads">${M.threads.map((x) => threadRow(M, x.th, { paper: true })).join("")}</div>`,
      `<a class="td-sec-aside td-sec-link" href="#/following" data-ui>${esc(n ? `All ${n}` : "All")}</a>`);
  };
  /* the lead section (P0-1, W102A for every plan): what moved on your watch lists, as the Lists page draws each list (its
     bills, the amendments in 30 days, the stage bar, what changed since you looked); lists with changes first, then the
     most amendments in 30 days, then the latest moved. Solo and organization readers alike */
  /* W106J: one list on a desk takes half the row, never the whole width; the other half starts the next list */
  const newListTile = () => {
    const C = SG.lane && SG.lane.college;
    if (!C || typeof C.openNewList !== "function" || !can("watch_lists")) return "";
    return `<button type="button" class="td-wl-new" data-cd="new-list" aria-haspopup="dialog" data-ui>${ui.icon("plus", "td-wl-new-i")}<span>New watch list</span></button>`;
  };
  const listsSec = (phone) => {
    const C = SG.lane && SG.lane.college;
    if (!can("watch_lists") || !C || !C.ready || !C.ready() || typeof ui.collegeListCard !== "function") return "";
    const all = (db(() => C.sortedLists("moved"), []) || []).filter((l) => l && l.keys && l.keys.length);
    if (!all.length) return "";
    const ch = new Map(all.map((l) => [l.id, l.keys.filter((k) => db(() => C.changed(l.id, k), false)).length]));
    const am30 = (db(() => C.amendments(), []) || []).filter((a) => C.inRange(a.d, "30"));
    const amN = new Map(all.map((l) => [l.id, am30.filter((a) => l.keys.includes(a.key)).length]));
    const top = all.slice().sort((a, b) => (ch.get(b.id) > 0) - (ch.get(a.id) > 0) || amN.get(b.id) - amN.get(a.id)).slice(0, phone ? 2 : 4);
    const demo = top.some((l) => !l.mine) ? ui.flag("demo", { inline: true }) : "";
    const sig = top.map((l) => `${l.id}:${l.keys.length}:${ch.get(l.id)}`).join(" ");
    return `<section class="td-sec td-wl" data-sec="lists" data-wl-sig="${esc(sig)}" aria-labelledby="td-wl-h" data-mark-scope><header class="td-sec-h">` +
      `<h2 class="sg-sec" id="td-wl-h" data-ui>What moved on your lists</h2>${demo}` +
      `<a class="td-sec-aside td-sec-link" href="#/lists" data-ui>${esc(`All ${all.length}`)}</a></header>` +
      /* W106F: the grid takes as many columns as it has cards (two by two for four), so no card leaves a hole beside it */
      `<div class="td-wl-grid" data-n="${top.length}">${top.map((l) => ui.collegeListCard(l)).join("")}${top.length === 1 && !phone ? newListTile() : ""}</div></section>`;
  };
  /* ---------- B redesign: the head (date kicker, "Today", new count and Mark all seen), the Latest on video strip and
     the jump tabs (What's new, Coming up, Following, Team) ---------- */
  const headHtml = (M) => {
    const S = seen();
    const fresh = L.shown(M).filter((x) => !S.has(x.ref));
    const lbl = L.sinceLabel();
    const nx = db(() => SG.db.session.next, null);
    const kick = `<span class="pg-kick-n"${srcA(CLOCK)}>${esc(SG.time.date(SG.clock.now()))}</span>` +
      (nx && nx.name ? `<span class="pg-kick-i"${srcA(nx.src)}>${esc(nx.name)}</span>` : "");
    /* W106F: Mark all seen sits at the end of the alert summary line, beside what it clears */
    const seenAll = fresh.length || alertsNew() ? ui.button("Mark all seen", { kind: "quiet", size: "s", icon: "check", cls: "td-seen-all", attrs: "data-td-seen-all" }) : "";
    return { kick, kpis: kpiHtml(M, fresh, lbl, seenAll), seenAll };
  };
  /* Tal, Pixel 7 (Dec 1): no zero tiles over the fold. The head keeps one quiet line, and only what carries news: the rows
     new since the last visit and the room on air. A quiet day with nothing new says nothing here and the page starts with
     the next meeting */
  /* the account's alerts (surfaces/inbox.js): the same count and "Since <time>" (users.alerts_seen_at) as #/alerts */
  const IBX = () => (SG.inbox && SG.platform && db(() => SG.platform.signedIn(), false) && can("alerts") ? SG.inbox : null);
  /* W106J: a Mark all seen waiting out its Undo window holds the account's count at none */
  let pendingSeen = null;
  const flushSeen = () => { const p = pendingSeen; pendingSeen = null; if (p) { clearTimeout(p.timer); db(() => p.commit(), null); } };
  const alertsNew = () => { const I = IBX(); return I && !pendingSeen ? db(() => I.unread(), 0) : 0; };
  const alertsLine = () => {
    const I = IBX();
    if (!I) return "";
    const n = alertsNew(), since = db(() => I.sinceLabel(), null);
    if (!n && !since) return "";
    const words = `${n ? `${n} new ${n === 1 ? "alert" : "alerts"}` : "No new alerts"}${since ? ` ${since.replace(/^Since/, "since")}` : ""}`;
    return `<a class="td-meta-i td-meta-al" href="#/alerts" data-td-alerts${srcA([db(() => I.countSrc(), null), since ? db(() => I.seenSrc(), null) : null])}>` +
      `${n ? `<span class="td-newdot" aria-hidden="true"></span>` : ""}${esc(words)}</a>`;
  };
  const kpiHtml = (M, fresh, lbl, seenAll = "") => {
    const out = [];
    if (hasNow(M)) {
      const room = (M.live.hearing && M.live.hearing.short) || "";
      const text = M.bl && M.bl.bill ? `${room}, ${M.bl.bill}` : room;
      if (text) out.push(`<span class="td-meta-i td-meta-live"><span class="td-kpi-dot" aria-hidden="true"></span><span class="td-meta-k" data-ui>Live</span><span${srcA(M.bl && M.bl.bill ? ui.ids(M.live.src, M.bl.src) : M.live.src)}>${esc(text)}</span></span>`);
    }
    if (fresh.length) {
      out.push(`<span class="td-meta-i"${srcA([...fresh.map((x) => x.src), lastSrc()])}><span class="td-newdot" aria-hidden="true"></span>${esc(`${fresh.length} new${lbl ? ` ${lbl.replace(/^Since/, "since")}` : ""}`)}</span>`);
    }
    const al = alertsLine();
    if (al) out.push(al);
    return `<p class="td-kpis td-meta"${out.length ? "" : " hidden"}>${out.join("")}${out.length ? seenAll : ""}</p>`;
  };
  /* Latest on video. W106F: only a hearing on air now wears the live look (teal dot and fill) and opens its live page; a
     finished one is a plain strip whose Watch opens #/watch */
  const stripSec = (h) => {
    if (!h || !can("watch")) return "";
    const onAir = h.status === "live";
    const href = (onAir || h.on_air) && h.route && allow(h.route) ? h.route : "#/watch";
    if (!allow(href)) return "";
    const met = onAir ? "" : db(() => SG.say("met", h.hearing_id || h.id, { short: true }), "") || "";
    return `<section class="td-strip${onAir ? " td-strip--live" : ""}" data-sec="last" data-td-strip="${onAir ? "live" : "done"}" aria-label="Latest on video"><span class="td-strip-k" data-ui>${ui.icon("record")}Latest on video</span>` +
      `<span class="td-strip-t"><b${srcA(h.src)}>${esc(h.short || h.title)}</b><span><span${srcA(h.src)}>${esc(SG.time.date(h.started_at))}</span>${met ? ` · ${met}` : ""}</span></span>` +
      (onAir ? ui.button("Watch", { kind: "live", live: true, href }) : ui.button("Watch", { kind: "secondary", icon: "play", href, attrs: "data-td-strip-watch" })) + `</section>`;
  };

  /* Tal, Pixel 7 (Dec 1): the tabs stay on the page. Each one scrolls Today to its section (Team is in the main nav, so
     it is not a tab here); the first is current until the reader scrolls (render: spy) */
  const jumpHtml = (M, hasNext) => {
    const S = seen();
    const n = L.shown(M).filter((x) => !S.has(x.ref)).length;
    const j = (k, label, c, on) => `<button class="td-jump-i" type="button" data-td-jump="${k}"${on ? ' aria-current="true"' : ""} data-ui>${esc(label)}${c ? `<span class="td-jump-n">${c}</span>` : ""}</button>`;
    /* W106F: What's new is a tab only when it has rows; the first tab shown is current */
    const tabs = [L.groups(M).length ? ["since", "What’s new", n] : null, hasNext ? ["next", "Coming up"] : null, M.threads.length ? ["threads", "Following", M.followCount] : null].filter(Boolean);
    // A reader who picked only people or committees has no bill thread to jump to.
    const link = M.followCount && !M.threads.length
      ? `<a class="td-jump-i" href="#/following" data-ui>Following <span class="td-jump-n">${M.followCount}</span></a>` : "";
    if (tabs.length < 2 && !link) return "";
    return `<nav class="td-jump" aria-label="On this page">${tabs.map((t, i) => j(t[0], t[1], t[2], i === 0)).join("")}${link}</nav>`;
  };
  /* the phone: one scrolling page (no deck), the Now card at the top, rows under it; Coming up and Local follow the bills */
  /* the college desk's Amendments card sits under Coming up (components/college.js) */
  /* the floor calendars card (components/floor.js): one line a calendar, only on a day a floor calendar lists a bill you
     track. The desk rail puts it first, above Amendments; the phone puts it under the Now card */
  const floorCard = () => (typeof ui.floorTodayCard === "function" ? ui.floorTodayCard() : "");
  /* W109-C: quiet always-visible "On the floor & in committee" docket strip on #/today so floor calendars and committee
     agendas never vanish silently during interim, pre-session, or empty workspaces */
  const safeSrc = (...xs) => {
    const P = SG.prov || window.__PROV__ || {};
    const a = ui.ids(...xs).filter((i) => P[i]);
    return a.length ? ` data-src="${esc(a.join(" "))}"` : " data-ui";
  };
  const nextSessionStart = () => {
    const nx = db(() => SG.db.session && SG.db.session.next, null);
    const list = (window.__SESSIONS__ && Array.isArray(window.__SESSIONS__.sessions) ? window.__SESSIONS__.sessions : []);
    const rec = (nx && nx.code ? list.find((s) => s && s.code === nx.code) : null)
      || list.find((s) => s && s.status === "upcoming" && s.convened);
    if (!rec || !rec.convened || !/^\d{4}-\d{2}-\d{2}$/.test(rec.convened)) return null;
    const todayYmd = SG.time.ymd(SG.clock.now());
    if (rec.convened <= todayYmd) return null;
    const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${rec.convened}T12:00:00Z`));
    return { date: label, ymd: rec.convened, name: rec.name || (nx && nx.name) || "", src: (nx && nx.src) || (SG.db.session && SG.db.session.src) || [CLOCK] };
  };
  const docketModel = () => {
    const d = SG.time.ymd(SG.clock.now());
    const F = SG.lane && SG.lane.floor && SG.lane.floor.ready && SG.lane.floor.ready() ? SG.lane.floor : null;
    const types = F ? db(() => F.types(d), []) || [] : [];
    const tallyChamber = (want) => {
      const matched = types.filter((x) => want.includes(x.t));
      const postedKeys = new Set();
      const trackedKeys = new Set();
      const src = [];
      let demo = false;
      const hits = [];
      for (const x of matched) {
        const ref = F.src(d, x.t);
        const ks = db(() => F.keys(d, x.t), []) || [];
        ks.forEach((k) => postedKeys.add(k));
        const c = db(() => F.count(ref), null);
        if (c) {
          (c.keys || []).forEach((k) => trackedKeys.add(k));
          if (c.demo) demo = true;
          if (c.src) src.push(...c.src);
          if (c.n > 0) hits.push({ ref, title: F.TITLE[x.t] || x.name, n: c.n, src: c.src, demo: c.demo });
        }
        src.push(ref);
      }
      const primary = matched.find((x) => x.t.length === 1) || matched[0] || null;
      return {
        posted: postedKeys.size || matched.reduce((t, x) => t + (x.n || 0), 0),
        tracked: trackedKeys.size,
        ref: primary ? F.src(d, primary.t) : null,
        src,
        demo,
        hits,
      };
    };
    const house = tallyChamber(["H", "HB"]);
    const senate = tallyChamber(["S", "SB"]);
    const week = db(() => L.week(), []) || [];
    const cmteKeys = new Set();
    const cmteHits = [];
    const cmteSrc = [];
    let cmteDemo = false;
    for (const h of week) {
      if (h.src) cmteSrc.push(h.src);
      if (!F || !h.hearing_id) continue;
      const ref = `agenda:${h.hearing_id}`;
      const c = db(() => F.count(ref), null);
      if (c && c.n > 0) {
        (c.keys || []).forEach((k) => cmteKeys.add(k));
        if (c.demo) cmteDemo = true;
        if (c.src) cmteSrc.push(...c.src);
        cmteHits.push({ ref, title: h.short || h.title || "Committee meeting", n: c.n, src: c.src, demo: c.demo });
      }
    }
    return {
      house,
      senate,
      cmte: { meetings: week.length, tracked: cmteKeys.size, src: cmteSrc, demo: cmteDemo, hits: cmteHits.slice(0, 3) },
      start: nextSessionStart(),
      demo: house.demo || senate.demo || cmteDemo,
    };
  };
  const docketSec = () => {
    const dm = docketModel();
    const calOk = can("calendar") && allow("#/calendar");
    const billsOk = allow("#/bills");
    const amendOk = can("amendments") && allow("#/amendments");
    const bucket = ({ label, count, sub, href, active, src }) => {
      const inner = `<span class="td-docket-lbl" data-ui>${esc(label)}</span>` +
        `<span class="td-docket-val${active ? " is-active" : ""}"${safeSrc(src)}>${esc(String(count))}</span>` +
        `<span class="td-docket-sub"${safeSrc(src)}>${esc(sub)}</span>`;
      return href && allow(href)
        ? `<a class="td-docket-cell" href="${esc(href)}">${inner}</a>`
        : `<div class="td-docket-cell">${inner}</div>`;
    };
    const floorSub = (ch) => (ch.tracked > 0
      ? `${ch.tracked === 1 ? "Tracked bill" : "Tracked bills"} · ${ch.posted} posted`
      : ch.posted > 0 ? `${ch.posted} posted` : "No floor calendar");
    const cmteSub = dm.cmte.tracked > 0
      ? `${dm.cmte.tracked === 1 ? "Tracked bill" : "Tracked bills"} · ${dm.cmte.meetings} ${dm.cmte.meetings === 1 ? "meeting" : "meetings"}`
      : dm.cmte.meetings > 0 ? `${dm.cmte.meetings === 1 ? "Upcoming meeting" : "Upcoming meetings"}` : "No meetings ahead";
    const hHref = dm.house.ref && calOk ? `#/calendar?bills=${encodeURIComponent(dm.house.ref)}` : calOk ? "#/calendar" : billsOk ? "#/bills" : null;
    const sHref = dm.senate.ref && calOk ? `#/calendar?bills=${encodeURIComponent(dm.senate.ref)}` : calOk ? "#/calendar" : billsOk ? "#/bills" : null;
    const cHref = dm.cmte.tracked > 0 && calOk ? "#/calendar?tracked=1" : calOk ? "#/calendar" : billsOk ? "#/bills" : null;
    const grid = `<div class="td-docket-grid">` +
      bucket({ label: "House Floor", count: dm.house.tracked, sub: floorSub(dm.house), href: hHref, active: dm.house.tracked > 0, src: dm.house.src.length ? dm.house.src : [CLOCK] }) +
      bucket({ label: "Senate Floor", count: dm.senate.tracked, sub: floorSub(dm.senate), href: sHref, active: dm.senate.tracked > 0, src: dm.senate.src.length ? dm.senate.src : [CLOCK] }) +
      bucket({ label: "Committees", count: dm.cmte.tracked > 0 ? dm.cmte.tracked : dm.cmte.meetings, sub: cmteSub, href: cHref, active: dm.cmte.tracked > 0, src: dm.cmte.src.length ? dm.cmte.src : [CLOCK] }) +
      `</div>`;
    const activeHits = [...dm.house.hits, ...dm.senate.hits, ...dm.cmte.hits];
    const hitsHtml = activeHits.length && calOk
      ? `<ul class="td-docket-hits">${activeHits.map((x) => `<li><a class="td-docket-hit" href="${esc(`#/calendar?bills=${encodeURIComponent(x.ref)}`)}"${safeSrc(x.src)}>` +
          `<span class="td-docket-hit-n">${esc(x.title)}</span><span class="td-docket-hit-c">${esc(`${x.n} ${x.n === 1 ? "tracked bill" : "tracked bills"}`)}</span></a></li>`).join("")}</ul>`
      : "";
    const totalFloorPosted = dm.house.posted + dm.senate.posted;
    const totalFloorTracked = dm.house.tracked + dm.senate.tracked;
    let statusText = "None posted for your watch lists yet.";
    let statusSrc = [CLOCK];
    if (totalFloorPosted === 0) {
      if (dm.start) {
        statusText = `No tracked bills on House or Senate floor calendars yet. Session opens ${dm.start.date}.`;
        statusSrc = dm.start.src;
      } else {
        statusText = "No tracked bills on House or Senate floor calendars yet.";
      }
    } else if (totalFloorTracked === 0) {
      statusText = "Floor calendars posted today. None match your watch lists yet.";
      statusSrc = [...dm.house.src, ...dm.senate.src];
    } else {
      statusText = `${totalFloorTracked} tracked ${totalFloorTracked === 1 ? "bill" : "bills"} on today's floor calendars.`;
      statusSrc = [...dm.house.src, ...dm.senate.src];
    }
    const links = [
      calOk ? `<a class="td-docket-link" href="#/calendar" data-ui>Calendar</a>` : "",
      billsOk ? `<a class="td-docket-link" href="#/bills" data-ui>Bills</a>` : "",
      amendOk ? `<a class="td-docket-link" href="#/amendments" data-ui>Amendments</a>` : "",
    ].filter(Boolean).join("");
    const sig = `${dm.house.tracked}:${dm.house.posted}:${dm.senate.tracked}:${dm.senate.posted}:${dm.cmte.tracked}:${dm.cmte.meetings}`;
    return `<section class="td-sec td-docket" data-sec="docket" data-docket-sig="${esc(sig)}" aria-labelledby="td-docket-h">` +
      `<header class="td-sec-h"><h2 class="sg-sec" id="td-docket-h" data-ui>On the floor &amp; in committee</h2>${dm.demo ? ui.flag("demo", { inline: true }) : ""}</header>` +
      `<div class="td-docket-box">${grid}${hitsHtml}<div class="td-docket-foot"><p class="td-docket-note"${safeSrc(statusSrc)}>${esc(statusText)}</p>` +
      (links ? `<nav class="td-docket-links" aria-label="Daily docket links">${links}</nav>` : "") +
      `</div></div></section>`;
  };
  /* Tal, Pixel 7 (Dec 1): an empty bucket is not drawn. The Amendments card only when a tracked bill had one in 30 days */
  const amendN = () => {
    const C = SG.lane && SG.lane.college;
    if (!C || !C.ready || !C.ready() || !C.amendments) return 0;
    return (db(() => C.amendments(), []) || []).filter((a) => db(() => C.inRange(a.d, "30") && C.tracked(a.key), false)).length;
  };
  const collegeCard = () => (can("amendments") && typeof ui.collegeTodayCard === "function" && amendN() > 0 ? ui.collegeTodayCard() : "");
  /* reviewers' answers waiting (an organization's review replies not yet seen, surfaces/inbox.js): up to three, newest
     first, each with who answered and on which bill; the card goes when they are seen */
  const RV_ROWS = 3;
  const repliesSig = (xs) => xs.map((a) => a.id).join(" ");
  const repliesCard = () => {
    const I = IBX();
    const xs = I && typeof I.replies === "function" ? db(() => I.replies(), []) || [] : [];
    if (!xs.length) return "";
    const href = can("feedback") && allow("#/feedback") ? "#/feedback" : "#/alerts";
    const rows = xs.slice(0, RV_ROWS).map((a) => {
      const r = I.replyLine(a);
      return `<li><a class="td-rv-i" href="${esc(href)}"${srcA(r.src)}><span class="td-rv-t">${r.bill ? `<b class="td-rv-b">${esc(r.bill)}</b>` : ""}<span class="td-rv-w">${esc(r.who)}</span></span>` +
        (r.snippet ? `<span class="td-rv-s">${esc(r.snippet)}</span>` : "") + `</a></li>`;
    }).join("");
    const more = xs.length > RV_ROWS ? `<a class="td-rv-more" href="#/alerts"${srcA(xs.slice(RV_ROWS).map((a) => `platform:alert:${a.id}`))}>${esc(`${xs.length - RV_ROWS} more`)}</a>` : "";
    return ui.panel({ title: xs.length === 1 ? "1 reviewer reply" : `${xs.length} reviewer replies`, titleSrc: xs.map((a) => `platform:alert:${a.id}`), cls: "td-rv", link: { label: "Open", href },
      body: `<ul class="td-rv-l">${rows}</ul>${more}` }).replace(/^\s*<([a-z][a-z0-9]*)/i, `<$1 data-td-replies="${esc(repliesSig(xs))}"`);
  };
  const amendCard = () => repliesCard() + floorCard() + collegeCard();
  const phoneMore = (M) => nextRail(M) + repliesCard() + collegeCard();
  /* ---------- a quiet day on the phone (Tal, Nov 16: "there's nothing here") ----------
     With nothing in session the page still has somewhere to send you: the rest of the week's meetings (each opens its
     committee), the latest meeting on video (Watch), and a way into search. */
  const WEEK_ROWS = 4;
  const cmRoute = (h) => { const c = (h.committees || [])[0]; return [c && c.route, h.route].find((x) => x && allow(x)) || null; };
  L.week = () => {
    const now = SG.clock.now(), out = [];
    for (let i = 0; i < 7; i++) {
      const hs = db(() => SG.db.hearings({ date: SG.time.ymd(now + i * 864e5) }), []) || [];
      for (const h of hs) {
        const at = h.scheduled && h.scheduled.at ? SG.time.ms(h.scheduled.at) : null;
        if (h.status === "upcoming" && (at == null || at >= now)) out.push(h);
      }
    }
    return out;
  };
  L.lastMet = () => {
    const now = SG.clock.now();
    for (let i = 0; i < 21; i++) {
      const hs = (db(() => SG.db.hearings({ date: SG.time.ymd(now - i * 864e5) }), []) || []).filter((h) => h.status === "done" && h.started_at);
      if (hs.length) return hs.sort((a, b) => SG.time.ms(b.started_at) - SG.time.ms(a.started_at))[0];
    }
    return null;
  };
  /* the week's meetings less the one the Next meeting banner already shows */
  const upcoming = () => { const up = db(() => L.nextMeeting(), null); return L.week().filter((h) => !up || h !== up && (h.hearing_id || h.id) !== (up.hearing_id || up.id)); };
  const weekSec = (hs) => {
    if (!hs.length) return "";
    const days = [];
    hs.slice(0, WEEK_ROWS).forEach((h) => { const d = days[days.length - 1]; if (d && d.ymd === h.date) d.hs.push(h); else days.push({ ymd: h.date, hs: [h] }); });
    const today = SG.time.ymd(SG.clock.now());
    const row = (h) => {
      const at = h.scheduled && h.scheduled.at;
      const when = at ? `<span class="td-wk-t"${srcA(h.scheduled.src, h.src)}>${esc(nb(SG.time.clock(at)))}</span>` : `<span class="td-wk-t" aria-hidden="true"></span>`;
      const href = cmRoute(h);
      return href ? `<li><a class="td-wk-i" href="${esc(href)}">${when}<span class="td-wk-n"${srcA(h.src)}>${esc(h.short || h.title)}</span>${ui.icon("chev-r", "td-wk-c")}</a></li>`
        : `<li><div class="td-wk-i">${when}<span class="td-wk-n"${srcA(h.src)}>${esc(h.short || h.title)}</span></div></li>`;
    };
    const body = days.map((d) => `<li class="td-wk-d"><h3 class="td-wk-day"${d.ymd === today ? " data-ui" : srcA(d.hs[0].src)}>${esc(d.ymd === today ? "Today" : SG.time.date(`${d.ymd}T12:00:00-05:00`))}</h3><ul class="td-wk-l">${d.hs.map(row).join("")}</ul></li>`).join("");
    /* W106F: one compact upcoming block, Coming up, with the Calendar a click away (the calendar is not drawn twice) */
    return sec("week", `<h2 class="sg-sec" data-ui>Coming up</h2>`, `<ol class="td-wk">${body}</ol>`, can("calendar") ? `<a class="td-sec-aside td-sec-link" href="#/calendar" data-td-cal${srcA(hs.map((h) => h.src))}>${esc(hs.length > WEEK_ROWS ? `Calendar, ${hs.length - WEEK_ROWS} more` : "Calendar")}</a>` : "");
  };
  const quiet = (M) => !hasNow(M);
  /* the moments row draws into its own slot in the paint, so it is on the page from the first frame and a return from
     Watch or a meeting finds it where it was (render: patchMoments) */
  const moSlot = (M, desk) => `<div class="td-mo-slot" data-td-mo-slot>${db(() => momentsSec(L.moments(M), desk), "") || ""}</div>`;
  /* the day line on the phone: only on a day with a room on, under its own head, so it never stands alone at the foot */
  const dayLine = (phone, on) => (phone && !on ? "" : `<section class="td-sec td-dl" data-sec="day" aria-labelledby="td-dl-h"><header class="td-sec-h"><h2 class="sg-sec" id="td-dl-h" data-ui>The day by the clock</h2></header><div data-dl-slot hidden></div></section>`);
  /* Tal, Pixel 7 (Dec 1): the page leads with what is worth a look. A quiet day: the next meeting, the bills pre-filed,
     the latest meeting on video and its moments, then what is new, the week and what you follow. A day with a room on:
     the Now card first */
  const phone = (M, open) => {
    if (!quiet(M)) {
      const more = phoneMore(M);
      return `<div class="td td--phone" data-mark-scope>${listsSec(true)}${liveCard(M)}${jumpHtml(M, !!more)}${docketSec()}${floorCard()}` +
        moSlot(M, false) + sinceSec(M, true, open) + prefileSec(true) + guideHtml(M, true) + (more ? `<div class="td-more" data-td-next>${more}</div>` : "") + threadsSec(M) + dayLine(true, true) + endOf(M, true, { upShown: !!nextRail(M) }) + `</div>`;
    }
    const week = upcoming(), wk = weekSec(week);
    return `<div class="td td--phone td--quiet" data-mark-scope>${listsSec(true)}${upSec(L.nextMeeting())}${docketSec()}${stripSec(M.live.pending?.[0] || L.lastMet())}${jumpHtml(M, !!wk)}${floorCard()}` +
      prefileSec(true) + moSlot(M, false) + sinceSec(M, true, open, true) + guideHtml(M, true) +
      repliesCard() + (wk ? `<div data-td-next>${wk}</div>` : "") + threadsSec(M) + collegeCard() + endOf(M, true, { upShown: !!wk }) + `</div>`;
  };
  const desk = (M, open) => {
    if (quiet(M)) {
      /* W106J: a quiet day on a desk reads as two columns: the feed (lists, video, pre-filed, moments, what you follow)
         and the rail beside it (the next meeting and the week's meetings, quietRail), so nothing stretches across the page.
         The day by the clock waits for a day with a room on, as it does on the phone (no lone untimed row) */
      const wk = weekSec(upcoming());
      return `<div class="td td--desk td--quiet" data-mark-scope>${listsSec(false)}${docketSec()}${stripSec(M.live.pending?.[0] || L.lastMet())}${jumpHtml(M, false)}` +
        prefileSec(false) + moSlot(M, true) + sinceSec(M, false, open, true) + guideHtml(M, false) +
        `<div data-rail-fold></div>` + threadsSec(M) + endOf(M, true, { upShown: !!wk }) + `</div>`;
    }
    const heroHtml = liveHero(M).replace('<div class="sg-hero-foot"><span></span>', `<div class="sg-hero-foot"><div class="td-voice-slot">${showQuote(M) ? voice(M, "s") : ""}</div>`);
    /* the rail folds under the feed from 1024 to 1279, so the rows start on the first screen there too; "Coming up" is the rail's */
    return `<div class="td td--desk" data-mark-scope>${listsSec(false)}${heroHtml}${jumpHtml(M, true)}${docketSec()}` + moSlot(M, true) + sinceSec(M, false, open) + prefileSec(false) +
      guideHtml(M, false) + `<div data-rail-fold></div>` + threadsSec(M) + dayLine(false) + endOf(M, true, { upShown: !!nextRail(M) }) + `</div>`;
  };

  /* ---------- the rail (desktop): count and the next two hours ---------- */
  /* Tal, Nov 5 (r2): while the Now strip shows, it already carries the count's line and View count, so the rail leaves the
     count out (an arc with no line read as "a random HB1001 count"). With no strip the count stays, and its panel keeps
     its own Expected line (the roll call's line or the expected tallies, each with its source), never a bare arc. The panel
     carries data-td-rail-count so the folded rail (1024 to 1279) can step it aside. Paint redraws the rail when the strip
     comes or goes (update: hasNow changed). */
  const stripCount = (M) => hasNow(M) && !!(M.vote || M.count);
  /* W106J: the quiet desk's rail: the next meeting, then Coming up (the Coming up tab lands here), then the cards */
  const quietRail = () => {
    const wk = weekSec(upcoming());
    return `<div class="td td-qrail" data-mark-scope>${upSec(L.nextMeeting())}${wk ? `<div data-td-next>${wk}</div>` : ""}</div>` + amendCard();
  };
  const railHtml = (M) => (M.count && can("whip") && !stripCount(M) ? ui.railCount(M.count, M.vote ? { vote: M.vote } : {}).replace(/^\s*<([a-z][a-z0-9]*)/i, "<$1 data-td-rail-count") : "") + nextRail(M) + amendCard();


  /* ---------- the surface ---------- */
  SG.surface("today", {
    routes: ["/today"],
    render(route, root) {
      let M = L.model();
      let isDesk = SG.shell.isDesk(root);
      let landed = !!M.res;
      let vkey = voiceKey(M);
      let lastNow = M.now;
      let railEl = null;
      /* B redesign: on a wide desk the head, guide, video strip and tabs run full width and the rail starts beside
         What's new. The rail's offset is the tabs' bottom within the frame, kept current as the top changes height */
      const placeRail = () => {
        const fr = root.closest(".sg-frame");
        if (!fr) return;
        /* W106J: a quiet desk's rail starts beside the feed's first section, under the page head */
        const qd = root.querySelector(".td--desk.td--quiet");
        const j = qd ? null : root.querySelector(".td-jump");
        if (qd) {
          const top = qd.getBoundingClientRect().top - fr.getBoundingClientRect().top - (parseFloat(getComputedStyle(fr).paddingTop) || 0);
          fr.style.setProperty("--td-rail-top", Math.max(0, Math.round(top)) + "px");
          return;
        }
        if (!j) { fr.style.removeProperty("--td-rail-top"); return; }
        /* the tabs stick while the page scrolls, so the rail lines up with where the tabs end in the flow: the top of the
           section after them, less the row gap */
        const nx = j.nextElementSibling;
        const gap = nx ? parseFloat(getComputedStyle(j.parentElement).rowGap) || 0 : 0;
        const at = nx ? nx.getBoundingClientRect().top - gap : j.getBoundingClientRect().bottom;
        const top = at - fr.getBoundingClientRect().top - (parseFloat(getComputedStyle(fr).paddingTop) || 0);
        fr.style.setProperty("--td-rail-top", Math.max(0, Math.round(top)) + "px");
      };
      const topRo = window.ResizeObserver ? new ResizeObserver(() => placeRail()) : null;
      if (topRo) topRo.observe(root);
      const timers = new Set();
      const later = (fn, t) => { const id = setTimeout(() => { timers.delete(id); fn(); }, t); timers.add(id); return id; };
      let io = null;
      /* the phone's story cards opened past their first three rows stay open through a redraw */
      const openStories = new Set();
      /* rule 53 (phone): the quote's cell keeps the height it first had, so the card holds its size when the quote leaves */
      const holdSwap = () => {
        if (isDesk || !root.isConnected) return;
        root.querySelectorAll(".td-swap").forEach((cell) => {
          if (!cell.getBoundingClientRect().width) return;
          let need = 0;
          [...cell.children].forEach((c) => { need = Math.max(need, c.getBoundingClientRect().height); });
          if (need > (parseFloat(cell.style.minHeight) || 0) + 0.5) cell.style.minHeight = `${Math.ceil(need)}px`;
        });
      };

      const paint = () => {
        holdThreads = false;
        M = L.model();
        isDesk = SG.shell.isDesk(root);
        landed = !!M.res;
        turnDone = headDone = dayDone = landed;
        vkey = voiceKey(M);
        pkey = photoKey(M);
        lastNow = M.now;
        /* the page frame (ui.page): the column beside the rail; the day line is the page's header, so the title is for screen readers */
        const hd = headHtml(M);
        root.innerHTML = ui.page({ title: "Today", kicker: hd.kick, lead: hd.kpis, cls: "td-pg", body: isDesk ? desk(M, openStories) : phone(M, openStories) });
        /* the day line (components/dayline.js) keeps one element and moves it into each new paint */
        if (SG.lane.dayline) SG.lane.dayline.mount(root.querySelector("[data-dl-slot]"));
        railEl = isDesk ? SG.shell.rail(quiet(M) ? quietRail() : railHtml(M)) : (SG.shell.rail(null), null);
        placeRail();
        ui.wire(root);
        root.querySelectorAll(".td-live .sg-card-top, .sg-hero .sg-hero-kind").forEach((top) => statusOf(top));
        root.querySelectorAll(".td-th[data-ref]").forEach((el) => { const th = db(() => SG.db.thread(el.dataset.ref), null); if (th) el.dataset.sig = thSig(th); });
        watchSeen();
        patchMoments();
        holdSwap();
        if (window.requestAnimationFrame) requestAnimationFrame(holdSwap);
      };

      /* moments: the row redraws in place when the clock (or a follow) changes which posters it holds; the scroll
         position is kept, and the arrows follow the row */
      const wireMoments = () => {
        const sec = root.querySelector('[data-sec="moments"]');
        const row = sec && sec.querySelector(".td-mo-row");
        if (!row || row.hasAttribute("data-wired")) return;
        row.setAttribute("data-wired", "");
        row.addEventListener("scroll", () => moArrows(sec), { passive: true });
        /* W106F: a poster that does not load leaves the card's plain frame, never a broken image */
        row.addEventListener("error", (e) => {
          const img = e.target;
          if (!img || img.tagName !== "IMG" || !img.closest(".td-mo-ph")) return;
          img.hidden = true;
          img.closest(".td-mo-ph").classList.add("is-nopic");
        }, true);
        row.querySelectorAll(".td-mo-ph > img").forEach((img) => { if (img.complete && !img.naturalWidth && img.currentSrc) { img.hidden = true; img.closest(".td-mo-ph").classList.add("is-nopic"); } });
        moArrows(sec);
      };
      /* Tal, Pixel 7 (Dec 1): the moments and the latest meeting went missing on a return from a meeting or Watch. The row
         now draws in its own slot in the paint; this keeps it current. A read that fails (the watch lane not ready yet)
         keeps what is shown and tries again, never clears the row */
      let moTry = 0;
      const patchMoments = () => {
        let MO;
        try { MO = L.moments(M); } catch (e) { MO = null; }
        if (!MO) { if (moTry++ < 5) later(patchMoments, 400); return; }
        moTry = 0;
        const slot = root.querySelector("[data-td-mo-slot]");
        const sec = root.querySelector('[data-sec="moments"]');
        const sig = moSig(MO);
        if (sec && sec.getAttribute("data-mo-sig") === sig) { wireMoments(); return; }
        const html = momentsSec(MO, isDesk);
        if (!sec) {
          if (!html || !slot) return;
          const n = SG.h(html);
          slot.appendChild(n);
          ui.wire(n);
        } else if (!html) { sec.remove(); return; }
        else {
          const old = sec.querySelector(".td-mo-row");
          const left = old ? old.scrollLeft : 0;
          const n = SG.h(html);
          sec.replaceWith(n);
          ui.wire(n);
          const row = n.querySelector(".td-mo-row");
          if (row) row.scrollLeft = left;
        }
        wireMoments();
      };

      /* unread settles once an item has been on screen for a moment */
      const watchSeen = () => {
        if (io) io.disconnect();
        io = null;
        if (!window.IntersectionObserver) return;
        const dwell = new Map();
        io = new IntersectionObserver((list) => list.forEach((en) => {
          const el = en.target, ref = el.dataset.newRef || el.dataset.ref;
          if (en.isIntersecting && en.intersectionRatio >= 0.6) {
            if (!dwell.has(el)) dwell.set(el, later(() => { markSeen(ref); io && io.unobserve(el); }, 1500));
          } else if (dwell.has(el)) { clearTimeout(dwell.get(el)); timers.delete(dwell.get(el)); dwell.delete(el); }
        }), { threshold: [0, 0.6] });
        root.querySelectorAll(".td-ev.td-ev--new[data-ref]").forEach((el) => io.observe(el));
      };

      /* the vote lands. A drawn roll call lands by itself as the clock crosses vote.at (lamps in the clerk's call order,
         the tallies, the moved seats in brass) and says when on Web Animations: "head" at 900 ms, "day" at 1100 ms. The phone
         card that held the quote puts the roll call back in its place and plays it here. */
      let turnDone = landed, headDone = landed, dayDone = landed, holdThreads = false;
      /* "turn" (740 ms): the kicker and the head roll to the result (the old words leave up, the new come up over --dur-1),
         so the head reads "Passed Senate 27-6" at "head" (900 ms) and is the first thing on the page to say it */
      /* the status's own words (the kind and its time) in one span, so a swap moves them alone (rule 64) */
      const statusOf = (top) => {
        if (!top) return null;
        const have = top.querySelector(":scope > .td-st");
        if (have) return have;
        const kind = top.querySelector(":scope > .sg-kind");
        if (!kind) return null;
        const st = document.createElement("span");
        st.className = "td-st";
        kind.before(st);
        st.appendChild(kind);
        const t0 = top.querySelector(":scope > .sg-time");
        if (t0) st.appendChild(t0);
        return st;
      };
      const turnHead = () => {
        if (turnDone) return;
        turnDone = true;
        const k = liveKicker(M, isDesk), t = liveTitle(M);
        const host = root.querySelector(".td-live, .sg-hero");
        if (!host) return;
        const top = host.querySelector(".sg-card-top, .sg-hero-kind");
        const h0 = host.querySelector(".sg-card-h, .sg-hero-h");
        /* the head's bill link stays: the new words land inside it */
        const h = (h0 && h0.querySelector(".td-now-link")) || h0;
        /* rule 53: the status and the head roll in place inside the boxes they stand in. The status may need one line where it
           had two ("Senate vote 9:17 AM | You follow HB1001"); its box keeps its height, so the head, the lamps and Watch never
           move after the head reads (the r5 phone nudged 9 to 11 px at 932 to 965 ms) */
        /* the exact height (no rounding up), so the lock itself never grows a box by a fraction of a pixel */
        [top, h].forEach((el) => { if (el) { const hh = el.getBoundingClientRect().height; if (hh) el.style.minHeight = `${hh}px`; } });
        /* rule 64: only the changed words move. The status ("On the Senate floor since 9:11 AM" to "Senate vote 9:17 AM")
           swaps in its own span, the old words leaving while the new rise in the same place (no blank frame); "You follow
           HB1001" beside it does not change, so it stays still */
        const st = statusOf(top);
        if (st) {
          const html = ui.kind(k.text, { tick: "slate", src: k.src }) + ui.time(k.at, { src: k.atSrc });
          const swap = typeof ui.swapLine === "function" ? ui.swapLine : ui.swapText;
          if (typeof swap === "function") db(() => swap(st, html), null);
          else st.innerHTML = html;
        }
        if (h) {
          if (typeof ui.rollCallHead === "function") db(() => ui.rollCallHead(h, t.text, { src: t.src }), null);
          else { h.textContent = t.text; h.setAttribute("data-src", ui.ids(t.src).join(" ")); }
        }
      };
      /* "head" (900 ms): everything else that says the result follows the head, each by motion */
      const flipHead = () => {
        turnHead();
        if (headDone) return;
        headDone = true;
        patchPhoto(true);
        arrivals();
      };
      const dayBars = () => {
        if (dayDone) return;
        dayDone = true;
        holdThreads = false;
        patchThreads(true);
      };
      const rcOf = (el) => String((el && el.getAttribute && el.getAttribute("data-rc")) || "").split("|")[0];
      const onRoll = (e) => {
        const d = e.detail || {};
        if (!M.vote || String(d.rc || "").split("|")[0] !== M.vote.id) return;
        if (d.phase === "turn") turnHead();
        else if (d.phase === "head") flipHead();
        else if (d.phase === "day" || d.phase === "done") { flipHead(); dayBars(); }
      };
      document.addEventListener("sg:rollcall", onRoll);
      /* rule 64, desktop: the quote and its speaker row leave in place on LEAVE (ui.collapse leave: at least 200 ms, held
         then gone), and the slot closes from 170 ms, when the words are at about 0.2, its soft bottom edge rising through
         them, so the hero rests at its reload height by 300 ms (no empty band between the head and Watch) */
      const closeOut = (slot) => {
        if (!slot || !slot.firstElementChild) return;
        if (reduced() || typeof ui.collapse !== "function") { slot.innerHTML = ""; return; }
        const c = ui.collapse(slot, { fade: "dur-tick", leave: true, at: 170, close: 130, soft: true });
        const done = () => { c.cancel(); slot.innerHTML = ""; slot.hidden = false; slot.style.display = ""; slot.style.boxSizing = ""; };
        c.finished.then(done, done);
      };
      const land = () => {
        if (landed || !M.res) return;
        landed = true;
        vkey = voiceKey(M);
        holdThreads = true;
        /* rule 64: the 9:17 board decodes from the landing's start, so the turn at the head beat starts on time */
        if (M.still && M.still.vote && typeof ui.primeFrame === "function") {
          const ph = SG.h(isDesk ? liveHero(M) : liveCard(M)).querySelector(":scope > .sg-photo");
          if (ph) ui.primeFrame(ph);
        }
        /* rule 53, desktop: the quote and its speaker row fade where they stand (dur-2, no edge, no clip) and the slot keeps
           its height, so the hero holds its size and Watch stays put through the lamps and the head */
        if (isDesk) root.querySelectorAll(".sg-hero .td-voice-slot").forEach((vs) => closeOut(vs));
        /* rule 53, phone: the quote leaves its held cell in place, so nothing above or below moves */
        if (!isDesk) root.querySelectorAll(".td-swap .td-voice-slot").forEach((vs) => closeOut(vs));
        holdSwap();
        syncWho();
        /* no roll call on screen to say when: the head and the day bar change at once */
        const drawn = M.vote && [...document.querySelectorAll(".sg-rc[data-rc]")].some((el) => rcOf(el) === M.vote.id);
        if (!drawn) { flipHead(); dayBars(); haptic("success"); }
      };

      /* the count is the marked rows under it; its words change in place ("7 new" to "8 new"), never cut (rule 64) */
      /* W30B: the metric strip follows the rows and the follows in place */
      const patchKpis = () => {
        const k = root.querySelector(".td-kpis");
        if (!k) return;
        const html = headHtml(M).kpis;
        if (k.outerHTML !== html) k.replaceWith(SG.h(html));
      };
      const countNew = () => {
        patchKpis();
        const n = root.querySelector(".td-new-n");
        const sec = root.querySelector('[data-sec="since"]');
        if (!n || !sec) return;
        const marked = [...sec.querySelectorAll(".td-ev.td-ev--new[data-ref]")].map((r) => r.dataset.ref);
        const sh = L.shown(M).filter((y) => marked.indexOf(y.ref) >= 0);
        const text = `${marked.length} new`;
        n.setAttribute("data-src", ui.ids(sh.map((y) => y.src), lastSrc()).join(" "));
        const was = n.hidden;
        n.hidden = !marked.length;
        if (n.textContent === text) return;
        const swap = typeof ui.swapLine === "function" ? ui.swapLine : ui.swapText;
        if (!was && marked.length && typeof swap === "function" && !reduced()) db(() => swap(n, text, { text: true }), null);
        else n.textContent = text;
      };
      /* new since items arrive in their story card (every width). A card whose rows changed (a vote landed, the floor row
         left once the roll call is in) is redrawn in place with its path; the new row opens its own height and carries the
         brass new dot. A card new to the page opens at its place in the list. */
      const arrivals = () => {
        /* the result enters the feed in the head beat of the landing, never before the lamps */
        if (landed && !headDone) return;
        const sec = root.querySelector('[data-sec="since"]');
        const list = sec && sec.querySelector(".td-stories");
        const G = L.groups(M);
        if (!sec || (!list && G.length) || (list && !G.length)) { if (sec && (G.length || list)) { const n = SG.h(sinceSec(M, !isDesk, openStories, quiet(M))); sec.replaceWith(n); ui.wire(n); watchSeen(); } return; }
        if (!list) return;
        const have = new Set([...list.querySelectorAll(".td-ev[data-ev]")].map((el) => el.dataset.ev));
        const want = new Set();
        G.forEach((g) => g.rows.forEach((r) => want.add(evKey(r))));
        const fresh = [...want].filter((k) => !have.has(k));
        const gone = [...have].filter((k) => !want.has(k));
        if (!fresh.length && !gone.length) return;
        const S = seen();
        const sc = root.closest("[data-scroll-root]") || document.scrollingElement;
        let opened = false;
        const ids = new Set(G.map((g) => g.id));
        [...list.querySelectorAll(":scope > .td-story")].forEach((el) => { if (!ids.has(el.dataset.story)) el.remove(); });
        G.forEach((g, i) => {
          const keys = g.rows.map(evKey);
          const card = [...list.querySelectorAll(":scope > .td-story")].find((el) => el.dataset.story === g.id) || null;
          const mine = card ? [...card.querySelectorAll(".td-ev[data-ev]")].map((el) => el.dataset.ev) : [];
          if (card && keys.every((k) => mine.indexOf(k) >= 0) && mine.every((k) => want.has(k))) return;
          const n = SG.h(storyCard(M, g, S, !isDesk, openStories.has(g.id), [i + 1, G.length]));
          const top = card ? card.getBoundingClientRect().top : list.getBoundingClientRect().top;
          const sr = sc && sc.getBoundingClientRect ? sc.getBoundingClientRect() : { top: 0 };
          if (card) card.replaceWith(n);
          else if (top >= sr.top - 1) list.insertBefore(n, list.children[i] || null);
          else { ui.insertAbove(list, n); }
          ui.wire(n);
          n.querySelectorAll(".td-ev[data-ev]").forEach((el) => {
            if (fresh.indexOf(el.dataset.ev) < 0 || el.classList.contains("td-ev--floor")) return;
            if (el.classList.contains("td-ev--new")) el.classList.add("td-ev--arrived");
            SG.emit && SG.emit("arrived", { el });
            if (io && el.classList.contains("td-ev--new")) io.observe(el);
            if (!reduced() && typeof ui.reveal === "function" && el.getClientRects().length) {
              /* rule 68: the row opens its height over dur-tick while the rows below slide; its words come in from about 30
                 percent of the open and the brass dot rides the box */
              const r = ui.reveal(el, { open: "dur-tick" });
              opened = true;
              if (r && r.words) r.words.then(countNew, countNew);
              else later(countNew, Math.round((+ui.motion("dur-tick") || 0) * 0.3));
            }
          });
        });
        const cards = list.querySelectorAll(":scope > .td-story");
        cards.forEach((el, i) => { el.setAttribute("aria-posinset", String(i + 1)); el.setAttribute("aria-setsize", String(cards.length)); });
        if (!opened) countNew();
      };

      /* the face changes when the speaker's own frame becomes past: the photo and its name swap in place */
      const photoKey = (m) => (m.still ? `${m.still.file}|${capTag(m, livePhoto(m, isDesk))}` : "");
      let pkey = photoKey(M);
      /* the result board shows in the head beat of the landing, never before it */
      const patchPhoto = (force) => {
        const k = photoKey(M);
        if (k === pkey) return;
        if (!force && M.still && M.still.vote && !headDone) return;
        const newFile = k.split("|")[0] !== String(pkey).split("|")[0];
        pkey = k;
        const host = root.querySelector(".td-live, .sg-hero");
        if (!host) return;
        const fresh = SG.h(isDesk ? liveHero(M) : liveCard(M));
        const np = fresh.querySelector(":scope > .sg-photo"), op = host.querySelector(":scope > .sg-photo");
        /* a new frame turns in over the old one; a caption-only change swaps the caption */
        if (newFile && np && op) {
          /* rule 64: one image replaces the other in place (ui.turnFrame, shared with Bill's board; kits made its default an
             in-place crossfade over dur-tick, since the feather still crossed the totals row): the new frame decodes first
             (primed at the landing's start), lies over the old one in its box with no dark fill, and the old frame leaves
             once covered */
          if (typeof ui.turnFrame === "function") ui.turnFrame(op, np);
          else op.replaceWith(np);
        }
        if (isDesk) {
          const nt = fresh.querySelector(".sg-hero-top > :first-child"), ot = host.querySelector(".sg-hero-top > :first-child");
          if (nt && ot && nt.outerHTML !== ot.outerHTML) {
            /* the chip's words roll with the picture ("Senate board · 9:15 AM" to "9:17 AM"), never cut (rule 37): the same
               button takes the new attributes and ui.swapText rolls its words */
            if (nt.tagName === ot.tagName && typeof ui.swapText === "function") {
              [...ot.attributes].forEach((x) => { if (!nt.hasAttribute(x.name)) ot.removeAttribute(x.name); });
              [...nt.attributes].forEach((x) => ot.setAttribute(x.name, x.value));
              db(() => (typeof ui.swapLine === "function" ? ui.swapLine : ui.swapText)(ot, nt.innerHTML), null);
            } else { ot.replaceWith(nt); ui.wire(nt); }
          }
        } else syncWho(host, fresh);
      };
      /* the phone card's photo tag follows the photo and the quote */
      const syncWho = (host, fresh) => {
        host = host || root.querySelector(".td-live");
        if (!host || isDesk) return;
        /* while the result board waits for the head beat, the caption stays with the frame on screen (one time per photo) */
        if (M.still && M.still.vote && !headDone && photoKey(M) !== pkey) return;
        fresh = fresh || SG.h(liveCard(M));
        const nw = fresh.querySelector(":scope > .sg-card-onair"), ow = host.querySelector(":scope > .sg-card-onair");
        if (ow && nw && ow.outerHTML === nw.outerHTML) return;
        /* rule 64: the pill's words change in place (old out while new in), never a blank pill */
        const oc = ow && ow.querySelector(".sg-photo-cap"), nc = nw && nw.querySelector(".sg-photo-cap");
        if (oc && nc && ow.childElementCount === nw.childElementCount && typeof ui.swapText === "function") {
          [...oc.attributes].forEach((x) => { if (!nc.hasAttribute(x.name)) oc.removeAttribute(x.name); });
          [...nc.attributes].forEach((x) => oc.setAttribute(x.name, x.value));
          db(() => (typeof ui.swapLine === "function" ? ui.swapLine : ui.swapText)(oc, nc.innerHTML), null);
          return;
        }
        if (ow) ow.remove();
        const inn = host.querySelector(":scope > .sg-card-in");
        if (nw && inn) { inn.insertAdjacentElement("beforebegin", nw); ui.wire(nw); }
      };
      const patchVoice = () => {
        const k = voiceKey(M);
        if (k === vkey) return;
        vkey = k;
        root.querySelectorAll(".td-voice-slot").forEach((slot) => {
          const q = showQuote(M);
          const html = q ? voice(M, "s") : "";
          if (slot.innerHTML === html) return;
          slot.innerHTML = html;
          const f = slot.firstElementChild;
          if (f) ui.anim(f, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { dur: "dur-3", ease: "ease-out" });
        });
        holdSwap();
        syncWho();
        /* the Watch control follows the quote: onto the quote's moment it plays (spruce, play icon); in the room it is
           the live control (live fill, dot). The href and the look change together. */
        const wb = liveWatch(M);
        const want = wb.live ? "sg-btn--live" : "sg-btn--spruce";
        root.querySelectorAll(".td-live .sg-card-act a.sg-btn[data-td-watch], .sg-hero-act a.sg-btn[data-td-watch]").forEach((a) => {
          a.setAttribute("href", wb.href);
          if (a.classList.contains(want)) return;
          a.classList.remove("sg-btn--live", "sg-btn--spruce");
          a.classList.add(want);
          const lead = a.querySelector(":scope > .sg-dot, :scope > svg");
          const html = wb.live ? ui.dot() : ui.icon(wb.icon);
          if (lead) lead.outerHTML = html; else a.insertAdjacentHTML("afterbegin", html);
        });
      };

      const patchText = (sel, html) => {
        const el = (railEl && railEl.querySelector(sel)) || root.querySelector(sel);
        if (el && el.outerHTML !== html) { const n = SG.h(html); el.replaceWith(n); ui.wire(n); }
      };

      /* followed bills: a thread whose state moved (the vote landed, a step passed) is redrawn in place */
      const thSig = (th) => JSON.stringify([th.head && th.head.text, (th.steps || []).filter((x) => x.at && SG.clock.isPast(x.at)).length, th.next && th.next.text]);
      const patchThreads = (force) => {
        if (holdThreads && !force) return;
        root.querySelectorAll(".td-th[data-ref]").forEach((el) => {
          const th = db(() => SG.db.thread(el.dataset.ref), null);
          if (!th) return;
          const sig = thSig(th);
          if (el.dataset.sig === sig) return;
          const n = SG.h(threadRow(L.model(), th, { paper: el.classList.contains("td-th--paper") }));
          n.dataset.sig = sig;
          el.replaceWith(n);
          ui.wire(n);
          if (force && typeof ui.barsLand === "function") n.querySelectorAll(".sg-bars").forEach((b) => db(() => ui.barsLand(b, SG.time.ymd(SG.clock.now())), null));
        });
      };

      let tickT = null, lastTick = 0;
      const update = () => {
        lastTick = Date.now();
        const prevNow = lastNow;
        const nm = L.model();
        /* a past clock, or the floor opening or closing: the page redraws (the Now item takes no space when nothing is on) */
        const pendingKey = (m) => m.live.pending?.map((h) => h.hearing_id + h.status).join(",");
        if (nm.now < prevNow - 1000 || hasNow(nm) !== hasNow(M) || pendingKey(nm) !== pendingKey(M)) { paint(); return; }
        M = nm;
        lastNow = M.now;
        patchPhoto();
        if (M.res && !landed) land();
        patchThreads();
        patchVoice();
        arrivals();
        patchMoments();
        {
          const rn = isDesk ? railEl && railEl.querySelector(":scope > [data-td-next-rail]") : root.querySelector(".td:not(.td--quiet) .td-more > [data-td-next-rail]");
          const nextHtml = nextRail(M);
          if (rn && !nextHtml) rn.remove();
          else if (rn && rn.outerHTML !== nextHtml) { const n = SG.h(nextHtml); rn.replaceWith(n); ui.wire(n); }
        }
        patchText(".sg-end", endOf(M, true, { upShown: quiet(M) ? !!(root.querySelector('[data-sec="week"]') || (railEl && railEl.querySelector('[data-sec="week"]'))) : !!nextRail(M) }));
      };
      const onTick = () => {
        const wait = 250 - (Date.now() - lastTick);
        /* the roll call lands on the tick that crosses vote.at */
        const due = !landed && M.vote && M.vote.at && SG.clock.isPast(M.vote.at);
        if (wait <= 0 || due) { clearTimeout(tickT); tickT = null; update(); }
        else if (!tickT) tickT = setTimeout(() => { tickT = null; update(); }, wait);
      };

      /* the tabs: the one for the section under the stuck bar is current. The scroll is read once a frame, passive */
      const scroller = () => root.closest("[data-scroll-root]") || root.closest(".sg-col");
      const tabsFoot = (bar) => (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight + (parseFloat(getComputedStyle(root).getPropertyValue("--s-3")) || 12);
      let spyHold = 0, spyRaf = 0;
      const setTab = (k) => root.querySelectorAll(".td-jump [data-td-jump]").forEach((b) => {
        if (b.dataset.tdJump === k) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      });
      const spy = () => {
        spyRaf = 0;
        if (Date.now() < spyHold || !root.isConnected) return;
        const sc = scroller(), bar = root.querySelector(".td-jump");
        if (!sc || !bar) return;
        const line = sc.getBoundingClientRect().top + tabsFoot(bar) + 1;
        const tabs = [...bar.querySelectorAll("[data-td-jump]")].map((b) => b.dataset.tdJump);
        let cur = tabs[0];
        tabs.forEach((k) => {
          const el = k === "next" ? root.querySelector("[data-td-next]") : root.querySelector(`[data-sec="${k}"]`);
          if (el && el.getClientRects().length && el.getBoundingClientRect().top <= line) cur = k;
        });
        /* at the foot of the page the last section is current even if it is too short to reach the bar */
        if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2) {
          const last = tabs.filter((k) => (k === "next" ? root.querySelector("[data-td-next]") : root.querySelector(`[data-sec="${k}"]`))).pop();
          if (last && cur !== last) {
            const el = last === "next" ? root.querySelector("[data-td-next]") : root.querySelector(`[data-sec="${last}"]`);
            if (el.getBoundingClientRect().top < sc.getBoundingClientRect().bottom) cur = last;
          }
        }
        setTab(cur);
      };
      const onScroll = () => { if (!spyRaf && window.requestAnimationFrame) spyRaf = requestAnimationFrame(spy); };
      let spyOn = null;
      const spyWire = () => { if (spyOn || !root.isConnected) return; spyOn = scroller(); if (spyOn) spyOn.addEventListener("scroll", onScroll, { passive: true }); };
      spyWire();
      later(spyWire, 0);
      /* a return to the page (back from a meeting or Watch, or the tab shown again) checks the moments row */
      const onShow = () => { if (root.isConnected && document.visibilityState !== "hidden") patchMoments(); };
      window.addEventListener("pageshow", onShow);
      document.addEventListener("visibilitychange", onShow);
      /* the quote opens the room; rows and threads open their routes */
      const onClick = (e) => {
        /* Mark all seen: every row shown loses its new mark */
        /* and, signed in, the account's alerts too: the same POST /me/alerts/seen as #/alerts, so both pages agree */
        if (e.target.closest("[data-td-seen-all]")) {
          e.preventDefault();
          /* W106J: Mark all seen takes an Undo. The rows' marks clear at once; the account's alerts (POST /me/alerts/seen,
             the same as #/alerts) go once the toast's Undo window has passed, or when the reader leaves the page */
          const before = [...seen()];
          const S = seen(); L.shown(M).forEach((x) => S.add(x.ref)); SG.store.set(SEEN, [...S]);
          const I = IBX();
          flushSeen();
          if (I && alertsNew()) {
            const timer = setTimeout(() => { if (pendingSeen && pendingSeen.timer === timer) flushSeen(); }, 6000);
            pendingSeen = { timer, commit: () => I.markSeen() };
          }
          paint();
          const back = root.querySelector(".td-kpis") || root.querySelector(".pg-title");
          if (ui.toast) ui.toast("Marked all seen", { icon: "check", from: back, undo: () => {
            if (pendingSeen) { clearTimeout(pendingSeen.timer); pendingSeen = null; }
            SG.store.set(SEEN, before);
            paint();
          } });
          return;
        }
        /* the jump tabs scroll to their section (the hash is the route, so they are buttons) */
        const jump = e.target.closest("[data-td-jump]");
        if (jump) {
          e.preventDefault();
          const k = jump.dataset.tdJump;
          const to = k === "next" ? (railEl && railEl.isConnected && railEl.getClientRects().length ? railEl : root.querySelector("[data-td-next]")) : root.querySelector(`[data-sec="${k}"]`);
          if (!to) return;
          setTab(k);
          spyHold = Date.now() + 900;
          const sc = scroller(), bar = root.querySelector(".td-jump");
          /* the section lands under the stuck tabs; the rail scrolls itself into view */
          if (!sc || !bar || to === railEl) { to.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" }); return; }
          const y = sc.scrollTop + to.getBoundingClientRect().top - sc.getBoundingClientRect().top - tabsFoot(bar);
          sc.scrollTo({ top: Math.max(0, Math.round(y)), behavior: reduced() ? "auto" : "smooth" });
          return;
        }
        /* Start here: Hide closes the guide for good; it folds away in place */
        if (e.target.closest("[data-td-guide-hide]")) { e.preventDefault(); SG.store.set(GUIDE_HIDE, true); closeGuide(); return; }
        /* a phone card past its first three rows: Show N more opens the rest in place */
        const more = e.target.closest("[data-td-more]");
        if (more) {
          e.preventDefault();
          const card = more.closest(".td-story");
          if (card) { openStories.add(card.dataset.story); card.classList.add("is-open"); }
          const next = card && card.querySelector(".td-evs > .td-ev:nth-child(4)");
          more.remove();
          if (next) next.focus({ preventScroll: true });
          return;
        }
        /* moments: the arrows step the row; a card's links open Watch at its moment (plain links, #/watch?m=...&w=...) */
        const step = e.target.closest("[data-td-mo-step]");
        if (step) {
          e.preventDefault();
          const row = step.closest(".td-mos") && step.closest(".td-mos").querySelector(".td-mo-row");
          if (row?.children.length > 1) row.scrollBy({ left: +step.dataset.tdMoStep * (row.children[1].offsetLeft - row.children[0].offsetLeft), behavior: reduced() ? "auto" : "smooth" });
          /* the arrows also settle once the smooth scroll is done (a scroll event can be skipped while it runs) */
          later(() => moArrows(step.closest(".td-mos")), 600);
          return;
        }
        const mo = e.target.closest(".td-mo[data-mo]");
        if (mo) {
          const target = e.target.closest("a, button");
          if (target?.matches("[data-mo-share]")) { shareMoment(mo, target); return; }
          if (target?.matches("[data-mo-upgrade]")) {
            if (SG.ui?.openUpgradeModal) SG.ui.openUpgradeModal("clips");
            else SG.go("#/upgrade?stream=pro&from=clips");
            return;
          }
          /* a tap on the card outside its links opens Watch too */
          if (target || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          const watch = mo.querySelector("[data-mo-watch]");
          if (watch) { e.preventDefault(); SG.go(watch.getAttribute("href")); }
          return;
        }
        if (e.target.closest("button, a, [data-act]")) return;
        const fig = can("watch") && e.target.closest(".td-voice [data-quote], .sg-card [data-quote]");
        if (fig) {
          const v = fig.closest("[data-moment]");
          let href = v && v.dataset.href;
          const id = (v && v.dataset.moment) || ((fig.getAttribute("data-src") || "").split(" ").find((s) => /^moment:/.test(s))) || null;
          if (!href) {
            const m = id ? db(() => SG.db.moment(id), null) : null;
            href = m ? L.watchHref(m) : null;
          }
          if (href) { e.preventDefault(); e.stopPropagation(); SG.go(href); return; }
        }
        /* thread and next rows carry data-href: the shell routes them (tap and Enter), once */
      };

      /* the guide ticks off as its steps come true (a follow, a save to a client); once all three are done it folds away */
      const closeGuide = () => {
        const g = root.querySelector(".td-guide");
        if (!g) return;
        if (reduced() || typeof ui.collapse !== "function") { g.remove(); return; }
        ui.collapse(g, { fade: "dur-tick", remove: true });
      };
      /* the last step done in this visit: the guide shows 3/3 with every step ticked for a beat, then folds away */
      let guideT = 0;
      const patchGuide = () => {
        const g = root.querySelector(".td-guide");
        if (!g) return;
        const M2 = L.model();
        if (db(() => SG.store.get(GUIDE_HIDE, false), false)) { closeGuide(); return; }
        const html = guideHtml(M2, !isDesk, true);
        if (g.outerHTML !== html) { const n = SG.h(html); g.replaceWith(n); ui.wire(n); }
        if (!guideShown(M2) && !guideT) guideT = later(() => { guideT = 0; closeGuide(); }, 2600);
      };
      const offSaved = SG.on("saved", () => { if (root.isConnected) patchGuide(); });
      /* follow or unfollow anywhere: the followed-bill threads here follow suit, in place when the section exists */
      let folT = 0;
      const onFollows = () => {
        clearTimeout(folT);
        folT = setTimeout(() => {
          if (!root.isConnected) return;
          patchGuide();
          const M2 = L.model();
          M = M2;
          patchKpis();
          arrivals();
          patchMoments();
          patchDocket();
          const want = M2.threads.map((x) => x.f.ref).join(" ");
          const box = root.querySelector(".td-threads");
          const jumpCount = root.querySelector('.td-jump :is([data-td-jump="threads"], [href="#/following"]) .td-jump-n');
          if (!M2.threads.length && !!jumpCount !== !!M2.followCount) { paint(); return; }
          if (jumpCount) jumpCount.textContent = M2.followCount;
          const all = root.querySelector('[data-sec="threads"] a[href="#/following"]');
          if (all) all.textContent = M2.followCount ? "All " + M2.followCount : "All";
          const have = box ? [...box.querySelectorAll(".td-th[data-ref]")].map((el) => el.dataset.ref).join(" ") : "";
          if (want === have) return;
          if (!box || !M2.threads.length) { paint(); return; }
          M = M2;
          box.innerHTML = M2.threads.map((x) => threadRow(M2, x.th, isDesk ? { paper: true } : {})).join("");
          box.querySelectorAll(".td-th[data-ref]").forEach((el) => { const th = db(() => SG.db.thread(el.dataset.ref), null); if (th) el.dataset.sig = thSig(th); });
          ui.wire(box);
        }, 60);
      };

      paint();
      const offTick = SG.on("tick", onTick);
      const offFollows = SG.on("follows", onFollows);
      /* the inbox moved (a refresh, Mark all seen here or on #/alerts): the head and the replies card follow */
      const onInbox = () => {
        if (!root.isConnected) return;
        const hd = headHtml(M), act = root.querySelector("[data-td-seen-all]");
        if (!!hd.seenAll !== !!act) { paint(); return; }
        patchKpis();
        const rv = document.querySelector("[data-td-replies]"), I = IBX();
        const want = I && typeof I.replies === "function" ? repliesSig(db(() => I.replies(), []) || []) : "";
        if ((rv ? rv.getAttribute("data-td-replies") : "") !== want) paint();
      };
      const offInbox = SG.on("inbox", onInbox);
      /* the reader's own lists arrive after the first paint (core/sync.js) or change elsewhere: the lists section follows */
      let colT = 0;
      const onCollege = () => {
        clearTimeout(colT);
        colT = setTimeout(() => {
          if (!root.isConnected) return;
          patchDocket();
          const have = root.querySelector('[data-sec="lists"]'), want = /data-wl-sig="([^"]*)"/.exec(listsSec(!isDesk) || "");
          if ((have ? have.getAttribute("data-wl-sig") : null) !== (want ? SG.h(`<i data-x="${want[1]}"></i>`).getAttribute("data-x") : null)) paint();
        }, 80);
      };
      const patchDocket = () => {
        const cur = root.querySelector('[data-sec="docket"]');
        if (!cur) return;
        const html = docketSec();
        const want = /data-docket-sig="([^"]*)"/.exec(html || "");
        if (want && cur.getAttribute("data-docket-sig") === want[1]) return;
        const n = SG.h(html);
        cur.replaceWith(n);
        ui.wire(n);
      };
      const offCollege = SG.on("college", onCollege);
      root.addEventListener("click", onClick);
      let ro = null;
      const shellEl = root.closest(".sg-shell");
      if (window.ResizeObserver && shellEl) {
        ro = new ResizeObserver(() => { if (SG.shell.isDesk(root) !== isDesk) paint(); else moArrows(root.querySelector('[data-sec="moments"]')); });
        ro.observe(shellEl);
      }
      return {
        title: "Today", tab: "today",
        cleanup() {
          flushSeen();
          offTick && offTick();
          offFollows && offFollows();
          offInbox && offInbox();
          offCollege && offCollege();
          clearTimeout(colT);
          if (SG.lane.dayline) SG.lane.dayline.unmount();
          offSaved && offSaved();
          document.removeEventListener("sg:rollcall", onRoll);
          clearTimeout(folT);
          clearTimeout(tickT);
          timers.forEach((t) => clearTimeout(t));
          timers.clear();
          if (io) io.disconnect();
          if (ro) ro.disconnect();
          if (topRo) topRo.disconnect();
          const fr = root.closest(".sg-frame");
          if (fr) fr.style.removeProperty("--td-rail-top");
          root.removeEventListener("click", onClick);
          if (spyOn) spyOn.removeEventListener("scroll", onScroll);
          if (spyRaf && window.cancelAnimationFrame) cancelAnimationFrame(spyRaf);
          window.removeEventListener("pageshow", onShow);
          document.removeEventListener("visibilitychange", onShow);
        },
      };
    },
  });
})();
