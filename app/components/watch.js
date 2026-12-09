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
  /* W106H: the moment's own still from the recording, cut by the media API (W106E thumbnail_url: a stable path on the
     media API, null while the hearing has no playable recording). Watch, Today and a member's Ready to clip prefer it */
  const MEDIA_ORIGIN = (() => { try { const u = (window.SG_CONFIG || {}).mediaApi; return u ? new URL(u).origin : ""; } catch (e) { return ""; } })();
  L.keyframe = (m) => {
    const u = String((m && (m.thumbnail_url || m.thumbnailUrl || (m.frame && m.frame.thumbnail_url))) || "").trim();
    if (!u) return "";
    if (/^https:\/\/[^\s"'<>]+$/i.test(u)) return u;
    return /^\/api\/modules\/media\/[^\s"'<>?#]+$/.test(u) && MEDIA_ORIGIN ? MEDIA_ORIGIN + u : "";
  };
  L.poster = (m) => {
    const kf = L.keyframe(m);
    if (kf) return { file: kf, alt: "", src: ids(m.poster_src || m.id), still: !!(m && m.pointer), keyframe: true };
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
    "presenting": 80,        /* the sponsor presents the bill */
    "sponsor question": 70,  /* a member questions the sponsor */
    "debate": 60,            /* for or against, after questions */
    "testimony": 50,         /* a witness at the table */
    "amendment": 48,         /* lowered so incidental amendment mentions do not outrank real testimony/debate */
    "question": 45,          /* a member's question to a witness */
    "remarks": 30,           /* said outside any bill or agenda item */
    "routine motion": 20,    /* do pass, adopt, the motion and second */
    "procedure": 10,         /* call to order, prayer, roll, recess, adjournment */
  };
  L.RECENCY = { points: 25, half_life_hours: 12 };
  L.KIND_SHARE = 0.6;      /* kind counts at 60%, so what was said (salience, up to 45) can lift a debate past a dull amendment */
  L.CONFIRMED_BONUS = 5;
  L.KIND_LABEL = { "vote": "Vote", "amendment": "Amendment", "presenting": "Presenting", "sponsor question": "Question to the sponsor",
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

  /* ---------- thumbnails & stills (shared with Today and Clip) ---------- */
  L.iconSound = () => ui.icon("sound");
  L.iconMute = () => ui.icon("mute");

  const isBrokenPresentFrame = (file) => /^\/?media\/frames\/present\//i.test(String(file || "").trim());
  const isImageUrl = (u) => /^https?:\/\/.+\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(String(u || "").trim());
  L.pointerStill = (m) => {
    const kf = L.keyframe(m);
    if (kf) return { file: kf, alt: "", src: ids((m.frame && m.frame.src) || m.id), pos: (m.frame && m.frame.pos) || "50% 30%", own: true };
    /* Prefer persisted media-api / R2 keyframe URLs; skip broken gitignored local media/frames/present/*.jpg */
    if (m && m.frame) {
      const remote = isImageUrl(m.frame.url) ? m.frame.url : (isImageUrl(m.frame.file) ? m.frame.file : null);
      if (remote) return { file: remote, alt: "", src: ids(m.frame.src), pos: m.frame.pos || "50% 30%", own: true };
      if (m.frame.file && !isBrokenPresentFrame(m.frame.file)) {
        return { file: m.frame.file, alt: "", src: ids(m.frame.src), pos: m.frame.pos || "50% 30%", own: true };
      }
    }
    const room = L.room(m);
    const s = L.still(m) || (room.kind === "floor" ? db(() => SG.db.roomStill(room.chamber), null) : null) || db(() => SG.db.hearingStill(m.hearing_id), null);
    return s && s.file && !isBrokenPresentFrame(s.file) ? s : null;
  };
  L.pointerSrc = (m) => ids(m.id, m.caption_src, m.bill_src, `derived:t0-${String(m.hearing_id).slice(0, 8)}`);

  /* Rail thumbnail. The row prints the speaker's name, and a room frame is not known to show that speaker,
     so a row with a known speaker shows their public portrait; the clip's own frame only when no portrait exists. */
  L.railThumb = (m) => {
    if (m && m.pointer) { const s = L.pointerStill(m); return { file: s && s.file, src: s && s.src, crop: s && s.own ? 0 : "room", pos: s && s.own ? s.pos : "50% 0" }; }
    const sp = (m && m.speaker) || {};
    const p = sp.id ? db(() => SG.db.portrait(sp, "thumb"), null) : null;
    if (p && p.file) return { file: p.file, src: p.src || sp.src, crop: 0, pos: "50% 24%" };
    const pic = L.poster(m);
    return { file: pic.file, src: pic.src, crop: "room", pos: "50% 0" };
  };

  /* SG.lane.watch.thumb(row | m): {still, caption, label, href} for a card, plus the rail fields {file, src, crop, pos} */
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
})();
