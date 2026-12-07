/* Catch me up: what happened in a hearing while the reader was out of the room.
   The reader says when they left (5, 15 or 30 minutes ago, or a tapped passage or point on the record bar) and the
   panel lists, for that window and in time order, what the record and the transcript show: votes and actions the
   record logs, motions and voice votes heard in the room, bills and study proposals named, who spoke and for how
   long, each with its time (a tap plays from there). Then "For you": passages in the window that name the reader's
   followed bills, watch-list bills, followed legislators or their own member (SG.member, when the app has one).
   Everything is computed from the record and the transcript in the page; nothing is generated here. The one
   exception is the media API's recap: when it serves a sentence whose every citation lands in this window and in
   this transcript, the panel shows that one sentence with the Generated mark; otherwise it shows nothing.
   "Now" is the hearing's edge: the clock (Past), the wall clock (Present), or the end of a finished hearing.
   Desktop: the panel takes the transcript column (the video stays in view). Phone: a sheet.
   surfaces/hearing.js mounts it with CU.mount(api) and calls paint, grow, tick and cleanup. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("catchup:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const CLOCK = "derived:clock-calibration";
  const MEDIA = (window.SG_CONFIG && typeof window.SG_CONFIG.mediaApi === "string" ? window.SG_CONFIG.mediaApi : "").replace(/\/+$/, "");
  const CU = ((SG.lane = SG.lane || {}).catchup = SG.lane.catchup || {});
  const H = () => SG.lane && SG.lane.hearing;

  const PICKS = [{ value: "5", label: "5 min" }, { value: "15", label: "15 min" }, { value: "30", label: "30 min" }, { value: "pick", label: "Pick" }];
  const MAX_ROWS = 12, MAX_YOU = 6, MAX_SPK = 4;

  /* ---------- reading the transcript ---------- */
  const BILL_RE = /\b(?:(House|Senate)\s+(Bill|Joint\s+Resolution|Concurrent\s+Resolution|Resolution)|(HB|SB|HJR|SJR|HCR|SCR|HR|SR))\s*(?:No\.?\s*|Number\s+)?(\d{1,4})(?:\s(0\d))?\b/gi;
  const ISP_RE = /\b(?:ISP|Interim\s+Study\s+Proposal)\s+(?:No\.?\s*|Number\s+|is\s+)?(\d{1,4}(?:-\d{1,4})?)\b/i;
  const MOTION_RE = /\b(?:(?:take|entertain|have|make|made)\s+(?:a|the|your|that)\s+motion|motion\s+(?:to|for|from|by)|(?:I|we)\s+move\s+(?:that|to|for)|do\s+pass)\b/i;
  /* a chair's announcement, present tense: "the ayes have it", "the motion carries", "ISP is adopted", "House Bill 1001 passes" */
  const RESULT_RE = /\b(?:[ae]yes\s+have\s+it|nays\s+have\s+it|motion\s+(?:carries|passes|fails)|(?:is|are)\s+(?:adopted|approved)|(?:bill|resolution)(?:\s+\d{1,4}(?:\s0\d)?)?\s+(?:passes|fails))\b/i;
  const ITEM_RE = /\b(?:agenda\s+)?item\s+(?:number\s+)?([A-Z]|\d{1,2})\b/;
  const KIND = { house: "H", senate: "S" };
  const LONG = { bill: "B", "joint resolution": "JR", "concurrent resolution": "CR", resolution: "R" };
  /* "House Bill 1001", "HB 1001" and "HB1001" are one key, "HB1001" */
  const billKeys = (text) => {
    const out = [];
    BILL_RE.lastIndex = 0;
    let m;
    while ((m = BILL_RE.exec(text))) {
      const k = m[3] ? m[3].toUpperCase() : KIND[m[1].toLowerCase()] + LONG[m[2].toLowerCase().replace(/\s+/g, " ")];
      /* the recognition splits some numbers ("House Bill 10 01"): a second group with a leading zero joins the first */
      out.push({ key: `${k}${+(m[4] + (m[5] || ""))}`, at: m.index });
    }
    return out;
  };
  const keyOfRef = (ref) => { const m = String(ref || "").match(/([A-Z]+)\s*(\d+)$/); return m ? `${m[1]}${+m[2]}` : null; };
  /* a bill as the app writes it everywhere else: "HB1001", no space */
  const keyLabel = (k) => String(k);
  const plain = (s) => { const L = H(); return String((L && L.segPlain ? L.segPlain(s) : s.text) || "").replace(/\s+/g, " ").trim(); };
  /* the sentence that holds a match, verbatim, at most 30 words; a cut is marked "..." (DIRECTION voice rules) */
  const sentences = (t) => t.match(/[^.!?]+(?:[.!?]+|$)/g) || [t];
  const excerpt = (text, where, max = 30) => {
    const ss = sentences(text).map((x) => x.trim()).filter(Boolean);
    if (!ss.length) return "";
    let i = 0, pos = 0;
    if (where instanceof RegExp) { const k = ss.findIndex((x) => where.test(x)); i = k < 0 ? 0 : k; pos = Math.max(0, ss[i].search(where)); }
    else if (typeof where === "number") {
      let n = 0, at = 0;
      for (let k = 0; k < ss.length; k++) { const p = text.indexOf(ss[k], n); if (p > where) break; i = k; at = p; n = p + 1; }
      pos = Math.max(0, where - at);
    }
    let out = ss[i];
    let j = i;
    /* "Ayes have it." alone says little: take the next short sentence with it ("ISP is adopted.") */
    while (out.split(/\s+/).length < 6 && ss[j + 1]) { j++; out += ` ${ss[j]}`; }
    const words = out.split(/\s+/);
    /* an unpunctuated run (the recognition gave no full stops) is cut around the match, not from its start */
    const mw = out.slice(0, pos).split(/\s+/).length - 1;
    const from = words.length > max && mw > max - 8 ? Math.min(mw - 8, words.length - max) : 0;
    const cut = from + max < words.length;
    out = words.slice(from, from + max).join(" ");
    return `${i > 0 || from > 0 ? "... " : ""}${out}${cut || j < ss.length - 1 ? " ..." : ""}`;
  };
  const dur = (ms) => {
    const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60);
    if (!m) return `${s} sec`;
    if (m >= 10 || !(s % 60)) return `${Math.round(s / 60)} min`;
    return `${m} min ${s % 60} sec`;
  };

  /* ---------- what the reader follows ---------- */
  const person = (x) => {
    if (!x) return null;
    if (typeof x === "string") return (db(() => SG.db.people(), []) || []).find((p) => p.id === x || p.id === `leg:${x}` || p.legislator_id === x || p.slug === x) || null;
    if (typeof x === "object" && (x.last_name || x.display_name || x.name)) {
      if (!x.last_name && (x.id || x.legislator_id)) return person(x.id || x.legislator_id) || x;
      return x;
    }
    return null;
  };
  const nameRes = (p) => {
    const last = String(p.last_name || "").trim();
    const full = String(p.name || p.display_name || "").replace(/^(Sen|Rep|Senator|Representative)\.?\s+/i, "").trim();
    const out = [];
    const q = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    if (last && last.length > 2) {
      const ttl = p.chamber === "S" ? "Senator|Sen\\.?" : p.chamber === "H" ? "Representative|Rep\\.?" : "Senator|Sen\\.?|Representative|Rep\\.?";
      out.push(new RegExp(`\\b(?:${ttl})\\s+${q(last)}\\b`, "i"));
    }
    if (full && full.split(/\s+/).length >= 2) out.push(new RegExp(`\\b${q(full)}\\b`, "i"));
    return out;
  };
  /* matchers: bill keys to reasons, and name tests to reasons; rebuilt when the follows change */
  const targets = () => {
    const bills = new Map(), names = [], committees = [];
    /* one entry per bill number: followed, and the watch lists it is on */
    const bill = (k) => { if (!k) return null; if (!bills.has(k)) bills.set(k, { follow: false, lists: [], src: [] }); return bills.get(k); };
    for (const f of db(() => SG.db.follows(), []) || []) {
      if (f.type === "bill") { const b = bill(keyOfRef(f.ref)); if (b) { b.follow = true; b.src.push(f.src); } }
      else if (f.type === "leg") { const p = person(f.ref); if (p) { const res = nameRes(p); if (res.length) names.push({ res, who: p.display_name || p.name, why: ["Following"], src: ids(f.src, p.src) }); } }
      else if (f.type === "committee") committees.push(f);
    }
    const C = SG.lane && SG.lane.college;
    for (const l of (C && C.lists ? db(() => C.lists(), []) : []) || []) {
      for (const k of l.keys || []) { const b = bill(keyOfRef(k)); if (b && !b.lists.includes(l.name)) { b.lists.push(l.name); b.src.push(l.src); } }
    }
    const me = person(typeof SG.member === "function" ? db(() => SG.member(), null) : null);
    if (me) {
      const res = nameRes(me);
      if (me.district != null && me.district !== "") res.push(new RegExp(`\\b(?:${me.chamber === "S" ? "Senate" : me.chamber === "H" ? "House" : "Senate|House"}\\s+)?District\\s+${+me.district || esc(me.district)}\\b`, "i"));
      if (res.length) names.unshift({ res, who: me.display_name || me.name, why: ["You"], src: ids(me.src), me: true });
    }
    return { bills, names, committees };
  };
  /* every passage that touches the reader: what it names (a bill as "HB1001", a person by name) and why that is
     theirs, as the same short reason tags the calendar uses ("Following", a watch list's name, "You") */
  const hitsOf = (segs, T) => {
    const out = [];
    for (const s of segs) {
      const text = plain(s);
      const heads = [], why = [], src = [];
      let at = null;
      const add = (head, tags, from, pos) => {
        if (heads.includes(head)) return;
        heads.push(head);
        src.push(from);
        for (const t of tags) { const r = why.find((x) => x.text === t); if (r) r.src.push(from); else why.push({ text: t, src: [from] }); }
        if (at == null) at = pos;
      };
      for (const b of billKeys(text)) {
        const e = T.bills.get(b.key);
        if (e) add(keyLabel(b.key), [e.follow ? "Following" : "", ...e.lists].filter(Boolean), e.src, b.at);
      }
      for (const n of T.names) {
        const m = n.res.map((re) => text.match(re)).find(Boolean);
        if (m) add(n.who, n.why, n.src, m.index);
      }
      if (heads.length) out.push({ s, heads, why, src, at: at || 0, text });
    }
    return out;
  };

  /* ---------- the window ---------- */
  const inWin = (s, a, b) => s.end_ms > a && s.start_ms < b;
  const happened = (v, a, b, segs) => {
    const L = H();
    const rows = [];
    for (const c of v.chapters || []) {
      if (c.off < a || c.off > b) continue;
      const vid = ids(c.src).find((x) => /^vote:/.test(x));
      rows.push({ off: Math.max(0, c.off), kind: c.kind === "vote" ? "Vote on record" : "On record", head: L.chTitle(c), html: true, route: c.route, src: c.src, vote: !!vid });
    }
    const seenBill = new Set();
    let lastMotion = null;
    for (const s of segs) {
      const text = plain(s);
      if (!text) continue;
      if (RESULT_RE.test(text)) {
        const merged = lastMotion && s.start_ms - lastMotion.start_ms <= 120000;
        if (merged) { const i = rows.indexOf(lastMotion.row); if (i > -1) rows.splice(i, 1); }
        rows.push({ off: s.start_ms, seg: s.idx, kind: merged ? "Motion and vote" : "Vote", quote: excerpt(text, RESULT_RE), src: merged ? [lastMotion.s.src, s.src] : s.src, heard: true });
        lastMotion = null;
      } else if (MOTION_RE.test(text)) {
        const row = { off: s.start_ms, seg: s.idx, kind: "Motion", quote: excerpt(text, MOTION_RE), src: s.src, heard: true };
        rows.push(row);
        lastMotion = { s, row, start_ms: s.start_ms };
      }
      const isp = text.match(ISP_RE);
      if (isp && !seenBill.has(`ISP${isp[1]}`)) {
        seenBill.add(`ISP${isp[1]}`);
        rows.push({ off: s.start_ms, seg: s.idx, kind: "Taken up", head: `ISP ${isp[1]}`, quote: excerpt(text, isp.index), src: s.src });
      }
      for (const bk of billKeys(text)) {
        if (seenBill.has(bk.key)) continue;
        seenBill.add(bk.key);
        rows.push({ off: s.start_ms, seg: s.idx, kind: "", head: keyLabel(bk.key), quote: excerpt(text, bk.at), src: s.src });
      }
      const it = v.agenda && v.agenda.items && text.match(ITEM_RE);
      if (it) {
        const item = v.agenda.items.find((x) => String(x.letter || x.order || "").toUpperCase() === it[1].toUpperCase());
        if (item && !seenBill.has(`item:${it[1]}`)) {
          seenBill.add(`item:${it[1]}`);
          const words = String(item.text || "").split(/\s+/);
          rows.push({ off: s.start_ms, seg: s.idx, kind: `Item ${it[1].toUpperCase()}`, head: words.length > 14 ? `${words.slice(0, 14).join(" ")} ...` : item.text, quote: excerpt(text, ITEM_RE), src: [s.src, v.agenda.src] });
        }
      }
    }
    rows.sort((x, y) => x.off - y.off);
    return rows;
  };
  const speakers = (v, a, b, segs) => {
    const by = new Map(), L = H();
    for (const s of segs) {
      const ms = Math.max(0, Math.min(s.end_ms, b) - Math.max(s.start_ms, a));
      if (!ms) continue;
      const m = v.named && v.named.get(s.idx);
      /* one row a person: a confirmed clip and a speaker ID passage of the same person share a key */
      const who = (p, nm) => (p && (p.slug || p.id) ? `p:${p.slug || p.id}` : `n:${L && L.whoName ? L.whoName(nm) : nm}`);
      let k, rec;
      if (m) {
        const nm = (m.speaker && m.speaker.display_name) || m.speaker_name;
        k = who(m.speaker, nm);
        rec = { name: nm, route: m.speaker && m.speaker.route, src: ids(m.speaker_src, m.id), confirmed: true };
      } else if (s.voice && s.voice.name) {
        const p = s.voice.speaker;
        k = who(p, s.voice.name);
        rec = { name: (p && p.display_name) || s.voice.name, route: p && p.route, src: ids(s.voice.src, p && p.src), confirmed: !!s.voice.verified };
      } else { k = "?"; rec = { name: "", src: [] }; }
      const e = by.get(k) || { ...rec, ms: 0, first: s, segs: [] };
      if (rec.confirmed && !e.confirmed) Object.assign(e, { name: rec.name, route: rec.route || e.route, src: ids(rec.src, e.src), confirmed: true });
      e.ms += ms;
      e.segs.push(s);
      by.set(k, e);
    }
    return [...by.values()].sort((x, y) => (x.name ? 0 : 1) - (y.name ? 0 : 1) || y.ms - x.ms);
  };

  /* ---------- the recap (media API), only when every citation lands in this window ---------- */
  const recaps = new Map();
  const loadRecap = (hid, then) => {
    if (!MEDIA) { recaps.set(hid, null); then(null); return; }
    if (recaps.has(hid)) { const r = recaps.get(hid); if (r && r.then) r.then(then); else then(r); return; }
    if (typeof fetch !== "function" || (typeof navigator !== "undefined" && navigator.onLine === false)) { recaps.set(hid, null); then(null); return; }
    let ctl = null;
    try { ctl = new AbortController(); } catch (e) { ctl = null; }
    const timer = ctl ? setTimeout(() => ctl.abort(), 6000) : 0;
    const p = fetch(`${MEDIA}/hearings/${encodeURIComponent(hid)}/recap`, { credentials: "omit", signal: ctl ? ctl.signal : undefined })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && j.available !== false && Array.isArray(j.sentences) && j.sentences.length ? j : null))
      .catch(() => null)
      .then((j) => { clearTimeout(timer); recaps.set(hid, j); return j; });
    recaps.set(hid, p);
    p.then(then);
  };
  const recapLine = (v, a, b, rc) => {
    if (!rc) return null;
    const segAt = (c) => v.segs.find((s) => (s.idx === c.seg_idx || ids(s.src).includes(`seg:${v.id}:${c.seg_idx}`)) && (c.start_ms == null || Math.abs(s.start_ms - c.start_ms) <= 5000 || (c.start_ms >= s.start_ms && c.start_ms <= s.end_ms)));
    for (const sen of rc.sentences) {
      const cs = (sen && sen.citations) || [];
      const text = String((sen && sen.text) || "").trim();
      if (!cs.length || !text) continue;
      const hit = cs.map(segAt);
      if (hit.some((s) => !s || !inWin(s, a, b) || s.end_ms > v.edge)) continue;
      const from = [...new Set(hit.flatMap((s) => ids(s.src)))];
      const id = `gen:recap-${v.id}`;
      const P = SG.prov || window.__PROV__;
      if (P && !P[id]) P[id] = { kind: "generated", title: "Hearing recap, one sentence", from, checked: true, checked_by: "each citation matched to a passage in this window", as_of: rc.generated_at || null, text, model: rc.model || null };
      if (P && P[id]) { P[id].from = from; P[id].text = text; }
      return { text, off: hit[0].start_ms, src: [id] };
    }
    return null;
  };

  /* ---------- markup ---------- */
  /* the reason tags; a sample watch list (signed out) puts one Demo mark after them */
  const reasonTags = (rs) => {
    const P = SG.prov || window.__PROV__ || {};
    const demo = rs.some((r) => ids(r.src).some((id) => P[id] && P[id].kind === "demo"));
    return rs.map((r) => ui.reason(r.text, { src: ids(r.src) })).join("") + (demo ? ui.flag("demo", { inline: true }) : "");
  };
  const timeBtn = (api, off, src) => {
    const t = api.timeLabel(off, { min: true });
    /* the same play chip as Who spoke on the hearing page */
    return `<button class="hearing-spk-go cu-go" type="button" data-cu-seek="${Math.round(off)}" aria-label="Play from ${esc(api.timeLabel(off))}"${tag(src, api.view().t0Src)}>${ui.icon("play")}<span>${esc(t)}</span></button>`;
  };
  const bodyHtml = (api, w) => {
    const v = api.view(), L = H();
    const a = w.a, b = v.edge;
    const segs = v.segs.filter((s) => inWin(s, a, b));
    const live = v.status === "live";
    const len = L.lenLabel(Math.max(60000, b - a));
    const win = live ? `Since ${api.timeLabel(a, { min: true })}` : `${api.timeLabel(a, { min: true })} to ${api.timeLabel(b, { min: true })}`;
    const pick = ui.seg(PICKS, w.choice, { wide: true, name: "catchup-from", aria: "When you stepped out" });
    let html = `<div class="cu-from"><p class="cu-k" data-ui>Stepped out</p>${pick}<p class="cu-win"${tag(v.t0Src, CLOCK)}>${esc(L.nb(win))} · ${esc(len)}</p></div>`;
    if (!segs.length && !(v.chapters || []).some((c) => c.off >= a && c.off <= b)) {
      return html + `<p class="hearing-quiet"${tag(v.h.src, v.t0Src, CLOCK)}>${live ? `No finished passage since ${esc(api.timeLabel(a, { min: true }))}.` : "No transcript in this window."}</p>`;
    }
    const rc = recapLine(v, a, b, w.recap);
    if (rc) html += `<p class="cu-gen"><span${tag(rc.src)}>${esc(rc.text)}</span> ${ui.genMark()}</p>`;

    /* for you */
    const T = targets();
    const you = hitsOf(segs, T);
    const lead = (T.committees || []).filter((f) => { const c = db(() => SG.db.committee(f.ref), null); return c && (v.h.committee_ids || []).includes(c.committee_id); });
    let yh = "";
    if (you.length) {
      yh = `<ol class="cu-l">${you.slice(0, MAX_YOU).map((x) => `<li class="cu-row" data-kind="you" data-mark-scope>${timeBtn(api, x.s.start_ms, x.s.src)}` +
        `<div class="cu-b"><p class="cu-h"><span class="cu-hh"${tag(x.s.src, x.src)}>${esc(x.heads.join(", "))}</span>${reasonTags(x.why)}</p>` +
        `<p class="cu-q"${tag(x.s.src)}>${esc(excerpt(x.text, x.at))}</p></div></li>`).join("")}</ol>` +
        (you.length > MAX_YOU ? `<p class="cu-more"${tag(you.slice(MAX_YOU).map((x) => x.s.src))}>${you.length - MAX_YOU} more marked in the transcript</p>` : "");
    }
    const leadHtml = lead.length ? `<p class="cu-lead"${tag(lead.map((f) => f.src), v.h.src)}>You follow ${esc(lead.map((f) => f.name).filter(Boolean).join(", ") || "this committee")}</p>` : "";
    html += `<section class="cu-sec" data-sec="you"><h3 class="hearing-sub" data-ui>For you</h3>${leadHtml}` +
      (yh || `<p class="hearing-quiet" data-ui>Nothing here names a bill or person you follow.</p>`) + `</section>`;

    /* what happened */
    /* a passage already under For you is not listed twice */
    const mine = new Set(you.slice(0, MAX_YOU).map((x) => x.s.idx));
    const all = happened(v, a, b, segs);
    const rows = all.filter((r) => r.seg == null || !mine.has(r.seg));
    const shown = rows.slice(0, MAX_ROWS);
    const rowHtml = (r) => {
      const head = r.head ? (r.html ? `<span class="cu-hh"${tag(r.src)}>${r.route && allow(r.route) ? `<a href="${esc(r.route)}">${r.head}</a>` : r.head}</span>` : `<span class="cu-hh"${tag(r.src)}>${esc(r.head)}</span>`) : "";
      return `<li class="cu-row" data-kind="${r.vote ? "vote" : r.heard ? "heard" : "named"}">${timeBtn(api, r.off, r.src)}` +
        `<div class="cu-b"><p class="cu-h">${r.kind ? `<span class="cu-kind" data-ui>${esc(r.kind)}</span>` : ""}${head}</p>${r.quote ? `<p class="cu-q"${tag(r.src)}>${esc(r.quote)}</p>` : ""}</div></li>`;
    };
    /* when For you already holds everything found, the section steps aside instead of saying "nothing" */
    if (rows.length || !all.length) html += `<section class="cu-sec" data-sec="what"><h3 class="hearing-sub" data-ui>What happened</h3>` +
      (shown.length ? `<ol class="cu-l">${shown.map(rowHtml).join("")}</ol>` : `<p class="hearing-quiet"${tag(segs.map((s) => s.src).slice(0, 40))}>No vote, motion or bill named in these ${segs.length} passages.</p>`) +
      (rows.length > MAX_ROWS ? `<p class="cu-more"${tag(rows.slice(MAX_ROWS).map((r) => r.src))}>${rows.length - MAX_ROWS} more in the transcript</p>` : "") + `</section>`;

    /* who spoke */
    const sp = speakers(v, a, b, segs);
    const named = sp.filter((x) => x.name).slice(0, MAX_SPK);
    const rest = sp.filter((x) => !x.name || !named.includes(x));
    const restMs = rest.reduce((n, x) => n + x.ms, 0);
    const spRow = (x) => {
      const nm = esc(x.name).replace(/ /g, " ");
      const name = x.route && allow(x.route) ? `<a class="cu-who" href="${esc(x.route)}"${tag(x.src)}>${nm}</a>` : `<span class="cu-who"${tag(x.src)}>${nm}</span>`;
      return `<li class="cu-row" data-kind="spk">${timeBtn(api, Math.max(a, x.first.start_ms), x.first.src)}` +
        `<div class="cu-b"><p class="cu-h">${name}${x.confirmed ? "" : L.voiceMark()}<span class="cu-dur"${tag(x.segs.map((s) => s.src).slice(0, 40), v.t0Src)}>${dur(x.ms)}</span></p>` +
        `<p class="cu-q"${tag(x.first.src)}>${esc(excerpt(plain(x.first), 0, 20))}</p></div></li>`;
    };
    html += `<section class="cu-sec" data-sec="who"><h3 class="hearing-sub" data-ui>Who spoke</h3>` +
      (named.length ? `<ol class="cu-l">${named.map(spRow).join("")}</ol>` : "") +
      (restMs ? `<p class="cu-more"${tag(rest.flatMap((x) => x.segs.map((s) => s.src)).slice(0, 40), v.t0Src)}>${named.length ? "Other voices" : "Voices not named yet"}, ${dur(restMs)}</p>` : "") + `</section>`;
    html += `<p class="cu-foot">${ui.machineLabel()}</p>`;
    return html;
  };

  /* ---------- the panel, the sheet and pick mode ---------- */
  CU.button = (v) => (can("watch") && v && v.status !== "upcoming" && (v.segs.length || (v.chapters || []).length)
    ? `<button class="cu-open" type="button" data-cu-act="open" aria-haspopup="dialog" data-ui>${ui.icon("clock")}<span>Catch me up</span></button>`
    : "");

  CU.mount = (api) => {
    const w = { open: false, picking: false, choice: "15", a: 0, rec: null, recap: null, key: "" };
    const root = api.root;
    const L = H();
    const fromChoice = (c) => { const v = api.view(); return Math.max(0, v.edge - (+c || 15) * 60000); };
    const page = () => root.querySelector(".hearing-page");
    const deskPanel = () => root.querySelector(".cu-desk");
    const body = () => (w.rec && w.rec.panel ? w.rec.panel.querySelector(".cu") : root.querySelector(".cu-desk .cu"));
    const fill = () => {
      const b = body();
      if (!b) return;
      const top = b.closest(".cu-desk-b, .sg-sheet");
      const keep = top ? top.scrollTop : 0;
      b.innerHTML = bodyHtml(api, w);
      if (top) top.scrollTop = keep;
    };
    const keyOf = () => { const v = api.view(); return [v.status, v.segs.length, (v.chapters || []).length, Math.floor(v.edge / 60000), w.a, w.choice, !!w.recap].join("|"); };
    const deskHtml = () => `<section class="cu-desk" aria-label="Catch me up"><header class="cu-desk-h"><h2 class="cu-desk-t" data-ui>Catch me up</h2>` +
      `${ui.button("Close", { kind: "quiet", size: "s", icon: "x", iconOnly: true, attrs: 'data-cu-act="close"', aria: "Close catch up" })}</header>` +
      `<div class="cu-desk-b"><div class="cu">${bodyHtml(api, w)}</div></div></section>`;
    const placeDesk = () => {
      const p = page(), tx = root.querySelector(".hearing-tx");
      if (!p || !tx) return;
      const old = deskPanel();
      if (old) old.remove();
      tx.insertAdjacentHTML("afterend", deskHtml());
      p.setAttribute("data-catchup", "");
    };
    const recapFor = () => {
      const v = api.view();
      loadRecap(v.id, (j) => { if (!w.open || api.view().id !== v.id) return; w.recap = j; if (j) fill(); });
    };
    const open = (from) => {
      w.open = true;
      decorate(true);
      w.key = keyOf();
      if (api.desk()) { placeDesk(); const c = root.querySelector(".cu-desk [data-cu-act=close]"); if (c) try { c.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      else {
        w.rec = ui.sheet(`<div class="cu">${bodyHtml(api, w)}</div>`, { title: "Catch me up", from, onClose: () => { w.rec = null; if (!w.picking) w.open = false; } });
      }
      recapFor();
    };
    const close = (o = {}) => {
      if (w.rec) { const r = w.rec; w.rec = null; ui.closeLayer(r, o.instant); }
      const d = deskPanel();
      if (d) d.remove();
      const p = page();
      if (p) p.removeAttribute("data-catchup");
      if (!o.keep) w.open = false;
      if (o.reveal) { const row = api.rowOf(api.activeIdx()); if (row) api.reveal(row, { smooth: true }); }
    };
    const pickBar = () => `<div class="cu-pick" data-cu-pick role="status"><span class="cu-pick-t" data-ui>Tap the passage or the record bar where you stepped out</span>` +
      `${ui.button("Cancel", { kind: "secondary", size: "s", attrs: 'data-cu-act="pick-cancel"' })}</div>`;
    const showPick = () => {
      const p = page(), tx = root.querySelector(".hearing-tx");
      if (!p || !tx) return;
      p.setAttribute("data-catchup-pick", "");
      /* the phone folds a live room's earlier passages: open them, so any passage can be the start */
      const early = tx.querySelector("[data-hearing-early]");
      if (early) early.setAttribute("data-open", "");
      if (!tx.querySelector("[data-cu-pick]")) { const tools = tx.querySelector(".hearing-tools"); if (tools) tools.insertAdjacentHTML("afterend", pickBar()); else tx.insertAdjacentHTML("afterbegin", pickBar()); }
    };
    const startPick = () => {
      w.picking = true;
      close({ keep: true, instant: true });
      if (!api.desk()) api.setTab("transcript");
      showPick();
    };
    const endPick = (off) => {
      w.picking = false;
      const p = page();
      if (p) p.removeAttribute("data-catchup-pick");
      const bar = root.querySelector("[data-cu-pick]");
      if (bar) bar.remove();
      if (off == null) { w.choice = w.prevChoice || "15"; if (!w.wasOpen) { w.open = false; return; } }
      else { w.choice = "pick"; w.a = Math.max(0, Math.min(off, api.view().edge)); }
      open(null);
    };

    const offs = [];
    const onDoc = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const inMine = (n) => n && (root.contains(n) || (w.rec && w.rec.panel && w.rec.panel.contains(n)));
      const sk = t.closest("[data-cu-seek]");
      if (sk && inMine(sk)) {
        e.preventDefault();
        const off = +sk.getAttribute("data-cu-seek");
        if (w.rec) { close(); api.setTab("transcript"); }
        api.seek(off, { play: true });
        return;
      }
      const a = t.closest("[data-cu-act]");
      if (!a || !inMine(a)) return;
      e.preventDefault();
      const act = a.getAttribute("data-cu-act");
      if (act === "open") {
        if (w.open && deskPanel()) { close({ reveal: true }); return; }
        if (w.choice !== "pick") w.a = fromChoice(w.choice);
        open(a);
      } else if (act === "close") close({ reveal: true });
      else if (act === "pick-cancel") endPick(null);
    };
    offs.push(((h) => { document.addEventListener("click", h); return () => document.removeEventListener("click", h); })(onDoc));
    /* pick mode: a tap on a passage or the record bar sets the start; nothing else on the page reacts to it */
    const onPick = (e) => {
      if (!w.picking) return;
      const t = e.target;
      if (!t || !t.closest || t.closest("[data-cu-pick]")) return;
      const row = t.closest(".hearing-seg");
      const bar = t.closest(".hearing-bar");
      if (row && root.contains(row)) { e.preventDefault(); e.stopPropagation(); endPick(+row.getAttribute("data-start")); return; }
      if (bar && root.contains(bar) && e.type === "pointerdown") {
        e.preventDefault(); e.stopPropagation();
        const r = bar.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
        endPick(f * Math.max(1, api.view().edge));
      }
    };
    root.addEventListener("click", onPick, true);
    root.addEventListener("pointerdown", onPick, true);
    offs.push(() => { root.removeEventListener("click", onPick, true); root.removeEventListener("pointerdown", onPick, true); });
    offs.push(SG.on("seg", (e) => {
      if (!e || e.name !== "catchup-from") return;
      if (e.value === "pick") { w.prevChoice = w.choice; w.wasOpen = true; startPick(); return; }
      w.choice = e.value;
      w.a = fromChoice(e.value);
      w.key = keyOf();
      fill();
    }));

    /* the transcript's quiet marks: passages that name what the reader follows */
    let markKey = "";
    const decorate = (force) => {
      const v = api.view();
      const list = root.querySelector(".hearing-tx-l");
      if (!list) return;
      const T = targets();
      const sig = [v.segs.length, T.bills.size, T.names.length, [...T.bills.keys()].join(",")].join("|");
      if (!force && sig === markKey && !list.querySelector(".hearing-seg:not([data-cu-seen])")) return;
      markKey = sig;
      const hits = new Map(hitsOf(v.segs, T).map((x) => [x.s.idx, x]));
      root.querySelectorAll(".hearing-seg").forEach((row) => {
        row.setAttribute("data-cu-seen", "");
        const x = hits.get(+row.getAttribute("data-idx"));
        if (x) row.setAttribute("data-foryou", ""); else row.removeAttribute("data-foryou");
      });
    };
    offs.push(SG.on("follows", () => { decorate(true); if (w.open) fill(); }));

    return {
      /* after the surface paints: marks, the open panel and pick mode come back */
      paint() {
        decorate(true);
        if (w.picking) showPick();
        else if (w.open && !w.rec && api.desk()) placeDesk();
      },
      grow() { decorate(false); },
      tick() {
        if (!w.open || w.picking) return;
        const k = keyOf();
        if (k === w.key) return;
        w.key = k;
        fill();
      },
      cleanup() {
        close({ instant: true });
        w.picking = false;
        offs.forEach((f) => { try { f(); } catch (e) { /* already off */ } });
      },
    };
  };
  /* for tests: the pure parts */
  CU._ = { billKeys, excerpt, RESULT_RE, MOTION_RE, ISP_RE, dur };
})();
