/* Watch lane: the moments deck, its data shaping and its blocks.

   SG.lane.watch (data, no writes except the filter choice in SG.store "watch_filters"):
     list({filters, pin, arrivals, scope})   ranked moments (scope "following" by default, "all"):
                                      [{m, reason, room, lead, kind, pointer, score}] (only ended moments, never the flagged two).
                                      m is a clip moment, or a pointer moment from data/feed.js (m.pointer true, no video,
                                      speaker null): a passage of a hearing that opens the hearing at its second
     thumb(row | m)                   {still, caption, label, href} for a row or a moment (also {file, src, crop, pos} for ui.still)
     liveHref()                       #/hearing/<live hearing>?t=<the clock's second in it>, or null when nothing is live
     reason(m)                        {tier, text, src, bill, room}; four words or fewer, mechanical
     room(m)                          {id, hid, short, kind: "floor"|"committee", chamber, committees, route, src}
     shelf()                          started hearings by day for the Full hearings shelf
     parse(query)                     {id, t, w} from #/watch?m=<moment>&t=<seconds>&w=<word>
     startAt(m, words, q)             clip milliseconds a deep link starts at
     link(id, {excerpt, w, t})        the Watch deep link; {excerpt: true} starts at the excerpt's first word,
                                      so a quote tapped in Today keeps going at the same word
     salience(m)                      editorial value of what was said (money, stakes, pushback, who it touches, real
                                      questions; less for the roll call, ceremony, packet logistics, filler); part of score(m)
     procedural(m), rollCall(m)       prayer, gallery, recess, chair logistics; the roll call machine and the clerk
     hookExcerpt(m)                   the pull quote from its first real sentence (opening courtesy skipped, verbatim slice)
     hookStart(m)                     a pointer's hook on the hearing clock (estimated inside its transcript segment)
     notYet(id)                       the record of a named moment that has not ended (time and room only)
     liveNext()                       the live bill's unended turn in the live room while none of its moments has ended
   SG.ui helpers (each has an SG.kit entry):
     watchStage(m, {layout, reason, room, still, start, word, notYet, lazy})   one moment
     watchNext(list, {current, isNew})                                        the Up next list (rail)
     watchShelf(groups, {layout: "grid" | "rail"})                            Full hearings, stills by day
*/
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const ui = (SG.ui = SG.ui || {});
  const L = ((SG.lane = SG.lane || {}).watch = SG.lane.watch || {});
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* a cross-feature link the reader's plan walls off reads as plain text */
  const linkOr = (href, attrs, inner) => (allow(href) ? `<a href="${esc(href)}"${attrs}>${inner}</a>` : `<span${attrs}>${inner}</span>`);
  const P = () => SG.prov || window.__PROV__ || {};
  const db = (fn, fb) => { try { const v = fn(); return v == null ? fb : v; } catch (e) { console.warn("watch:", e && e.message); return fb; } };
  /* Watch never shows the generated topic, so generated ids never ride on its elements */
  const isGen = (id) => (P()[id] || {}).kind === "generated";
  const ids = (...xs) => (typeof ui.ids === "function" ? ui.ids(...xs) : []).filter((i) => !isGen(i));
  const srcAttr = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tagOf = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };

  L.CH = { S: "Senate", H: "House", J: "Joint" };
  L.short = (id) => String(id || "").replace(/^moment:/, "");
  L.full = (id) => (id ? (String(id).indexOf("moment:") === 0 ? String(id) : `moment:${id}`) : null);
  const billLabel = (ref) => String(ref || "").split(":").pop();
  const words4 = (s) => String(s).split(/\s+/).filter(Boolean).length <= 4;
  const normW = (w) => String(w || "").toLowerCase().replace(/[^a-z0-9$%']/g, "");
  L.words = (m) => String((m && m.caption) || "").split(/\s+/).filter(Boolean);

  /* two moments carry a party word in the verbatim caption; the no-party-labels rule keeps them off screen */
  L.flagged = () => new Set(((((window.__DATA__ || {}).moments || {}).meta || {}).flags || []).map((f) => f.id));
  L.ok = (m, flagged) => (m && m.pointer ? !!(m.caption && m.hearing_id && m.ends_at) :
    !!(m && m.caption && m.video && /^confirmed/.test(m.speaker_status || "") && !(flagged || L.flagged()).has(m.id)));

  /* ---------- the room a moment comes from ---------- */
  const hcache = new Map();
  const hearingOf = (hid) => {
    if (!hid) return null;
    if (!hcache.has(hid)) hcache.set(hid, db(() => SG.db.hearing(hid), null));
    return hcache.get(hid);
  };
  let FMT_S = null;
  L.clockS = (t) => {
    try {
      FMT_S = FMT_S || new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
      return FMT_S.format(new Date(SG.time.ms(t))).replace(/[\u202f\u00a0]/g, " ");
    } catch (e) { return SG.time.clock(t); }
  };
  /* rule 35: room names, moment times and meeting ends are worded once, by SG.say (core/data.js) */
  const say = (kind, x, o) => (SG.say ? db(() => SG.say(kind, x, o), "") : "");
  const sayText = (kind, x, o) => (SG.say ? db(() => SG.say.text(kind, x, o), "") : "");
  L.say = say;
  L.room = (m) => {
    const h = hearingOf(m.hearing_id) || {};
    const cs = h.committees || [];
    const id = h.id || m.hearing_ref;
    const short = sayText("room", m.hearing_id) || h.short || m.hearing_title || "";
    return {
      id, hid: m.hearing_id, short, html: say("room", m.hearing_id) || esc(short), kind: cs.length ? "committee" : "floor",
      chamber: h.chamber || m.chamber, committees: cs, route: h.route || db(() => SG.db.route(id), null), src: ids(id),
    };
  };
  /* the backdrop: the latest real still of the same room at or before the moment ends (posters can be title cards) */
  L.still = (m) => {
    const end = SG.time.ms(m.ends_at || m.at);
    const list = db(() => SG.db.stills(m.hearing_id), []).filter((s) => s && s.file && SG.time.ms(s.at) <= end && SG.clock.isPast(s.at));
    const s = list.sort((a, b) => SG.time.ms(a.at) - SG.time.ms(b.at)).pop();
    return s ? { file: s.file, alt: s.alt || "", src: s.src } : m.poster ? { file: m.poster, alt: "", src: m.poster_src } : null;
  };
  /* five clips open on the chamber's bill title card (clip times measured from the files), so their poster
     frame is that card. Until the camera cuts in, the room shows the same speaker's frame from another moment
     of the hearing, or the hearing's opening card (the building, no faces), never someone else's face */
  /* the record's slate_end_s (poster_kind "slate") wins; the table is the fallback until the moment record carries it */
  L.SLATE = { "02a12e02-874110": 7750, "02a12e02-955860": 2000, "02a12e02-1162950": 4750, "02a12e02-1226620": 4000, "a7a8e837-949760": 7750 };
  L.slate = (m) => {
    if (m && m.poster_kind && m.poster_kind !== "slate") return 0;
    if (m && +m.slate_end_s > 0) return Math.round(+m.slate_end_s * 1000);
    return L.SLATE[L.short(m && m.id)] || 0;
  };
  L.poster = (m) => {
    /* a pointer has no recording: its picture is the room's still Watch shows for it (Today's grow lands on it) */
    if (m && m.pointer) { const s = L.pointerStill(m); return { file: s ? s.file : null, alt: s ? s.alt || "" : "", src: s ? s.src : null, still: true }; }
    const own = { file: m.poster, alt: "", src: m.poster_src, still: false };
    if (!L.slate(m)) return own;
    /* the speaker's own frame from this moment's recording (Today keeps the table), so the words sit on their own face */
    const T = (SG.lane || {}).today;
    const fr = T && T.frameOf ? db(() => T.frameOf(m), null) : null;
    if (fr && fr.file) return { file: fr.file, alt: "", src: fr.src, still: false, pos: fr.pos };
    const sid = (m.speaker || {}).id, t = SG.time.ms(m.at);
    const twin = sid ? db(() => SG.db.moments({ hearing: m.hearing_id }), []).filter((x) => x.id !== m.id && x.poster && !L.slate(x) && (x.speaker || {}).id === sid)
      .sort((a, b) => Math.abs(SG.time.ms(a.at) - t) - Math.abs(SG.time.ms(b.at) - t))[0] : null;
    if (twin) return { file: twin.poster, alt: "", src: twin.poster_src, still: false };
    const h = hearingOf(m.hearing_id) || {};
    const first = db(() => SG.db.stills(m.hearing_id), []).filter((s) => s && s.file && SG.clock.isPast(s.at)).sort((a, b) => SG.time.ms(a.at) - SG.time.ms(b.at))[0];
    const opens = first && h.started_at && SG.time.ms(first.at) - SG.time.ms(h.started_at) <= 5 * 60000;
    return opens ? { file: first.file, alt: first.alt || "", src: first.src, still: true } : own;
  };
  L.atSrc = (m) => ids(m.id, (m.src || []).filter((i) => /^derived:t0-/.test(i)));
  L.allSrc = (m) => ids(m.id, m.caption_src, m.timing_src, m.speaker_src, m.video_src, m.poster_src, m.bill_src, m.bills, L.room(m).id, (m.src || []).filter((i) => /^derived:t0-/.test(i)));

  /* ---------- pointer moments: passages of a hearing, built by scripts/build_feed.py into data/feed.js ----------
     Each one is a span of the transcript (hearing_id, start_ms, end_ms), its verbatim words, the bill only where the
     record ties it, and a kind. The speaker is null: the transcript carries anonymous voice labels, so a pointer
     shows the room and the bill, never a name. A pointer has no clip: it opens the full hearing at its first second. */
  const FEED = () => window.__FEED__ || { pointers: [], clip_kinds: {}, meta: {} };
  const PTID = /^derived:pt-/;
  L.isPointer = (x) => !!(x && (typeof x === "string" ? PTID.test(x) : x.pointer));
  let PTS = null;
  L.pointers = () => {
    if (PTS) return PTS;
    PTS = (FEED().pointers || []).filter((p) => p && p.id && p.caption && p.hearing_id && !isGen(p.id)).map((p) => {
      const m = { ...p, pointer: true, hearing_ref: `hearing:${p.hearing_id}`,
        get chamber() { return hearingOf(p.hearing_id)?.chamber || null; },
        dur_ms: Math.max(0, p.end_ms - p.start_ms), speaker: null, speaker_status: null, video: null, poster: null };
      m.route = `#/hearing/${p.hearing_id}?t=${Math.max(0, Math.floor(p.start_ms / 1000))}`;
      /* the card's pull quote: the caption from its first real sentence (a later slice of the same verbatim words) */
      // Most pointers never enter the viewport. Compute the excerpt only when a caller reads it.
      Object.defineProperty(m, "excerpt", { configurable: true, enumerable: true, get() {
        const hook = L.hookExcerpt(p);
        const value = hook !== p.caption.trim() ? hook : p.excerpt;
        Object.defineProperty(m, "excerpt", { value, enumerable: true });
        return value;
      } });
      return m;
    });
    return PTS;
  };
  L.pointer = (id) => L.pointers().find((p) => p.id === id) || null;
  /* a pointer's picture is the hearing's own recording (the record's video_url, the public CDN file), played from the
     passage's first second to its last. Read at render time, not cached: the record keeps the URL back until the room
     has come to order on the clock */
  const FULLV = new Map();
  L.fullVideo = (m) => {
    if (!m || !m.hearing_id) return null;
    /* once a room has come to order its recording stays known (a pointer only shows after its passage has ended) */
    if (FULLV.has(m.hearing_id)) return FULLV.get(m.hearing_id);
    const h = db(() => SG.db.hearing(m.hearing_id), null);
    const url = h && !h.future && /^https?:\/\//.test(String(h.video_url || "")) ? h.video_url : null;
    if (!url) return null;
    const out = { url, duration: h.duration_ms, src: ids(h.id, h.src) };
    FULLV.set(m.hearing_id, out);
    return out;
  };

  /* ---------- the kind of a moment, and the All ranking ----------
     All ranks by consequence: score = KIND_WEIGHT[kind] * KIND_SHARE + salience + RECENCY.points * 2^(-hours since it ended / half life)
     + CONFIRMED_BONUS for a clip with a confirmed speaker; ties go newest first. Kinds come from the rules in
     scripts/build_feed.py (each pointer's prov entry states its rule); a clip takes the kind of its own segment. */
  L.KIND_WEIGHT = {
    "vote": 100,             /* the roll call: the question put, the machine, the tally */
    "amendment": 90,         /* an amendment offered, explained or adopted */
    "presenting": 80,        /* the sponsor presents the bill */
    "sponsor question": 70,  /* a member questions the sponsor */
    "debate": 60,            /* for or against, after questions */
    "testimony": 50,         /* a witness at the table */
    "question": 45,          /* a member's question to a witness */
    "remarks": 30,           /* said outside any bill or agenda item */
    "routine motion": 20,    /* do pass, adopt, the motion and second */
    "procedure": 10,         /* call to order, prayer, roll, recess, adjournment */
  };
  L.RECENCY = { points: 25, half_life_hours: 12 };
  L.KIND_SHARE = 0.6;      /* kind counts at 60%, so what was said (salience, up to 45) can lift a debate past a dull amendment */
  L.CONFIRMED_BONUS = 5;
  L.KIND_LABEL = { "vote": "Vote", "amendment": "Amendment", "presenting": "Bill presented", "sponsor question": "Question to the sponsor",
    "debate": "Debate", "testimony": "Testimony", "question": "Question", "remarks": "Remarks", "routine motion": "Motion", "procedure": "Procedure" };
  L.kindOf = (m) => {
    if (!m) return "remarks";
    if (m.pointer) return L.KIND_WEIGHT[m.kind] != null ? m.kind : "remarks";
    if (L.procedural(m)) return "procedure";
    const k = ((FEED().clip_kinds || {})[m.id] || {}).kind;
    return L.KIND_WEIGHT[k] != null ? k : "remarks";
  };
  L.kindLabel = (k) => L.KIND_LABEL[k] || "";
  /* All: kind weight + salience (what was said, below) + recency + the confirmed-speaker bonus */
  L.score = (m, now) => {
    const k = L.kindOf(m);
    const end = SG.time.ms(m.ends_at || m.at);
    const hours = Math.max(0, ((now != null ? now : SG.clock.now()) - end) / 3600000);
    const rec = L.RECENCY.points * Math.pow(2, -hours / L.RECENCY.half_life_hours);
    const conf = !m.pointer && /^confirmed/.test(m.speaker_status || "") ? L.CONFIRMED_BONUS : 0;
    return Math.round((L.KIND_WEIGHT[k] * L.KIND_SHARE + L.salience(m) + rec + conf) * 100) / 100;
  };

  /* ---------- editorial salience: the same word lists as scripts/build_feed.py (its docstring has the table) ----------
     Money, stakes, pushback, who it touches and real questions score; the roll call machine, ceremony, packet logistics,
     filler and opening courtesy cost. Each signal is capped, so a long ramble never piles up points. */
  const RX = {
    money: /\$\s?\d[\d,.]*(?:\s*(?:million|billion|thousand|trillion))?|\b\d[\d,.]*\s*(?:million|billion|thousand|trillion|percent|dollars)\b|\b(?:million|billion) dollars\b|\b\d+(?:\.\d+)?\s?%/gi,
    fiscal: /\b(?:tax(?:es|ed|payers?)?|budget\w*|appropriat\w*|fund(?:s|ing|ed)?|deficit|revenue\w*|surplus|cost(?:s|ing)?|spend(?:s|ing)?|dollars?|rates?|fees?|savings|shortfall|reserves?)\b/gi,
    conflict: /\b(?:oppos\w*|concern\w*|problem with|problems?|unconstitutional|vote no|vote yes|vote against|cannot support|can'?t support|won'?t support|disagree\w*|reality is|truth is|accountab\w*|why would we|who pays|frankly|wrong|mistake|fail\w*|afford|cut(?:s|ting)?|risk\w*|unfair|burden\w*|crisis|waste\w*|loophole\w*|mandate\w*)\b/gi,
    impact: /\b(?:schools?|teachers?|students?|hospitals?|medicaid|medicare|roads?|highways?|bridges?|prisons?|inmates?|rural|farm(?:ers?|s|ing)?|broadband|taxpayers?|famil(?:y|ies)|children|kids|patients?|jobs|workers|employees|seniors|veterans|arkansans|counties|cities|providers?|nurses?|doctors?|child ?care|housing|water|police|sheriffs?|recidivism|parole|opioids?|insurance)\b/gi,
    roll: /prepare the machine|madam clerk|madam secretary|mr\.? clerk|has everyone voted|(?:please )?call the roll|cast up the ballot|voting machine|clerk will call|cast your vote|open the machine|close the machine|wish(?:es|ing)? to change (?:his or her|their|your) vote|ring the bell/gi,
    ceremony: /\bpray\w*|heavenly father|father god|bow (?:your|our) heads?|\bamen\b|pledge of allegiance|(?:east|west|north|south) gallery|in the gallery|guests? (?:today|with us)|happy birthday|recognize (?:some|our) (?:guests|visitors)|stand (?:in|at) recess|\badjourn/i,
    house: /\bpage \d+|\bline \d+|next slide|e-?packet|\bpacket\b|push your (?:mic|button)|microphone|\bmic\b|turn to (?:page|tab)|\btab \d+|\bexhibit [a-z0-9]+\b|\bitem [a-z]\d*\b|can you hear me|(?:i'?m )?(?:right |over )here\b|(?:grab|take) your seats|\bsection [a-z]\b/gi,
    chair: /all (?:those )?in favor|say (?:aye|yea|nay|no)\b|(?:any )?opposed\?|seeing none|any discussion|motion (?:to |for a )?(?:do|due) pass|(?:is there a|have a|got a|need a) (?:motion|second)|without objection|the ayes have it|so ordered|hearing none|(?:is there )?any objection/gi,
    filler: /\b(?:um+|uh+|you know|i mean|kind of|sort of|okay|ok|all right|alright)\b/gi,
    nums: /\b\d{2,}\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|hundred)\b/gi,
    boiler: /\b(?:(?:i|we)\s+)?(?:want(?:ed)?|would like|'d like|wanna)\s+(?:to\s+)?(?:(?:say|start by|begin by)\s+)?(?:thank(?:ing)?(?: you)?|recogniz\w*|acknowledg\w*|welcom\w*|congratulat\w*)\b|\bfirst(?: of all)?\b|\bour co-?chairs?\b|\bthank(?:s| you)?\b(?: (?:so|very) much)?|\bthank\b|\bgood (?:morning|afternoon|evening)\b|\bmembers?(?: of the (?:committee|body|senate|house))?\b|\bcolleagues\b|\b(?:mr|madam|madame|mister)\.?\s+(?:chair(?:man|woman|person)?|speaker|president|secretary|clerk|vice chair)\b|\b(?:chair(?:man|woman|person)?|co-?chairs?|vice chair|speaker|president|governor|lieutenant governor|senators?|representatives?|secretary|director|sir|ma'?am)\b|\bfor (?:having|letting|inviting) (?:me|us)\b|\bfor the (?:opportunity|time|invitation|explanation|presentation|chance)\b|\bfor (?:your|the) (?:time|testimony|presentation|work|service|leadership|patience|questions?)\b|\bfor being here\b|\b(?:it'?s|it is) (?:an? )?(?:pleasure|honor|privilege|great|wonderful|good) to be (?:here|with you)\b|\bcan you hear me\b|\bis (?:this|that|it) on\b|\bi'?m (?:right |over )?here\b|\bover here\b|\bnext slide\b|\bturn to (?:page|tab) \S+|\bon (?:page|tab|slide) \S+|\bappreciate (?:it|you|that|the)\b|\bi'?ll be brief\b|\bmy name is\b|\bfor the record\b|\bnot my first rodeo\b|\bwe won'?t take much time\b|\ball right\b|\bokay\b|\byes,? (?:sir|ma'?am)\b|\bdistrict \d+\b/gi,
    trivialQ: /any (?:other )?questions|has everyone voted|can you hear|is (?:this|that|it) on|are you (?:there|ready)|(?:is that|was that) (?:right|correct|okay)|you know\?|right\?|okay\?|anyone else|any discussion|for what purpose|who'?s next|ready\?|did I get|is there a (?:motion|second)/i,
    tally: /\b(?:aye|ayes|nay|nays|yea|yeas|ballot|motion|second(?:ed)?|do pass|due pass|passes|passed|opposed|in favor|vote|voted|roll)\b/i,
  };
  const STOP = new Set(("a an and are as at be been but by can could did do does for from had has have he her here him his how i if in into is it its it's just let me my no not of on or our out so that that's the their them then there these they this to too up us was we we're well were what when where which who will with would yes you your all very really want also like get going go got i'm i'll i've we'll we've you're y'all thank thanks good morning afternoon evening").split(" "));
  const hits = (re, s) => (String(s).match(re) || []).length;
  const contentWords = (s) => (String(s).toLowerCase().match(/[a-z0-9$%][a-z0-9$%'.]*/g) || []).map((w) => w.replace(/\.+$/, "")).filter((w) => w.length > 1 && !STOP.has(w));
  const ABBR = /^(?:mr|mrs|ms|dr|st|sen|rep|jr|sr|vs|gov|lt|no|[a-z])\.$/i;
  /* sentences of a verbatim text, each with its offset, so a cut is always a slice of the same string */
  L.sentences = (text) => {
    const s = String(text || ""), out = [], re = /\S+/g;
    let start = -1, k;
    while ((k = re.exec(s))) {
      if (start < 0) start = k.index;
      if (/[.?!]["'”)]*$/.test(k[0]) && !ABBR.test(k[0])) { out.push({ text: s.slice(start, k.index + k[0].length), at: start }); start = -1; }
    }
    if (start >= 0) out.push({ text: s.slice(start).trim(), at: start });
    return out;
  };
  /* a sentence that is only courtesy, address, names, titles or room logistics ("Thank you, Mr. Speaker.", "Colleagues.") */
  /* what a sentence says once courtesy, titles, logistics and names (capitalized words after its first) are taken out */
  const residual = (t) => {
    const s = String(t || "").trim();
    const r = (s.charAt(0).toLowerCase() + s.slice(1)).replace(RX.boiler, " ").replace(RX.house, " ");
    return contentWords(r.split(/\s+/).filter((w) => !/^["'(]*[A-Z]/.test(w) || /^I(?:'|$|\W)/.test(w)).join(" "));
  };
  /* a sentence that is only courtesy, address, names, titles or room logistics ("Thank you, Mr. Speaker.", "Jim Hudson,
     Secretary, DFA.", "First, I want to say thank you to our co-chairs, Boyd and Eves."); never one with a dollar figure,
     pushback, a real question or a negation */
  L.boiler = (t) => {
    const s = String(t || "");
    if (hits(RX.roll, s) && contentWords(s.replace(RX.roll, " ")).length < 4) return true;
    if (hits(RX.money, s) || hits(RX.conflict, s) || realQ(s)) return false;
    if (hits(RX.fiscal, s) + hits(RX.impact, s) >= 2) return false;
    const rest = residual(s);
    if (!hits(RX.boiler, s) && !hits(RX.house, s)) return !rest.length;
    if (rest.length && /\b(?:not|never|no)\b|n't\b/i.test(s.replace(RX.boiler, " ").replace(RX.house, " "))) return false;
    return rest.length < 3;
  };
  const realQ = (t) => /\?["'”)]*$/.test(t.trim()) && t.trim().split(/\s+/).length >= 6 && !RX.trivialQ.test(t);
  L.salienceOf = (text, durMs) => {
    const t = String(text || "").replace(/^\s*(?:\.\.\.|…)\s*/, ""), nw = Math.max(1, t.split(/\s+/).filter(Boolean).length);
    const sents = L.sentences(t).map((x) => x.text);
    let s = 10 * Math.min(3, hits(RX.money, t)) + 3 * Math.min(4, hits(RX.fiscal, t)) + 6 * Math.min(3, hits(RX.conflict, t)) +
      3 * Math.min(4, hits(RX.impact, t)) + 7 * Math.min(2, sents.filter(realQ).length) + 1.5 * Math.min(4, hits(RX.nums, t));
    s -= 15 * Math.min(3, hits(RX.roll, t));
    if (RX.ceremony.test(t)) s -= 20;
    s -= 7 * Math.min(3, hits(RX.house, t));
    s -= 5 * Math.min(3, hits(RX.chair, t));
    const fill = hits(RX.filler, t) / nw;
    s -= fill > 0.06 ? 10 : fill > 0.035 ? 5 : 0;
    s -= (12 * sents.filter(L.boiler).length) / Math.max(1, sents.length);
    if (durMs != null && durMs > 0) {
      const sec = durMs / 1000;
      s += sec >= 15 && sec <= 55 ? 6 : sec < 15 ? 0 : sec <= 75 ? 2 : sec <= 180 ? -5 : -10;
      if (sec < 6) s -= 8;
    }
    return Math.round(s * 100) / 100;
  };
  /* a moment's salience: its whole verbatim caption and its length; clamped so kind still means something */
  const SAL = new Map();
  L.salience = (m) => {
    if (!m) return 0;
    const key = `${m.id}|${(m.caption || "").length}|${m.dur_ms || 0}`;
    if (!SAL.has(key)) {
      const dur = m.dur_ms || (m.end_ms != null && m.start_ms != null ? m.end_ms - m.start_ms : null);
      SAL.set(key, Math.max(-60, Math.min(45, L.salienceOf(m.caption || m.excerpt || "", dur))));
    }
    return SAL.get(key);
  };
  /* the roll call, the clerk and the chair's voice vote ("All in favor say aye. Opposed say nay. Seeing none."): most of
     the caption's sentences are the machine, the chair's call, the tally or courtesy */
  L.rollCall = (m) => {
    const cap = String((m && m.caption) || "");
    if (!hits(RX.roll, cap) && hits(RX.chair, cap) < 2) return false;
    const ss = L.sentences(cap.replace(/^\s*(?:\.\.\.|…)\s*/, "")).map((x) => x.text);
    const proc = ss.filter((x) => hits(RX.roll, x) || hits(RX.chair, x) || L.boiler(x) || (RX.tally.test(x) && contentWords(x).length < 8)).length;
    return proc / Math.max(1, ss.length) >= 0.5;
  };

  /* ---------- the hook: a card's pull quote opens on its first real sentence ----------
     The excerpt (or caption) loses opening courtesy sentences ("Thank you, Mr. Speaker.", "Mr. Chairman, thank you.",
     "Thank governor.") when a real sentence follows. Never a changed word: the hook is a later slice of the same verbatim
     string, marked as cut. A hand-checked excerpt (excerpt_curated) stays as it is. */
  L.hookExcerpt = (m) => {
    const raw = String((m && (m.excerpt || m.caption)) || "").trim();
    if (!raw || (m && m.excerpt_curated)) return raw;
    const lead = /^(?:\.\.\.|…)\s*/.exec(raw);
    const body = lead ? raw.slice(lead[0].length) : raw;
    const ss = L.sentences(body);
    let i = 0;
    while (i < ss.length - 1 && i < 4 && L.boiler(ss[i].text)) i++;
    if (!i || L.boiler(ss[i].text)) return raw;
    const rest = body.slice(ss[i].at);
    if (rest.replace(/\s*\.\.\.$/, "").split(/\s+/).filter(Boolean).length < 6) return raw;
    return `... ${rest}`;
  };
  /* a pointer has no word timings: the hook's start on the hearing clock, estimated from where its words sit in their
     transcript segment (characters before them over the segment's length); the pointer's own start when not found */
  L.hookStart = (m) => {
    if (!m || !m.pointer) return m ? m.start_ms : 0;
    const hook = L.hookExcerpt(m).replace(/^(?:\.\.\.|…)\s*/, "");
    const key = hook.split(/\s+/).slice(0, 5).map(normW).filter(Boolean);
    const tx = ((window.__TRANSCRIPTS__ || {})[m.hearing_id] || {}).segments || [];
    if (!key.length || hook === String(m.caption || "").trim()) return m.start_ms;
    for (const i of m.segs || []) {
      const seg = tx.find((x) => +x.idx === +i);
      if (!seg || seg.end_ms < m.start_ms) continue;
      const w = String(seg.text || "").split(/\s+/).filter(Boolean), nw = w.map(normW);
      for (let k = 0; k + key.length <= nw.length; k++) {
        if (!key.every((x, j) => nw[k + j] === x)) continue;
        const before = w.slice(0, k).join(" ").length + (k ? 1 : 0), all = Math.max(1, w.join(" ").length);
        const at = Math.round(seg.start_ms + ((seg.end_ms - seg.start_ms) * before) / all);
        return Math.max(m.start_ms, Math.min(at, (m.end_ms || at + 1) - 1000));
      }
    }
    return m.start_ms;
  };

  /* ---------- ranking: what you follow first, then the rest, procedure last ---------- */
  const PROC = /\b(?:bow (?:your|our) heads?|join me in prayer|let us pray|heavenly father|father god|grab your seats|(?:east|west|north|south) gallery|suspend (?:the rules|for the duration)|stand (?:in|at) recess|adjourn(?:ed)?|any (?:of the )?members? (?:have )?any (?:other )?questions|i'?ll recognize|completed all items)\b/i;
  /* procedure: prayer, gallery, recess, the chair's logistics, and the roll call machine ("Prepare the machine. Madam
     Clerk. Has everyone voted?", "Madam Secretary, please call the roll") */
  L.procedural = (m) => PROC.test((m && m.caption) || "") || L.rollCall(m);
  const following = (ref) => { const l = ref ? db(() => SG.db.followLevel(ref), null) : null; return l === "All" || l === "Major"; };
  L.following = following;
  L.reason = (m) => {
    const room = L.room(m);
    const sp = m.speaker || {};
    const bill = (m.bills || [])[0] || null;
    const proc = L.procedural(m);
    let r = null;
    for (const b of m.bills || []) if (!r && following(b)) r = { tier: 0, text: `You follow ${billLabel(b)}`, src: ids(b, m.bill_src, "demo:follows"), bill: b };
    if (!r && sp.id && following(sp.id)) r = { tier: 1, text: `You follow ${sp.title ? sp.title + " " : ""}${sp.last_name || sp.name}`, src: ids(sp.src || sp.id, "demo:follows") };
    if (!r) for (const c of room.committees) {
      if (r || !following(c.id)) continue;
      const t = `You follow ${c.short || c.name}`;
      r = words4(t) ? { tier: 2, text: t, src: ids(c.id, "demo:follows"), room: true } : { tier: 2, text: c.short || c.name, src: ids(c.id, "demo:follows"), room: true, roomOnly: true };
    }
    if (!r) r = { tier: 3, text: room.short, src: room.src, room: true, roomOnly: true };
    if (proc || (m.pointer && (m.kind === "procedure" || m.kind === "routine motion"))) r.tier = 4;
    r.billRef = bill;
    /* rule 3: follows are the viewer's setting (kind "setting"), so a follow reason carries no Demo chip */
    r.demo = (r.src || []).some((i) => (P()[i] || {}).kind === "demo");
    return r;
  };

  /* ---------- filters: chamber S | H | J and kind floor | committee; null is all ---------- */
  const FKEY = "watch_filters";
  L.filters = () => {
    const f = (SG.store && SG.store.get(FKEY, null)) || {};
    return { chamber: ["S", "H", "J"].includes(f.chamber) ? f.chamber : null, kind: ["floor", "committee"].includes(f.kind) ? f.kind : null };
  };
  L.setFilters = (f) => { if (SG.store) SG.store.set(FKEY, { chamber: f.chamber || null, kind: f.kind || null }); return L.filters(); };
  L.filterLabel = (f) => {
    const parts = [f.chamber ? L.CH[f.chamber] : "", f.kind === "floor" ? "Floor" : f.kind === "committee" ? "Committee" : ""].filter(Boolean);
    return parts.length ? parts.join(" · ") : "All moments";
  };
  L.match = (x, f) => (!f.chamber || x.room.chamber === f.chamber) && (!f.kind || x.room.kind === f.kind);

  /* ranked list. pin: a deep-linked moment held at the top; arrivals: moments that ended while the page was open.
     Following: what you track (the live bill in the live room, then the live bill anywhere, then the bills, people and
     committees you follow), newest first inside each; procedure never. All: every ended moment by score (L.score). */
  const rowOf = (m, now) => {
    const kind = L.kindOf(m);
    return { m, reason: L.reason(m), room: L.room(m), kind, pointer: !!m.pointer, score: L.score(m, now) };
  };
  L.list = (o = {}) => {
    const f = o.filters || L.filters();
    const flagged = L.flagged();
    const now = SG.clock.now();
    const clips = db(() => SG.db.moments({}), []).filter((m) => L.ok(m, flagged));
    const pts = L.pointers().filter((m) => SG.clock.isPast(m.ends_at));
    const all = o.scope === "all";
    // The channel needs rank and room only. Its All queue never displays follow reasons.
    const compact = all && o.compact && !f.kind && !f.chamber;
    const rooms = new Map();
    const rows = clips.concat(pts).map(m => {
      if (!compact) return rowOf(m, now);
      if (!rooms.has(m.hearing_id)) {
        const room = SG.say.of("room", m.hearing_id);
        rooms.set(m.hearing_id, { short: room?.text || m.hearing_title || "", src: room?.src || [m.hearing_ref] });
      }
      return { m, room: rooms.get(m.hearing_id), pointer: !!m.pointer, score: L.score(m, now) };
    });
    const lv = compact ? {} : db(() => SG.db.live(), {}) || {};
    const lb = lv.bill_live || null, lhid = lv.hearing && lv.hearing.hearing_id;
    const lead = (x) => {
      const m = x.m, t = x.reason.tier;
      const onBill = !!(lb && lb.bill_ref && (m.bills || []).includes(lb.bill_ref));
      const inRoom = !!(lhid && m.hearing_id === lhid);
      if (t === 4) return 6;
      if (onBill && inRoom) return 0;
      if (onBill) return 1;
      if (t <= 2) return 2;
      return inRoom ? 3 : 4;
    };
    if (!compact) rows.forEach((x) => { x.lead = lead(x); });
    const endMs = (x) => SG.time.ms(x.m.ends_at || x.m.at);
    if (all) rows.sort((a, b) => b.score - a.score || endMs(b) - endMs(a));
    else rows.sort((a, b) => a.lead - b.lead || endMs(b) - endMs(a));
    /* one row per turn: a clip that carries on the same speaker's turn in the same room (a pause of seconds) folds into the first */
    const turns = [];
    const seen = [];
    rows.forEach((x) => {
      const sid = (x.m.speaker || {}).id;
      const near = (p) => { const [e, l] = SG.time.ms(p.m.at) <= SG.time.ms(x.m.at) ? [p.m, x.m] : [x.m, p.m]; return SG.time.ms(l.at) - SG.time.ms(e.ends_at || e.at) <= 10000; };
      const same = !x.pointer && sid && seen.some((p) => p.m.hearing_id === x.m.hearing_id && (p.m.speaker || {}).id === sid &&
        near(p) && SG.time.clock(x.m.at) === SG.time.clock(p.m.at));
      if (!same || x.m.id === L.full(o.pin)) { turns.push(x); if (!x.pointer) seen.push(x); }
    });
    rows.length = 0;
    turns.forEach((x) => rows.push(x));
    const pin = o.pin ? (L.isPointer(o.pin) ? o.pin : L.full(o.pin)) : null;
    /* Following keeps only what you track; with nothing tracked it is empty (the page points to All) */
    if (!all) for (let i = rows.length - 1; i >= 0; i--) if (rows[i].lead > 2 && rows[i].m.id !== pin) rows.splice(i, 1);
    const arrivals = (o.arrivals || []).map((id) => (L.isPointer(id) ? id : L.full(id)));
    const head = [];
    if (pin) { const i = rows.findIndex((x) => x.m.id === pin); if (i >= 0) head.push(rows.splice(i, 1)[0]); }
    const fresh = [];
    arrivals.forEach((id) => { const i = rows.findIndex((x) => x.m.id === id); if (i >= 0) fresh.push(rows.splice(i, 1)[0]); });
    fresh.sort((a, b) => endMs(b) - endMs(a));
    const out = head.concat(fresh, rows);
    return out.filter((x, i) => (i === 0 && pin && x.m.id === pin) || L.match(x, f));
  };
  L.entry = (id) => {
    if (L.isPointer(id)) { const p = L.pointer(id); return p && SG.clock.isPast(p.ends_at) ? rowOf(p) : null; }
    const m = db(() => SG.db.moment(L.full(id)), null);
    return m && L.ok(m) ? rowOf(m) : null;
  };
  /* the live hearing at the clock's second: the floor that is in session now, opened where the clock is */
  L.liveHref = () => {
    const lv = db(() => SG.db.live(), {}) || {};
    const hid = lv.hearing && lv.hearing.hearing_id;
    if (!hid) return null;
    const h = hearingOf(hid) || lv.hearing;
    const t0 = h.t0 && h.t0.at ? SG.time.ms(h.t0.at) : null;
    const sec = t0 != null ? Math.max(0, Math.floor((SG.clock.now() - t0) / 1000)) : 0;
    return `${h.route || `#/hearing/${hid}`}?t=${sec}`;
  };
  L.liveName = () => { const lv = db(() => SG.db.live(), {}) || {}; return lv.hearing ? sayText("room", lv.hearing.hearing_id) || lv.hearing.short || "" : ""; };
  /* the live bill's turn in the live room that has not ended yet, while no moment on it has (Watch leads with the floor now) */
  L.liveNext = () => {
    const lv = db(() => SG.db.live(), {}) || {};
    const lb = lv.bill_live, hid = lv.hearing && lv.hearing.hearing_id;
    if (!lb || !lb.bill_ref || !hid) return null;
    const mine = db(() => SG.db.moments({ pastOnly: false }), []).filter((m) => L.ok(m) && m.hearing_id === hid && (m.bills || []).includes(lb.bill_ref));
    if (mine.some((m) => m.ends_at && SG.clock.isPast(m.ends_at))) return null;
    return mine.filter((m) => !(m.ends_at && SG.clock.isPast(m.ends_at))).sort((a, b) => SG.time.ms(a.at) - SG.time.ms(b.at))[0] || null;
  };
  L.notYet = (id) => {
    const full = L.full(id);
    const m = db(() => SG.db.moments({ pastOnly: false }), []).find((x) => x.id === full);
    if (!m || !L.ok(m) || (m.ends_at && SG.clock.isPast(m.ends_at))) return null;
    return m;
  };

  /* ---------- deep links ---------- */
  const num = (v) => (v == null || v === "" || isNaN(+v) ? null : +v);
  L.parse = (q = {}) => ({ id: q.m ? (L.isPointer(String(q.m)) ? String(q.m) : L.full(String(q.m))) : null, t: num(q.t), w: num(q.w) });
  L.startAt = (m, words, q = {}) => {
    const dur = m.dur_ms || 0;
    if (q.w != null && words && words[Math.floor(q.w)]) return words[Math.floor(q.w)].s;
    if (q.t != null && q.t >= 0) {
      let ms = q.t * 1000;
      if (dur && ms > dur + 1000 && m.cut_offset_ms != null) ms -= m.cut_offset_ms; /* hearing seconds */
      return Math.max(0, Math.min(ms, Math.max(0, dur - 600)));
    }
    return 0;
  };
  L.wordAt = (words, ms) => {
    let lo = 0, hi = (words || []).length - 1, at = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (words[mid].s <= ms) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    return at;
  };
  L.excerptWord = (m) => {
    const cap = L.words(m).map(normW);
    /* the card shows the hook (L.hookExcerpt), so the link starts at the hook's first word */
    const ex = String((m && (m.excerpt || m.caption) ? L.hookExcerpt(m) : "") || "").replace(/^\s*(?:\.\.\.|…)\s*/, "").split(/\s+/).filter(Boolean).slice(0, 4).map(normW).filter(Boolean);
    if (!ex.length) return 0;
    for (let i = 0; i + ex.length <= cap.length; i++) if (ex.every((w, k) => cap[i + k] === w)) return i;
    return 0;
  };
  L.link = (id, o = {}) => {
    /* a pointer opens in Watch (pinned first); its own "Full hearing" goes to the hearing at its second (m.route) */
    if (L.isPointer(id)) return L.pointer(id) ? `#/watch?m=${encodeURIComponent(id)}` : "#/watch";
    const s = L.short(id);
    if (!s) return "#/watch";
    let q = `#/watch?m=${encodeURIComponent(s)}`;
    if (o.excerpt) { const m = db(() => SG.db.moment(L.full(s)), null); const w = m ? L.excerptWord(m) : 0; if (w) q += `&w=${w}`; }
    else if (o.w != null) q += `&w=${Math.max(0, Math.floor(o.w))}`;
    if (o.t != null) q += `&t=${Math.max(0, Math.floor(o.t))}`;
    return q;
  };
  L.clipHref = (m) => (can("clips") ? `#/clip/${encodeURIComponent(L.short(m.id))}` : "");
  /* a pointer has no cut clip: it opens the Clip stage on the live record (core/clipapi.js), over its own span. base turns
     the hearing's milliseconds back into the time of day the pointer shows. Only where the clip service answers */
  L.momentTitle = (m, room = L.room(m)) => {
    const bill = (m.bills || [])[0];
    const sp = /^confirmed/.test(m.speaker_status || "") && m.speaker;
    return [bill ? billLabel(bill) : sp && (sp.display_name || sp.name), room.short,
      m.at && SG.time.clock(m.at)].filter(Boolean).join(" · ");
  };
  L.liveClipHref = (m) => {
    const C = SG.clipapi;
    if (!can("clips")) return "";
    if (!m || !m.hearing_id || m.start_ms == null || (!C || !C.available()) && !SG.lane.clip?.sampleAccount()) return "";
    const s = Math.max(0, Math.round(m.start_ms)), e = Math.round(m.end_ms != null ? m.end_ms : s + 60000);
    const at = m.at ? SG.time.ms(m.at) : NaN;
    const base = Number.isFinite(at) ? `&base=${Math.round(at - s)}` : "";
    return `#/clip/live/${encodeURIComponent(m.hearing_id)}?s=${s}&e=${Math.max(e, s + 1000)}${base}&back=${encodeURIComponent(location.hash || "#/watch")}`;
  };
  L.fullHref = (m, clipMs) => {
    const h = fullOf(m, clipMs);
    return h && allow(h) ? h : null;
  };
  const fullOf = (m, clipMs) => {
    if (m && m.pointer) return m.route;
    const base = L.room(m).route;
    if (!base) return null;
    const t = clipMs != null && m.cut_offset_ms != null ? (m.cut_offset_ms + clipMs) / 1000 : m.full_hearing && m.full_hearing.t_seconds != null ? m.full_hearing.t_seconds : m.start_ms / 1000;
    return `${base}?t=${Math.max(0, Math.floor(t))}`;
  };

  /* ---------- the Full hearings shelf: hearings that have started, by day, newest first ---------- */
  const clockParts = (t) => { const c = SG.time.clock(t); const k = c.match(/^(.*)\s(AM|PM)$/); return k ? [k[1], k[2]] : [c, ""]; };
  L.span = (a, b) => {
    const [x, xm] = clockParts(a), [y, ym] = clockParts(b);
    return xm === ym ? `${x} to ${y} ${ym}` : `${x} ${xm} to ${y} ${ym}`;
  };
  L.shelf = () => {
    const now = SG.clock.now();
    const hs = db(() => SG.db.hearings({}), []).filter((h) => h.started_at && SG.time.ms(h.started_at) <= now && (h.status === "live" || h.status === "done"));
    const frames = new Map();
    for (const p of FEED().pointers || []) {
      if (p.frame?.file && SG.clock.isPast(p.ends_at) && (!frames.has(p.hearing_id) || p.end_ms > frames.get(p.hearing_id).end_ms)) frames.set(p.hearing_id, p);
    }
    const days = new Map();
    hs.sort((a, b) => SG.time.ms(b.started_at) - SG.time.ms(a.started_at)).forEach((h) => {
      const hid = h.hearing_id || String(h.id).replace(/^hearing:/, "");
      const stills = db(() => SG.db.stills(hid), []).filter((s) => s && s.file && SG.clock.isPast(s.at)).sort((a, b) => SG.time.ms(a.at) - SG.time.ms(b.at));
      const still = stills.pop() || frames.get(hid)?.frame || ((h.chamber === "H" || h.chamber === "S") && !(h.committees || []).length ? db(() => SG.db.roomStill(h.chamber), null) : null);
      const live = h.status === "live" || !h.ended_at || !SG.clock.isPast(h.ended_at);
      const ymd = SG.time.ymd(SG.time.ms(h.started_at));
      if (!days.has(ymd)) days.set(ymd, { ymd, label: SG.time.date(h.started_at), src: [], items: [] });
      const d = days.get(ymd);
      d.src.push(h.id);
      d.items.push({
        id: h.id, hid, title: h.short || h.title, route: h.route || db(() => SG.db.route(h.id), null), live,
        /* rule 1: the record's own label ("8:57 to 10:27 AM", "Posted for 8:00 AM, ended 8:37 AM"), never a composed "about" */
        /* rule 15: a meeting ends after its last recorded action; the end (or "last action") comes from data, never from the video's end */
        when: h.when_label || (live ? (h.start_exact ? `Since ${SG.time.clock(h.started_at)}` : h.start_label || "") : (h.ended && h.ended.text) || ""),
        whenShort: live ? null : h.met_label || null,
        /* rule 25: under a day label, the short form ("Met until 8:37 AM", "Met 5:15 PM, last action 6:12 PM") */
        met: say("met", h, { short: true }),
        whenSrc: ids(h.when_src || h.src), shortSrc: ids(h.met_src || (h.ended && h.ended.src) || h.when_src || h.src), still, src: ids(h.id),
      });
    });
    return [...days.values()].map((d) => ({ ...d, src: ids(d.src) }));
  };

  /* ---------- markup ---------- */
  /* sound and mute are not in the shared sprite yet (shared_requests); same 24 grid and stroke as ui.icon */
  /* the shared set draws sound and mute; the aliases stay for callers outside this file */
  L.iconSound = () => ui.icon("sound");
  L.iconMute = () => ui.icon("mute");

  /* OWN-O74 (rule 23): words that begin inside a sentence open with the cut mark, never as if the speaker began there */
  const capLead = (m) => {
    const w0 = L.words(m)[0] || "";
    const cut = /^\s*(?:\.\.\.|…)/.test(String((m && m.excerpt) || "")) || /^[a-z]/.test(w0);
    return cut ? `<span class="watch-cut" data-ui aria-hidden="true">…</span>` : "";
  };
  const capMarkup = (m, said) => L.words(m).map((w, i) => `<span class="watch-w${i < said ? " is-said" : ""}">${esc(w)}</span>`).join(" ");
  const followBtn = (sp) => {
    if (!sp || !sp.id) return "";
    const on = following(sp.id);
    return ui.button(on ? "Following" : "Follow", {
      kind: "secondary", size: "s", icon: on ? "check" : "plus", cls: "watch-follow",
      aria: `${on ? "Following" : "Follow"} ${sp.display_name || sp.name}`,
      attrs: `data-watch-follow="${esc(sp.id)}" aria-pressed="${on}"`,
    });
  };
  L.followBtn = followBtn;
  const reasonRow = (m, r, o) => {
    /* every speaker block names the room (whoBlock), so a reason that is only the room's name is not said again up here */
    const reason = r && r.text && !r.roomOnly ? ui.reason(r.text, { src: r.src }) : "";
    const why = r && r.bill ? linkOr(db(() => SG.db.route(r.bill), "#/today"), ` class="watch-why"`, reason) : `<span class="watch-why">${reason}</span>`;
    const chipHref = r && r.billRef ? db(() => SG.db.route(r.billRef), null) : null;
    const chip = r && !r.bill && r.billRef ? ui.chip(billLabel(r.billRef), { href: allow(chipHref) ? chipHref : null, src: ids(r.billRef, m.bill_src) }) : "";
    const time = `<button class="watch-time" type="button" data-act="sources" data-ids="${esc(L.allSrc(m).join(" "))}" title="Sources">${say("moment-time", m, { cls: "sg-time", start: true }) || ui.time(m.at, { src: L.atSrc(m) })}</button>`;
    /* the viewer's follows are demo state: the phone card carries its own Demo mark, desktop leans on the page's */
    const flag = r && r.demo && o.layout !== "desk" && o.flag !== false ? ui.flag("demo") : "";
    /* rule 49, phone: the transcript end mark closes the meta line after the time ("9:12 AM · Uncorrected transcript"),
       one quiet no-wrap group like ui.quote's .sg-quote-end, so it wraps whole and never leaves a dot or a row of its own */
    const mark = o.layout !== "desk" && ui.machineLabel && fromSeg(m) ? ui.machineLabel({ field: true }) : "";
    const when = mark ? `<span class="watch-when">${time}<span class="watch-when-sep" aria-hidden="true">·</span>${mark}</span>` : time;
    return `<div class="watch-top">${why}${chip}${flag}${when}</div>`;
  };
  const fromSeg = (m) => !!m && ids(m.caption_src, m.excerpt_src, m.quote_line && m.quote_line.src).some((i) => /^seg:/.test(String(i)));
  const whoBlock = (m, r, room, layout) => {
    const sp = m.speaker || {};
    /* rule 49: the transcript end mark closes the meta line (seat · room · Uncorrected transcript), never a line of its own;
       on the phone it rides the time in the top row instead (reasonRow), clear of the narrow seat column */
    const mark = layout === "desk" && ui.machineLabel && fromSeg(m) ? ui.machineLabel({ lead: "sep" }) : "";
    const seatTxt = `<span${srcAttr(sp.src || sp.id)}>${esc(sp.district_label || sp.chamber_name || "")}</span>`;
    const roomA = linkOr(room.route || "#/hearings", tagOf(room.src), room.html);
    /* rule 58 (OWN-O79): on desktop the meta line takes ui.quote's no-wrap groups (.sg-quote-seat, .sg-quote-end): each
       separator rides the group after it and slides off the clipped left edge when that group starts a line, so
       "Senate District 15 ·" never ends a line */
    /* watch-deep: every speaker block names the room in one form ("Senate District 15 · Senate floor"), Rose's as Love's */
    const seat = layout === "desk"
      ? seatTxt + `<b class="sg-quote-end"><span class="sg-quote-at"><span class="sg-quote-sep" aria-hidden="true">·</span>${roomA}</span>${mark}</b>`
      : seatTxt + `<span aria-hidden="true">·</span><span class="watch-seat-end">${roomA}</span>`;
    return `<div class="watch-who">${ui.portrait(sp, { size: "m", alt: "" })}` +
      linkOr(sp.route || db(() => SG.db.route(sp.id), "#/today"), ` class="watch-name"${srcAttr(sp.src || sp.id)}`, esc(sp.display_name || sp.name || "")) +
      followBtn(sp) + `<span class="watch-seat${layout === "desk" ? " sg-quote-seat" : ""}">${seat}</span></div>`;
  };
  const roomFigure = (m, o, room) => {
    const pic = L.poster(m), slate = L.slate(m);
    /* FC4 (OWN-O51): a room frame is not known to show the speaker (it can show the dais or the witness table), so its alt
       names the room and time, as the hearing's stills and the committee page's cards do; the article's aria-label and the
       name link say who is speaking */
    const alt = pic.still ? pic.alt || room.short : `${room.short}, ${SG.time.date(m.at)}, ${SG.time.clock(m.at)}`;
    const full = L.fullHref(m);
    return `<figure class="watch-room${room.kind === "committee" ? " watch-room--cmte" : ""}" data-watch-room>` +
      `<img class="watch-poster" src="${esc(pic.file)}" alt="${esc(alt)}" decoding="async"${o.lazy ? ' loading="lazy"' : ""}${srcAttr(pic.src)}>` +
      L.videoTag(m.video, { slate, src: m.video_src }) +
      `<span class="watch-prog" aria-hidden="true"><i></i></span>` +
      `<button class="watch-play" type="button" data-watch-play aria-label="Play">${ui.icon("play")}</button>` +
      /* sound and Full hearing ride bottom right, clear of the broadcast nameplate at bottom left */
      `<span class="watch-ctl"><button class="watch-sound" type="button" data-watch-sound aria-pressed="false" aria-label="Sound"><span class="watch-off">${ui.icon("mute")}</span><span class="watch-on">${ui.icon("sound")}</span></button>` +
      (o.layout !== "desk" && full ? `<a class="watch-full" href="${esc(full)}" data-watch-full data-ui>${ui.icon("hearings")}<span>Full hearing</span></a>` : "") +
      `</span></figure>`;
  };
  /* the room's video element: muted and inline (iOS plays inline only with playsinline), nothing fetched until it is
     the moment in view. off/end (ms into the file) mark a passage inside a longer recording */
  L.videoTag = (file, o = {}) => `<video class="watch-video" data-file="${esc(file)}"${o.slate ? ` data-slate="${o.slate}"` : ""}` +
    `${o.off ? ` data-off="${Math.max(0, Math.round(o.off))}"` : ""}${o.end ? ` data-end="${Math.round(o.end)}"` : ""}` +
    ` muted playsinline webkit-playsinline preload="none" aria-hidden="true" tabindex="-1"${srcAttr(o.src)}></video>`;
  const ambient = (still, lazy) => (still && still.file
    ? `<div class="watch-amb" aria-hidden="true"><img src="${esc(still.file)}" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}></div>` : "");

  ui.watchStage = (m, o = {}) => {
    if (!m) return "";
    const layout = o.layout === "desk" ? "desk" : "phone";
    if (o.notYet) return notYetStage(m, o, layout);
    if (m.pointer) return pointerStage(m, o, layout);
    const r = o.reason || L.reason(m);
    const room = o.room || L.room(m);
    const sp = m.speaker || {};
    const n = L.words(m).length;
    const said = o.word != null ? Math.max(0, Math.min(n, Math.floor(o.word))) : o.static ? n : 0;
    const cls = layout === "desk" ? "watch-stage" : "watch-slot sg-field sg-field--photo";
    const big = layout === "desk" ? undefined : "lg";
    const acts = (L.clipHref(m) ? ui.button("Clip this moment", { kind: "clip", size: big, icon: "clip", href: L.clipHref(m), cls: "watch-clip" }) : "") +
      (layout === "desk" && L.fullHref(m) ? ui.button("Full hearing", { kind: "secondary", icon: "hearings", href: L.fullHref(m), attrs: "data-watch-full" }) : "") +
      ui.moreBtn(m.id, { kind: "secondary", size: big, follow: sp.id || undefined });
    const scope = r && r.demo && layout === "phone" && o.flag !== false ? " data-mark-scope" : "";
    return `<article class="${cls}${o.static ? " is-static" : ""}${o.arriving ? " is-arriving" : ""}" data-item data-ref="${esc(m.id)}" data-watch-id="${esc(L.short(m.id))}"${scope}` +
      ` aria-label="${esc(`${sp.display_name || sp.name || ""}, ${room.short}`)}">` +
      (layout === "phone" ? ambient(o.still || L.still(m), o.lazy) : "") +
      `<div class="watch-in">${o.bar || ""}${roomFigure(m, { layout, lazy: o.lazy }, room)}` +
      `<div class="watch-body">${reasonRow(m, r, { ...o, layout })}` +
      `<blockquote class="watch-cap" data-quote${srcAttr(m.id, m.caption_src, m.timing_src, m.speaker_src)}><p class="watch-cap-in">${capLead(m)}${capMarkup(m, said)}</p></blockquote>` +
      whoBlock(m, r, room, layout) +
      `<div class="watch-act">${acts}</div></div></div></article>`;
  };
  /* a pointer moment: the room's latest real frame at or before the passage ends (never a portrait: no speaker is
     named), the kind and the bill, the verbatim transcript words, and a quiet Full hearing that opens the hearing at
     the passage's first second. No clip, so no play, no sound and no progress */
  L.pointerStill = (m) => {
    /* Present: the pointer's own frame of the recording (what the camera showed while the words were said) */
    if (m && m.frame && m.frame.file) return { file: m.frame.file, alt: "", src: ids(m.frame.src), pos: m.frame.pos || "50% 30%", own: true };
    const room = L.room(m);
    return L.still(m) || (room.kind === "floor" ? db(() => SG.db.roomStill(room.chamber), null) : null) || db(() => SG.db.hearingStill(m.hearing_id), null);
  };
  L.pointerSrc = (m) => ids(m.id, m.caption_src, m.bill_src, `derived:t0-${String(m.hearing_id).slice(0, 8)}`);
  /* ---------- Speaker ID's guess on a pointer, and the viewer's answer (phone; the desk has its own layout) ----------
     m.voice is the Speaker ID name of the passage's first turn: a guess no person has confirmed. Watch says so in
     words ("We think this is ...") and asks. The answer is kept on this device (SG.store "speaker_answers", the key
     the desk uses too); nothing is sent anywhere yet. */
  const AKEY = "speaker_answers";
  L.answers = () => (SG.store && SG.store.get(AKEY, null)) || {};
  L.setAnswer = (id, a) => { const all = L.answers(); if (a) all[id] = a; else delete all[id]; if (SG.store) SG.store.set(AKEY, all); };
  /* what the reader sees after answering: where the answer is now */
  L.answerNote = (a) => {
    if (!a) return "";
    if (a.sent) return ({ accepted: "Accepted by our team", not_accepted: "Not accepted" })[a.sent.status] || "Sent for review";
    return a.note || "";
  };
  /* the answer can still go to review: it names someone, it has not been sent, and review is open to this page */
  L.canSend = (a) => !!(a && !a.sent && !a.blocked && (a.state === "yes" || a.state === "other") && SG.auth && SG.auth.available());
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  /* send the answer to the Speaker ID review queue as the signed-in reader's proposal (core/auth.js). o.signIn opens
     the sign-in page; without it nothing is asked and a reader who is not signed in keeps the device copy only.
     The answer names one passage of one hearing; staff accept it before anyone else sees it */
  L.sendAnswer = async (m, o, done) => {
    const A = SG.auth, a = L.answers()[m.id], v = m.voice || {};
    if (!A || !L.canSend(a) || v.seg == null) return;
    const name = a.state === "other" ? a.name : v.name, leg = a.state === "other" ? a.leg : v.leg;
    if (!name) return;
    let r = null, note = null;
    try {
      if (o && o.signIn) await A.signIn(); else if (!(await A.ready())) return;
      r = await A.propose({ hearing_id: m.hearing_id, segments: [v.seg], scope: "segment", name, legislator_id: leg && UUID.test(leg) ? leg : null });
    } catch (e) { note = "Could not send."; }
    const cur = L.answers()[m.id];
    const same = cur && cur.state === a.state && (cur.name || null) === (a.name || null);
    if (r && (r.status === 201 || r.status === 202) && r.body && r.body.id) {
      if (!same) { try { await A.withdraw(r.body.id); } catch (e) { /* the queue keeps a tip nobody stands behind; staff reject it */ } return; }
      cur.sent = { id: r.body.id, status: r.body.status || "pending" }; delete cur.note;
    } else if (!same) return;
    else if (r && r.status === 403) { cur.blocked = true; cur.note = "Review is open to firm accounts."; }
    else if (r && r.status === 429) cur.note = "Daily limit reached.";
    else if (r && r.status === 401) cur.note = null;
    else cur.note = note || "Could not send.";
    if (cur.note == null) delete cur.note;
    L.setAnswer(m.id, cur);
    if (done) done();
  };
  /* Undo: the device copy goes, and so does the proposal if one was sent and is still waiting */
  L.clearAnswer = (m) => {
    const a = L.answers()[m.id];
    L.setAnswer(m.id, null);
    if (a && a.sent && a.sent.id && a.sent.status !== "accepted" && SG.auth) SG.auth.withdraw(a.sent.id).catch(() => {});
  };
  /* a signed-in reader's sent answers for this hearing, as the queue has them now (Accepted, Not accepted) */
  const SYNCED = new Map();
  L.syncAnswers = async (hid, done) => {
    const A = SG.auth, now = Date.now();
    if (!A || !A.available() || (SYNCED.get(hid) || 0) > now - 60000) return;
    const all = L.answers();
    const mine = Object.keys(all).filter((id) => all[id] && all[id].sent && id.indexOf(String(hid).slice(0, 8)) >= 0);
    if (!mine.length) return;
    SYNCED.set(hid, now);
    try {
      if (!(await A.ready())) return;
      const r = await A.proposals(hid);
      const by = new Map(((r.body && r.body.proposals) || []).map((p) => [p.id, p.status]));
      let changed = false;
      mine.forEach((id) => { const a = L.answers()[id], st = a && a.sent && by.get(a.sent.id); if (st && st !== a.sent.status) { a.sent.status = st; L.setAnswer(id, a); changed = true; } });
      if (changed && done) done();
    } catch (e) { /* the device copy stands */ }
  };
  L.heardIn = (hid) => {
    const n = new Map();
    ((db(() => SG.db.transcript(hid), null) || {}).segments || []).forEach((sg) => {
      if (!sg.voice || !sg.voice.name) return;
      const k = sg.voice.name, x = n.get(k) || { name: k, leg: (sg.voice.speaker || {}).id || null, n: 0 };
      x.n += 1; n.set(k, x);
    });
    return [...n.values()].sort((a, b) => b.n - a.n);
  };
  L.guessHTML = (m, room) => {
    const v = m.voice;
    if (!v || !v.name) return "";
    const prov = window.__PROV__ || {};
    const a = L.answers()[m.id] || null;
    const name = a && a.name ? a.name : v.name;
    const leg = a && a.name ? a.leg || null : v.leg || null;
    const sp = leg ? db(() => SG.db.person(leg), null) : null;
    const shown = (sp && (sp.display_name || sp.name)) || name;
    const src = ids(m.id, `speakerid:${m.hearing_id}`, leg ? `leg:${leg}` : null).filter((i) => prov[i]);
    const roomA = linkOr(room.route || "#/hearings", tagOf(room.src), room.html || esc(room.short));
    const undo = (L.canSend(a) ? ui.button("Sign in to send", { kind: "secondary", size: "s", attrs: `data-watch-ans="signin"` }) : "") +
      (a && a.sent && a.sent.status === "accepted" ? "" : ui.button("Undo", { kind: "quiet", size: "s", attrs: `data-watch-ans="undo"` }));
    if (a && a.state === "no") {
      const opts = L.heardIn(m.hearing_id).filter((x) => x.name !== v.name).map((x) => `<option value="${esc(x.name)}" data-leg="${esc(x.leg || "")}">${esc(x.name)}</option>`).join("");
      return `<div class="watch-who watch-who--room watch-guess" data-watch-guess><span class="watch-name" data-ui>Who is speaking?</span>` +
        `<span class="watch-seat">${roomA}</span>` +
        `<span class="watch-guess-acts"><select class="watch-guess-sel" data-watch-ans-pick aria-label="Who is speaking?"><option value="">Pick a name heard in this meeting</option>${opts}</select>${undo}</span></div>`;
    }
    const lead = a && a.state === "yes" ? "You confirmed" : a && a.state === "other" ? "You said this is" : "We think this is";
    const acts = a ? undo : ui.button("Confirm", { kind: "secondary", size: "s", icon: "check", attrs: `data-watch-ans="yes"` }) +
      ui.button("Someone else", { kind: "quiet", size: "s", attrs: `data-watch-ans="no"` });
    return `<div class="watch-who watch-who--room watch-guess" data-watch-guess>` +
      `<span class="watch-guess-n"><span class="watch-guess-lead" data-ui>${lead}</span> <span class="watch-name"${srcAttr(...src)}>${esc(shown)}</span></span>` +
      `<span class="watch-seat">${roomA}${a ? (L.answerNote(a) ? `<span aria-hidden="true">·</span><span data-ui>${esc(L.answerNote(a))}</span>` : "") : `<span aria-hidden="true">·</span><span class="sg-machine" data-ui>Speaker ID</span>`}</span>` +
      `<span class="watch-guess-acts">${acts}</span></div>`;
  };
  const pointerStage = (m, o, layout) => {
    const room = o.room || L.room(m);
    const still = o.still || L.pointerStill(m);
    const kl = L.kindLabel(L.kindOf(m));
    const bill = (m.bills || [])[0] || null;
    const billHref = bill ? db(() => SG.db.route(bill), null) : null;
    const chip = bill ? ui.chip(billLabel(bill), { href: allow(billHref) ? billHref : null, src: ids(bill, m.bill_src) }) : "";
    const full = allow(m.route) ? m.route : "";
    const time = `<button class="watch-time" type="button" data-act="sources" data-ids="${esc(L.pointerSrc(m).join(" "))}" title="Sources">${ui.time(m.at, { src: ids(m.id, `derived:t0-${String(m.hearing_id).slice(0, 8)}`) })}</button>`;
    const mark = ui.machineLabel ? ui.machineLabel(layout === "desk" ? { lead: "sep" } : { field: true }) : "";
    const playable = !!L.fullVideo(m);
    const cls = (layout === "desk" ? "watch-stage watch-stage--pt" : "watch-slot watch-slot--pt sg-field sg-field--photo") + (playable && !o.static ? "" : " is-static") + (o.arriving ? " is-arriving" : "");
    const big = layout === "desk" ? undefined : "lg";
    const alt = `${room.short}, ${SG.time.date(m.at)}, ${SG.time.clock(m.at)}`;
    const pic = still && still.file ? `<img class="watch-poster" src="${esc(still.file)}" alt="${esc(alt)}" decoding="async"${o.lazy ? ' loading="lazy"' : ""}${srcAttr(still.src)}>` : "";
    const fv = L.fullVideo(m);
    /* with the recording, the room plays the passage in place (poster, video, play, sound); without it, it opens the hearing */
    const roomEl = fv
      ? `<figure class="watch-room watch-room--pt${room.kind === "committee" ? " watch-room--cmte" : ""}" data-watch-room>${pic}` +
        L.videoTag(fv.url, { off: m.start_ms, end: m.end_ms, src: fv.src }) +
        `<span class="watch-prog" aria-hidden="true"><i></i></span>` +
        `<button class="watch-play" type="button" data-watch-play aria-label="Play">${ui.icon("play")}</button>` +
        `<span class="watch-ctl"><button class="watch-sound" type="button" data-watch-sound aria-pressed="false" aria-label="Sound"><span class="watch-off">${ui.icon("mute")}</span><span class="watch-on">${ui.icon("sound")}</span></button>` +
        /* Tal, Nov 11: on the phone Full hearing rides the video beside the sound, as on a clip, so the card fits the screen */
        (layout !== "desk" && full ? `<a class="watch-full" href="${esc(full)}" data-watch-full data-ui>${ui.icon("hearings")}<span>Full hearing</span></a>` : "") + `</span></figure>`
      : full ? `<a class="watch-room watch-room--pt${room.kind === "committee" ? " watch-room--cmte" : ""}" href="${esc(full)}" data-watch-full data-ui aria-label="${esc(`Full hearing, ${room.short} at ${SG.time.clock(m.at)}`)}">${pic}</a>`
      : `<span class="watch-room watch-room--pt${room.kind === "committee" ? " watch-room--cmte" : ""}" data-ui>${pic}</span>`;
    /* phone: a scrubber under the room, where the passage is and how long it runs (the desk adds its own) */
    const durMs = m.end_ms != null && m.start_ms != null ? m.end_ms - m.start_ms : m.dur_ms || 0;
    const scrub = layout === "phone" && fv && durMs > 0
      ? `<div class="watch-scrub" data-ui><span class="watch-scrub-t" data-watch-pos>0:00</span>` +
        `<input class="watch-scrub-r" type="range" min="0" max="${Math.round(durMs)}" step="250" value="0" data-watch-scrub aria-label="Position in this moment">` +
        `<span class="watch-scrub-t" data-watch-dur>${esc(SG.time.mmss(durMs))}</span></div>` : "";
    return `<article class="${cls}" data-item data-ref="${esc(m.id)}" data-watch-id="${esc(m.id)}" data-watch-pt aria-label="${esc(`${kl}, ${room.short}`)}">` +
      (layout === "phone" ? ambient(still, o.lazy) : "") +
      `<div class="watch-in">${o.bar || ""}${roomEl}${scrub}` +
      `<div class="watch-body"><div class="watch-top"><span class="watch-kind"${srcAttr(m.id)}>${esc(kl)}</span>${chip}<span class="watch-when">${time}</span></div>` +
      `<div class="watch-cap watch-cap--pt"${srcAttr(m.id, m.caption_src)}><p class="watch-cap-in" data-verbatim>${capLead(m)}${esc(m.caption)}</p></div>` +
      (layout === "phone" && L.guessHTML(m, room) ||
      `<div class="watch-who watch-who--room">${linkOr(room.route || "#/hearings", ` class="watch-name"${tagOf(room.src)}`, room.html)}` +
      `<span class="watch-seat">${bill ? `<span${srcAttr(bill, m.bill_src)}>${esc(billLabel(bill))}</span><span aria-hidden="true">·</span>` : ""}<span class="watch-seat-end">${mark}</span></span></div>`) +
      /* Clip this moment stays on both layouts. The desk keeps Full hearing under the passage; a phone card with no
         recording keeps a small one there (its room opens the hearing too). With a recording, the phone's rides the video */
      (L.liveClipHref(m) || (full && (layout === "desk" || !fv))
        ? `<div class="watch-act">${L.liveClipHref(m) ? ui.button("Clip this moment", { kind: "clip", size: big, icon: "clip", href: L.liveClipHref(m), cls: "watch-clip" }) : ""}` +
          `${full && (layout === "desk" || !fv) ? ui.button("Full hearing", { kind: "quiet", size: layout === "desk" ? big : "s", icon: "hearings", href: full, cls: "watch-pt-full", attrs: "data-watch-full" }) : ""}</div>`
        : "") +
      `</div></div></article>`;
  };
  const notYetStage = (m, o, layout) => {
    const room = o.room || L.room(m);
    /* the room at the clock minute: the floor's latest real frame (or this meeting's), with its own caption and time */
    const still = o.still || db(() => SG.db.hearingStill(m.hearing_id), null) || db(() => (room.kind === "floor" ? SG.db.roomStill(room.chamber) : null), null);
    const lb = o.live ? (db(() => SG.db.live(), {}) || {}).bill_live : null;
    const started = SG.clock.isPast(m.at);
    const nb = (t) => String(t).replace(/ (AM|PM)\b/g, "\u00a0$1");
    const head = lb && lb.bill ? { text: `${lb.bill} is up.`, src: ids(lb.src, lb.bill_ref) } : null;
    /* to the second: at 9:12 the moment that starts at 9:12:07 has not started (OWN-E29) */
    const line = lb && lb.since ? `${String(lb.text || "On the floor").replace(/\s+now$/i, "")} since ${nb(SG.time.clock(lb.since))}`
      : started ? "This moment is still under way." : `This moment starts at ${nb(L.clockS(m.at))}.`;
    const lineSrc = lb && lb.since ? ids(lb.src) : L.atSrc(m);
    /* live, the line under the still names the room and the minute ("On the Senate floor since 9:11 AM"), so the still
       carries no caption; before the moment the caption names the room and the frame's minute, and no chip repeats it */
    const cap = still && still.caption && !lb ? `<span class="sg-photo-cap sg-still-cap"${srcAttr(still.src)}>${esc(nb(still.caption))}</span>` : "";
    const board = still && (still.shows === "board" || /^board/.test(still.kind || ""));
    const capRoom = !!cap && !!room.short && String(still.caption).toLowerCase().startsWith(String(room.short).toLowerCase());
    const cls = layout === "desk" ? "watch-stage watch-stage--notyet" : "watch-slot watch-slot--notyet sg-field sg-field--photo";
    return `<article class="${cls}" data-item data-watch-id="${esc(L.short(m.id))}" data-watch-notyet aria-label="${esc(head ? head.text : "Not yet")}">` +
      (layout === "phone" ? ambient(still) : "") +
      `<div class="watch-in">${o.bar || ""}<figure class="watch-room${board ? " watch-room--board" : ""}${lb ? " is-now" : ""}">${still ? `<img class="watch-poster" src="${esc(still.file)}" alt="${esc(still.alt || "")}" decoding="async"${srcAttr(still.src)}>` : ""}${cap}</figure>` +
      /* live, the line names the room ("On the Senate floor since 9:11 AM"), so the kind chip would say it twice */
      /* the still's caption already names the room ("Senate floor · 9:11 AM"): the chip would say it a second time */
      `<div class="watch-body watch-ny">${lb || capRoom ? "" : `<div class="watch-top">${ui.kind(room.short, { src: room.src })}</div>`}` +
      (head ? `<h2 class="watch-ny-h"${srcAttr(head.src)}>${esc(head.text)}</h2>` : `<h2 class="watch-ny-h" data-ui>Not yet.</h2>`) +
      `<p class="watch-ny-p"${tagOf(lineSrc)}>${esc(line)}</p>` +
      `<div class="watch-act">${liveActs(m, !lb && !started, layout)}</div>` +
      (layout === "phone" ? upNextBand(o.next) : "") +
      `</div></div></article>`;
  };
  /* "Watch live" opens the live hearing at the clock's second (L.liveHref; the tick keeps the href on the clock). With
     nothing live there is no button: the moment opens here when it is on the record */
  const liveActs = (m, before, layout) => {
    const href = allow(L.liveHref()) ? L.liveHref() : null;
    if (!href) return "";
    return ui.button("Watch live", { kind: "spruce", size: "lg", live: true, href, cls: "watch-live", attrs: "data-watch-live" });
  };
  /* rule 48 (OWN-O10): on the phone the room's empty band under the button holds the first Up next rows, the same rows the
     desktop rail lists (a row opens that moment); rows that do not fit leave whole, never cut in half */
  const upNextBand = (list) => {
    const rows = (list || []).map((x) => L.nextRow(x)).join("");
    return rows ? `<section class="watch-band" data-theme="dark" aria-label="Up next"><h3 class="watch-band-h" data-ui>Up next</h3>` +
      `<ol class="sg-next watch-next watch-band-l">${rows}</ol></section>` : "";
  };

  /* Rail thumbnail. The row prints the speaker's name, and a room frame is not known to show that speaker
     (FC3, OWN-O51: 80bcc764-261329's frame at 1.0 s is the dais, not Rep. Rose), so a row with a known speaker shows
     their public portrait; the clip's own frame only when the record has no portrait. */
  L.railThumb = (m) => {
    if (m && m.pointer) { const s = L.pointerStill(m); return { file: s && s.file, src: s && s.src, crop: s && s.own ? 0 : "room", pos: s && s.own ? s.pos : "50% 0" }; }
    const sp = (m && m.speaker) || {};
    const p = sp.id ? db(() => SG.db.portrait(sp, "thumb"), null) : null;
    if (p && p.file) return { file: p.file, src: p.src || sp.src, crop: 0, pos: "50% 24%" };
    const pic = L.poster(m);
    return { file: pic.file, src: pic.src, crop: "room", pos: "50% 0" }; /* the broadcast lower third sits under the fold */
  };

  /* SG.lane.watch.thumb(row | m): {still, caption, label, href} for a card, plus the rail fields {file, src, crop, pos}
     so it passes straight to ui.still. A clip: the speaker's public portrait for the rail, the clip's own frame as still,
     the speaker's name as label. A pointer: the room's real frame, the kind and room as label, the hearing at its second */
  L.thumb = (a) => {
    const m = a && a.m ? a.m : a;
    if (!m) return null;
    const rail = L.railThumb(m);
    const room = L.room(m);
    if (m.pointer) {
      const s = L.pointerStill(m);
      return { ...rail, still: s ? { file: s.file, alt: s.alt || "", src: s.src, ...(s.own ? { crop: 0, pos: s.pos } : {}) } : null, caption: m.caption,
        label: [L.kindLabel(L.kindOf(m)), room.short].filter(Boolean).join(" · "), href: L.link(m.id) };
    }
    const pic = L.poster(m), sp = m.speaker || {};
    return { ...rail, still: pic && pic.file ? { file: pic.file, alt: "", src: pic.src } : null, caption: m.caption,
      label: sp.display_name || sp.name || room.short, href: L.link(m.id) };
  };

  /* two moments from one speaker in the same minute read as one row twice: those rows carry the second */
  /* rule 6: lists keep minute precision ("Tue 9:12 AM"); seconds live in transcripts only */
  L.nextWhen = (m) => SG.time.when(m.at);
  /* Up next (desktop rail): the shared next-list rows, one moment each */
  L.nextRow = (x, o = {}) => {
    const m = x.m, sp = m.speaker || {}, room = x.room || L.room(m), th = L.railThumb(m);
    const bill = (m.bills || [])[0];
    const sub =`${bill ? `<span${srcAttr(bill, m.bill_src)}>${esc(billLabel(bill))}</span><span aria-hidden="true"> · </span>` : ""}<span${tagOf(room.src)}>${room.html}</span>`;
    return `<li class="sg-next-i watch-next-i${o.fresh ? " is-soon" : ""}${o.current ? " is-cur" : ""}" data-watch-go="${esc(L.short(m.id))}" data-ref="${esc(m.id)}">` +
      `<a class="sg-next-t" href="${esc(L.link(m.id))}"${o.current ? ' aria-current="true"' : ""}><span class="sg-next-when">${m.pointer ? `<span${tagOf(ids(m.id))}>${esc(L.nextWhen(m))}</span>` : say("moment-time", m, { start: true }) || `<span${tagOf(L.atSrc(m))}>${esc(L.nextWhen(m))}</span>`}</span>` +
      (m.pointer ? `<span class="sg-next-what"${srcAttr(m.id)}>${esc(L.kindLabel(L.kindOf(m)))}</span>` : `<span class="sg-next-what"${srcAttr(sp.src || sp.id)}>${esc(sp.display_name || sp.name || "")}</span>`) +
      `<span class="sg-next-sub">${sub}</span></a>` +
      `${ui.still(th, { crop: th.crop, pos: th.pos, cls: "sg-next-th", alt: "", lazy: true })}</li>`;
  };
  ui.watchNext = (list = [], o = {}) => {
    const fresh = new Set((o.isNew || []).map(L.full));
    const rows = list.map((x) => L.nextRow(x, { fresh: fresh.has(x.m.id) })).join("");
    /* no method sentence (critic r4): the rows carry their own order */
    const body = `<ol class="sg-next watch-next">${rows}</ol>`;
    const end = `<p class="watch-next-end" data-ui>${rows ? "That's every moment so far." : o.filtered ? "No moments match." : "Nothing after this one yet."}</p>`;
    return ui.panel({ title: o.title || "Up next", cls: "watch-panel watch-upnext", body: (o.filters || "") + body + end });
  };

  /* Full hearings: stills by day. Grid on the phone (after the caught-up card), next-list rows in the rail */
  ui.watchShelf = (groups = [], o = {}) => {
    /* the Full hearings shelf opens hearing pages only */
    if (!can("hearings")) return "";
    const rail = o.layout === "rail";
    const img = (it) => (it.still && it.still.file
      ? `<img src="${esc(it.still.file)}" alt="${esc(it.still.alt || "")}" decoding="async" loading="lazy"${srcAttr(it.still.src)}>` : ui.icon("hearings"));
    const media = (it, tag, cls, extra = "") => `<${tag} class="${cls} ${it.still && it.still.file ? "sg-photo" : "sg-field sg-field--ink"}" style="--crop:${it.still && it.still.file ? "var(--crop-room);--pos:50% 0" : "0"}"${extra}>${img(it)}</${tag}>`;
    /* the rail row is tight: the record's short label ("met until 8:37 AM", "last action 10:31 AM") */
    const when = (it) => (it.met ? `<span class="${rail ? "sg-next-when" : "watch-hc-when"}">${rail && it.live ? ui.dot() : ""}${it.met}</span>` : rail && it.whenShort
      ? `<span class="sg-next-when"${tagOf(it.shortSrc)}>${esc(it.whenShort)}</span>`
      : `<span class="${rail ? "sg-next-when" : "watch-hc-when"}"${tagOf(it.whenSrc)}>${rail && it.live ? ui.dot() : ""}${esc(it.when)}</span>`);
    const card = (it) => `<li><a class="watch-hc${it.live ? " is-live" : ""}" href="${esc(it.route || "#/hearings")}">${media(it, "span", "watch-hc-still")}` +
      `<span class="watch-hc-t"${tagOf(it.src)}>${it.live ? ui.dot() : ""}${esc(it.title).replace(/ &amp; /g, " &amp; ").replace(/ (\S+)$/, " $1")}</span>${when(it)}</a></li>`;
    const row = (it) => `<li class="sg-next-i watch-hrow${it.live ? " is-live" : ""}">` +
      `<a class="sg-next-t" href="${esc(it.route || "#/hearings")}">${when(it)}<span class="sg-next-what"${tagOf(it.src)}>${esc(it.title)}</span></a>` +
      media(it, "a", "sg-next-th", ` href="${esc(it.route || "#/hearings")}" tabindex="-1" aria-hidden="true"`) + `</li>`;
    const days = groups.map((d) => `<div class="watch-day"><h3 class="watch-day-h"${tagOf(d.src)}>${esc(d.label)}</h3>` +
      (rail ? `<ol class="sg-next watch-shelf-l">${d.items.map(row).join("")}</ol>` : `<ul class="watch-shelf-l">${d.items.map(card).join("")}</ul>`) + `</div>`).join("");
    const body = days || ui.empty({ icon: "hearings", title: "No hearings yet" });
    if (rail) return ui.panel({ title: "Full hearings", cls: "watch-panel watch-shelf watch-shelf--rail", link: { label: "All", href: "#/hearings" }, body });
    return `<section class="watch-shelf watch-shelf--grid sg-field sg-field--ink" aria-label="Full hearings"><h2 class="watch-shelf-h" data-ui>Full hearings</h2>${body}</section>`;
  };

  /* ---------- the master component sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const phone = (html, ctx) => {
      const own = !(ctx && ctx.frame === "phone");
      const box = own ? "width:min(100%,var(--kit-phone));height:var(--frame-phone);border-radius:var(--r-hero);box-shadow:var(--shadow-lift)" : "width:100%;height:100%;min-height:var(--frame-phone)";
      return `<div style="position:relative;${box};overflow:hidden;contain:paint;background:var(--field-photo)"><div style="position:absolute;inset:0;container-type:size">${html}</div></div>`;
    };
    const desk = (html, ctx) => (ctx && ctx.frame === "desktop" ? html : `<div style="width:100%;max-width:var(--page-max)">${html}</div>`);
    const narrow = (html, w = "var(--rail-w)") => `<div style="width:min(100%,${w})">${html}</div>`;
    const none = (what) => ui.empty({ icon: "x", title: `${what} is not in the data`, body: "This specimen needs the bundle." });
    const entry = (id) => L.entry(id);
    [
      { id: "watch-stage-phone", group: "Blocks", name: "Watch moment, phone", helper: "SG.ui.watchStage(m, {layout: 'phone', reason, still, word})",
        variants: ["room video at its own aspect", "caption word by word", "reason, time opens Sources", "speaker, follow", "clip this moment"], frame: "phone", panes: "one",
        demo: (host, ctx) => { const x = entry("moment:c82dcf93-1170320"); return x ? phone(`<div class="watch watch--phone watch--kit">${ui.watchStage(x.m, { reason: x.reason, room: x.room, word: 24 })}</div>`, ctx) : none("The Eaves moment"); } },
      { id: "watch-stage-desk", group: "Blocks", name: "Watch moment, desktop", helper: "SG.ui.watchStage(m, {layout: 'desk'})",
        variants: ["16:9 room video on paper", "caption under the video", "full hearing at this point"], frame: "desktop",
        demo: (host, ctx) => { const x = entry("moment:80bcc764-577340"); return x ? desk(`<div class="watch watch--desk watch--kit">${ui.watchStage(x.m, { layout: "desk", reason: x.reason, room: x.room, word: 30 })}</div>`, ctx) : none("The Rose moment"); } },
      { id: "watch-stage-notyet", group: "Blocks", name: "Watch moment, not yet", helper: "SG.ui.watchStage(m, {notYet: true})",
        variants: ["named moment that has not ended", "start time, no speaker, no words", "opens when it is on the record"], frame: "phone", panes: "one",
        demo: (host, ctx) => {
          const m = db(() => SG.db.moments({ pastOnly: false }), []).find((x) => x.id === "moment:a7a8e837-949760");
          if (!m) return none("The Love moment");
          return SG.clock.isPast(m.ends_at) ? ui.empty({ icon: "check", title: "This moment has ended", body: "It is on the record now." }) : phone(`<div class="watch watch--phone watch--kit">${ui.watchStage(m, { notYet: true })}</div>`, ctx);
        } },
      { id: "watch-next", group: "Blocks", name: "Up next", helper: "SG.ui.watchNext(list, {isNew})", variants: ["ranked moments", "new arrival in brass", "caught up line"],
        demo: () => { const l = L.list({ filters: {} }); return l.length ? narrow(ui.watchNext(l.slice(1, 5), { isNew: [l[1].m.id] })) : none("Moments"); } },
      { id: "watch-shelf", group: "Blocks", name: "Full hearings shelf", helper: "SG.ui.watchShelf(groups, {layout: 'grid' | 'rail'})", variants: ["stills by day", "live since", "rail rows"],
        demo: () => { const g = L.shelf(); return `<div class="watch watch--kit" style="display:grid;gap:var(--s-5);grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));align-items:start;width:100%">` +
          `${narrow(ui.watchShelf(g.slice(0, 2), { layout: "grid" }), "390px")}${narrow(ui.watchShelf(g.slice(0, 2), { layout: "rail" }))}</div>`; } },
    ].forEach((e) => kit.add(e));
  }
})();
