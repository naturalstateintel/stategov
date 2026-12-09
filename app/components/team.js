/* team lane components: each reusable block is an SG.ui.<name> helper plus an SG.kit.add entry,
   so the master sheet shows it. Lane data helpers go on SG.lane.team.
   Team records are fictional demo data (SG.db.team); everything they point at is the public record. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const ui = (SG.ui = SG.ui || {});
  const esc = (s) => (SG.esc ? SG.esc(s) : String(s == null ? "" : s));
  const db = (fn, d = null) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const ids = (...x) => (typeof ui.ids === "function" ? ui.ids(...x) : []);
  /* data-src when the record backs the words, data-ui when they are the interface's own */
  const srcA = (...x) => { const l = ids(...x); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const tag = (...x) => { const l = ids(...x); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  /* the record ids without the generated ones: a moment's topic summary is not what a clip card says */
  const real = (...x) => ids(...x).filter((id) => !/^gen:/.test(id));
  const rtag = (...x) => { const l = real(...x); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const ms = (x) => (typeof x === "number" ? x : Date.parse(x));
  const now = () => (SG.clock && SG.clock.now ? SG.clock.now() : Date.now());
  const past = (x) => { const t = ms(x); return Number.isFinite(t) && t <= now(); };
  const clock = (t) => SG.time.clock(ms(t));
  const ymd = (t) => SG.time.ymd(ms(t));
  const isoOf = (t) => new Date(ms(t)).toISOString();
  const wc = (s) => String(s || "").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
  const first = (name) => String(name || "").split(/\s+/)[0] || "";
  const store = {
    get: (k, d) => db(() => SG.store.get(k, d), d),
    set: (k, v) => db(() => SG.store.set(k, v), null),
  };

  const L = ((SG.lane = SG.lane || {}).team = SG.lane.team || {});
  const T = () => db(() => SG.db.team, {}) || {};

  /* ---------- people and clients ---------- */
  L.firm = () => T().firm || null;
  L.me = () => {
    const m = T().me || null;
    if (!m) return null;
    return L.people().find((p) => p.id === m.id) || m;
  };
  /* a signed-in reader's team is their organization's members, from Clerk (SG.auth.members), the reader first. The last
     list read is kept with the account, so the page draws it at once and again when Clerk answers ("team:members") */
  L.account = () => !!SG.account;
  /* kept per account (the store's prefix) and per organization, so a reader in two never sees the other's members */
  const MEMBERS = () => "team_members:" + ((SG.account && SG.account.org) || "none");
  let asked = false;
  const readMembers = async () => {
    const list = await db(() => SG.auth.members(), null);
    if (!Array.isArray(list)) return;
    const me = T().me || {}, mine = SG.account && SG.account.id;
    const people = list.map((m) => ({ id: m.userId === mine ? me.id : "member:" + m.userId, name: m.name || m.email, role: m.role, email: m.email || "" }))
      .filter((p) => p.name)
      .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.name.localeCompare(b.name)));
    if (JSON.stringify(people) === JSON.stringify(store.get(MEMBERS(), null))) return;
    store.set(MEMBERS(), people);
    if (SG.emit) SG.emit("team:members", { n: people.length });
  };
  L.people = () => {
    if (!L.account()) return T().teammates || [];
    if (!asked) { asked = true; readMembers(); }
    const v = store.get(MEMBERS(), []);
    const list = Array.isArray(v) ? v.filter((p) => p && p.id && p.name) : [];
    return list.length ? list : T().me ? [T().me] : [];
  };
  /* a short last word stays with the word before it ("floor\u00a0now"), and a clock time never breaks before AM or PM */
  L.keepLast = (t) => (ui.keepLast ? ui.keepLast(String(t || "")) : String(t || "").replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2").replace(/ (\S{1,4})$/, "\u00a0$1"));
  /* "you" for the viewer, the first name for a teammate */
  L.who = (p) => { const me = L.me(); return p && me && p.id === me.id ? "you" : first((p && p.name) || ""); };
  /* "you" for the viewer, the full name for a teammate (bylines a reader scans out of context) */
  L.whoFull = (p) => { const me = L.me(); return p && me && p.id === me.id ? "you" : (p && p.name) || ""; };
  /* rule 52: a name (title, first and last) never breaks inside; the line may break after it */
  L.nbName = (t) => String(t || "").trim().replace(/\s+/g, "\u00a0");
  L.mate = (id) => L.people().find((p) => p.id === id) || db(() => SG.db.team.teammate(id), null);
  L.clients = () => T().clients || [];
  L.client = (x) => {
    if (!x) return null;
    const s = String(x), lo = s.toLowerCase(), all = L.clients();
    return all.find((c) => c.id === s) || all.find((c) => c.id === "demo:client-" + lo) ||
      all.find((c) => String(c.short || "").toLowerCase() === lo) || null;
  };
  L.lastChecked = () => db(() => SG.clock.lastChecked, null) || ms(db(() => SG.db.clock.last_checked, null));

  /* ---------- the client's week, from the record ---------- */
  L.week = (id) => { const c = L.client(id); return c ? db(() => SG.db.clientWeek(c.id), null) : null; };
  /* the client's one number, the same on the sidebar, Team and the report (rule 15): followed items that moved since
     the reader's last visit, in data's words ("2 bills changed since Tue 8:40 AM", SG.db.clientNumbers); the week as fallback */
  L.nums = (id) => { const c = L.client(id); return c && SG.db && SG.db.clientNumbers ? db(() => SG.db.clientNumbers(c.id), null) : null; };
  /* data's phrasebook (rule 35): one name per client ("Manufacturers") and one number ("2 bills changed since Tue 8:40 AM") */
  const say = (kind, x, o) => (SG.say && typeof SG.say.of === "function" ? db(() => SG.say.of(kind, x, o), null) : null);
  L.cname = (c) => { const x = c && say("client", c.id); return (x && x.text) || (c && (c.short || c.name)) || ""; };
  L.clientN = (id) => {
    const c0 = L.client(id), sx = c0 && say("client-number", c0.id);
    if (sx && sx.text) return { n: Number(db(() => SG.say.text("client-number", c0.id, { form: "n" }), 0)) || 0, text: ui.keep(sx.text), src: ids(sx.src), key: sx.key,
      html: db(() => SG.say("client-number", c0.id), "") };
    const x = L.nums(id);
    if (x && x.label) return { n: x.n || 0, text: ui.keep(ui.nbTime(x.label)), src: ids(x.src) };
    const w = L.week(id), c = L.client(id);
    const n = w && w.moved ? w.moved : 0;
    return { n, text: n ? `${n} bills changed this week` : "Nothing new this week", src: n ? ids(w.src) : ids(c && c.src, w && w.src) };
  };
  /* new since the reader last looked, and the rest of the week; newest first in each */
  L.split = (id) => {
    const w = L.week(id);
    if (!w) return null;
    const lc = L.lastChecked();
    const fresh = [], earlier = [];
    for (const e of w.events || []) (ms(e.at) > lc ? fresh : earlier).push(e);
    return { week: w, fresh: fresh.reverse(), earlier: earlier.reverse() };
  };
  const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  /* Monday to Friday, lit when a followed item moved that day or a followed bill is live today */
  L.days = (id) => {
    const c = L.client(id), w = L.week(id);
    if (!c || !w) return [];
    const start = ms(w.from);
    const threads = (c.follows || []).filter((r) => /^bill:/.test(r)).map((r) => db(() => SG.db.thread(r), null)).filter(Boolean);
    return DAY.map((label, i) => {
      const date = ymd(start + i * 864e5 + 12 * 36e5);
      const evs = (w.events || []).filter((e) => ymd(e.at) === date);
      const lit = threads.map((t) => (t.days || []).find((d) => d.date === date)).filter((d) => d && d.lit);
      return { date, label, lit: evs.length > 0 || lit.length > 0, src: ids(evs.map((e) => e.src), lit.map((d) => d.src)) };
    });
  };
  L.lastMeeting = (id, ref) => {
    const w = L.week(id);
    const evs = ((w && w.events) || []).filter((e) => e.follow === ref && e.kind === "hearing_end");
    return evs[evs.length - 1] || null;
  };

  /* where a followed item stands right now */
  L.status = (ref, clientId) => {
    const r = db(() => SG.db.ref(ref), ref) || ref;
    const code = db(() => SG.db.title(r), r);
    if (/^bill:/.test(r)) {
      const b = db(() => SG.db.bill(r), null);
      if (!b) return null;
      if (b.live) return { ref: r, code, live: true, head: db(() => SG.say.text("status", r), "") || b.live.text, at: b.live.since, route: b.live.route || b.route, src: ids(b.live.src) };
      const th = db(() => SG.db.thread(r), null) || {};
      const st = b.status || {};
      const head = (th.head && th.head.text) || st.text;
      if (!head) return { ref: r, code, route: b.route, unknown: "Status not posted", src: ids(r) };
      return { ref: r, code, head, at: st.at, route: b.route || db(() => SG.db.route(r), null), src: ids((th.head && th.head.src) || st.src),
        next: th.next && th.next.text ? { text: th.next.text, src: ids(th.next.src) } : null };
    }
    if (/^committee:/.test(r)) {
      const ev = clientId ? L.lastMeeting(clientId, r) : null;
      const route = db(() => SG.db.route(r), null);
      if (!ev) return { ref: r, code, route, unknown: "No meeting on record this week", src: ids(r) };
      /* OWN-O57: the room still the committee page uses, so the row carries a tile the size of a bill's */
      const hid0 = ev.hearing && (ev.hearing.id || ev.hearing);
      const still = hid0 && SG.db.hearingStill ? db(() => SG.db.hearingStill(String(hid0).replace(/^hearing:/, "")), null) : null;
      /* rule 49: the meeting's end in data's words; the row's code already names the room, so the plain form ("Met until 8:37 AM") */
      const hid = ev.hearing && (ev.hearing.id || ev.hearing);
      const ended = (hid && SG.say && db(() => SG.say.text("met", hid), "")) || `Meeting ended ${SG.time.when(ev.at)}`;
      return { ref: r, code, head: ended, at: ev.at, route, src: ids(ev.src, r), nextUnknown: "Next meeting not posted", still: still && still.file ? still : null };
    }
    return null;
  };

  /* generated paragraphs for a client: what each followed bill does and how it was argued, and the
     latest meeting of each followed committee. A paragraph keeps at most two sentences of 50 words or fewer. */
  /* the same paragraphs data counts for the sidebar (SG.db.clientParas), so review counts match everywhere */
  L.paras = (id) => {
    const c = L.client(id);
    if (!c) return [];
    const dp = SG.db && SG.db.clientParas ? db(() => SG.db.clientParas(c.id), null) : null;
    return (Array.isArray(dp) ? dp : L.parasOwn(c)).map(L.withShort);
  };
  /* a bill paragraph closes on data's checked one-line summary (SG.db.ask.short: "Top rates drop to 3.7% ..."), cited to
     its own records, in place of the long rate-table sentence. The key stays data's, so review counts match everywhere. */
  L.withShort = (p) => {
    const sh = p && /^bill:/.test(p.about || "") && SG.db.ask && SG.db.ask.short ? db(() => SG.db.ask.short(p.about), null) : null;
    if (!sh || !sh.text) return p;
    const lead = (p.sentences || []).filter((s) => s && s.text && s.text !== sh.text).slice(0, 1);
    return { ...p, sentences: [...lead, { text: sh.text, src: ids(sh.src), own: true }] };
  };
  L.parasOwn = (c) => {
    const out = [], seen = new Set();
    const add = (g) => { if (g && !seen.has(g.id) && g.checked !== false) { seen.add(g.id); out.push(g); } };
    const sum = (r) => db(() => SG.db.ask.summary(r), null);
    for (const r of c.follows || []) {
      if (/^bill:/.test(r)) {
        add(sum(r));
        const b = db(() => SG.db.bill(r), null);
        if (b && b.twin_ref) add(sum(b.twin_ref));
      } else if (/^committee:/.test(r)) {
        const ev = L.lastMeeting(c.id, r);
        const h = ev && ids(ev.src).find((x) => /^hearing:/.test(x));
        if (h) add(sum(h));
      }
    }
    const billFirst = (g) => (/^bill:/.test((g.from || [])[0] || "") ? 0 : 1);
    return out.map((g, i) => ({ g, i })).sort((a, b) => billFirst(a.g) - billFirst(b.g) || a.i - b.i).map(({ g }) => {
      const p = db(() => SG.db.prov(g.id), {}) || {};
      if (p.as_of && !past(p.as_of)) return null;
      const sentences = (g.sentences || []).filter((s) => s && s.text && wc(s.text) <= 50).slice(0, 2);
      return sentences.length ? { key: g.id, title: p.title || "Summary", sentences, src: ids(g.id), about: (g.from || [])[0] || null } : null;
    }).filter(Boolean);
  };

  /* review and export: kept in this browser only */
  L.review = (id) => { const all = store.get("team_review", {}) || {}; const c = L.client(id); return (c && all[c.id]) || {}; };
  L.setReview = (id, key, on) => {
    const c = L.client(id);
    if (!c) return;
    const all = store.get("team_review", {}) || {};
    const cur = { ...(all[c.id] || {}) };
    if (on) cur[key] = true; else delete cur[key];
    all[c.id] = cur;
    store.set("team_review", all);
  };
  L.exported = (id) => { const all = store.get("team_export", {}) || {}; const c = L.client(id); const t = c ? all[c.id] : null; return Number.isFinite(t) ? t : null; };
  L.setExported = (id, t) => { const c = L.client(id); if (!c) return; const all = store.get("team_export", {}) || {}; all[c.id] = t; store.set("team_export", all); };
  L.reviewState = (id) => {
    const r = (L.nums(id) || {}).review;
    if (r && Number.isFinite(r.total)) return { total: r.total, done: r.done, ready: r.ready, exported: r.exported };
    const ps = L.paras(id), rv = L.review(id);
    const done = ps.filter((p) => rv[p.key]).length;
    return { total: ps.length, done, ready: done >= ps.length, exported: L.exported(id) };
  };

  /* ---------- the team's own records ---------- */
  L.notes = () => [...(T().notes || [])].filter((n) => past(n.at)).sort((a, b) => ms(b.at) - ms(a.at));
  L.saved = (clientId) => {
    const c = clientId ? L.client(clientId) : null;
    return (db(() => SG.db.saved(), []) || []).filter((s) => !c || s.client === c.id).sort((a, b) => ms(b.at) - ms(a.at));
  };
  /* who each teammate holds: SG.db.team keeps the one store (sg1:people_assign) that the count and member pages read */
  L.holds = () => {
    const by = {};
    (db(() => SG.db.team.assigned(), []) || []).forEach((a) => {
      const p = db(() => SG.db.person(a.ref), null);
      if (!p || !p.display_name) return;
      (by[a.teammate] = by[a.teammate] || []).push({ name: p.last_name || p.display_name, full: p.display_name, src: ids(p.src, a.src) });
    });
    return by;
  };

  /* counts the team is running: one per assignment that names a bill and a chamber */
  L.counts = () => (T().assignments || []).map((a) => {
    const m = String(a.scope || "").match(/\b([HS][BJR]{0,2}\d+)\b/);
    const ch = /\bSenate\b/i.test(a.scope || "") ? "S" : /\bHouse\b/i.test(a.scope || "") ? "H" : null;
    const count = m && ch ? db(() => SG.db.count(m[1], ch), null) : null;
    return count ? { key: `${count.bill}:${count.chamber}`, count, assign: a, mate: L.mate(a.teammate) } : null;
  }).filter(Boolean);

  /* a verbatim quote that fits a card: the whole excerpt at 30 words or fewer, else the longest
     prefix that ends a sentence (8 to 30 words), else nothing */
  const ABBR = /^(mr|mrs|ms|dr|sen|rep|st|jr|sr|no|vs)$/i;
  L.quoteText = (m) => {
    const raw = String((m && m.excerpt) || "").trim();
    if (!raw) return null;
    /* an excerpt that trails off ends at its last whole sentence instead, when one is long enough */
    const open = /(\u2026|\.\.\.)$/.test(raw);
    const t = open ? raw.replace(/\s*(\u2026|\.\.\.)$/, "") : raw;
    if (!open && wc(t) <= 30) return t;
    const re = /[.?!](?=\s|$)/g;
    let best = null, x;
    while ((x = re.exec(t))) {
      if (t[x.index] === "." && t[x.index - 1] === ".") continue;
      const word = t.slice(0, x.index).split(/\s+/).pop().replace(/[^A-Za-z]/g, "");
      if (t[x.index] === "." && ABBR.test(word)) continue;
      const cut = t.slice(0, x.index + 1), n = wc(cut);
      if (n > 30) break;
      if (n >= 8) best = cut;
    }
    return best || (wc(raw) <= 30 ? raw : null);
  };
  /* OWN-O55: a pick never leads with the room's business ("Hey members, the logistics of today...", "We are adjourned")
     and never opens on courtesy words. data may flag a moment (m.procedural, m.curated); else the topic and the excerpt say */
  const PROC = /\b(logistics|procedur\w*|housekeeping|announcements?|recess|adjourn\w*|to order|prayer|suspend house rule)\b/i;
  const procedural = (m) => (m.procedural != null ? !!m.procedural : PROC.test(m.topic || ""));
  /* a curated excerpt (data.js EXCERPTS, m.excerpt_curated): a single sentence gives quote_line; a cut of two parts joins them with " ... " */
  const curated = (m) => (m.excerpt_curated != null ? !!m.excerpt_curated : !!m.quote_line || / \.\.\. \S/.test(String(m.excerpt || "").replace(/^\.\.\. /, "")));
  const COURTESY = /^(thank you|thanks|good (morning|afternoon|evening)|madam (president|chair)|mr\.? (president|speaker|chair))\b/i;
  /* the record's own words after the courtesy sentences ("Thank you, governor, colleagues, I appreciate the back and forth
     on this."), verbatim from the caption and marked as a cut: "... I think this is a really important issue. ..." */
  const pastCourtesy = (m) => {
    const ex = String(m.excerpt || "").trim(), cap = String(m.caption || "");
    if (curated(m) || !COURTESY.test(ex) || !cap) return m;
    const sents = cap.split(/(?<=[.?!])\s+/);
    let k = 0;
    while (k < sents.length - 1 && COURTESY.test(sents[k])) k++;
    const w = sents.slice(k).join(" ").split(/\s+/).filter(Boolean);
    return k && w.length ? Object.assign({}, m, { excerpt: `... ${w.slice(0, 30).join(" ")}${w.length > 30 ? " ..." : ""}` }) : m;
  };
  /* moments ready to clip: the team's saved moments and every past moment on a client's bills; curated excerpts first,
     then the latest; the room's business is left out unless the team saved it */
  L.ready = (clientId) => {
    const byId = new Map(), out = [];
    const push = (m0, cid, extra) => {
      if (!m0 || !m0.id) return;
      const had = byId.get(m0.id);
      if (had) { if (cid && !had.clients.includes(cid)) had.clients.push(cid); return; }
      if (!past(m0.ends_at || m0.at)) return;
      if (!(extra && extra.saved) && procedural(m0)) return;
      const m = pastCourtesy(m0);
      const text = L.quoteText(m);
      if (!text) return;
      const it = { moment: m, text, at: m.at, src: real(m.src), clients: cid ? [cid] : [], ...(extra || {}) };
      byId.set(m.id, it);
      out.push(it);
    };
    for (const s of L.saved()) if (/^moment:/.test(s.ref)) push(db(() => SG.db.moment(s.ref), null), s.client, { saved: s });
    for (const c of L.clients()) for (const r of c.follows || []) {
      if (!/^bill:/.test(r)) continue;
      const code = db(() => SG.db.title(r), null);
      for (const m of (code && db(() => SG.db.moments({ bill: code }), [])) || []) push(m, c.id);
    }
    const c = clientId ? L.client(clientId) : null;
    const rows = out.filter((x) => !c || x.clients.includes(c.id));
    /* data's pick (SG.db.clipOrder, OWN-O55): no procedural moments, curated excerpts first, then the latest */
    const picked = SG.db.clipOrder ? db(() => SG.db.clipOrder(rows), null) : null;
    return Array.isArray(picked) ? picked : rows.sort((a, b) => (curated(b.moment) ? 1 : 0) - (curated(a.moment) ? 1 : 0) || ms(b.at) - ms(a.at));
  };
  /* the words a clip cut, checked against the moment's words: verbatim, card length, and the first word's index */
  const normW = (w) => String(w || "").toLowerCase().replace(/[^a-z0-9']/g, "");
  L.clipText = (c, m) => {
    const said = String((c && c.words) || "").trim();
    const cap = ((m && m.words) || []).map((w, i) => ({ n: normW(w.w), i })).filter((x) => x.n);
    const toks = said.split(/\s+/).map(normW).filter(Boolean);
    if (!toks.length || !cap.length) return null;
    for (let j = 0; j + toks.length <= cap.length; j++) {
      if (toks.every((t, k) => cap[j + k].n === t)) { const text = L.quoteText({ excerpt: said }); return text ? { text, w: cap[j].i } : null; }
    }
    return null;
  };
  /* clips the viewer made: the clip surface keeps them under "clips" in this browser as
     {moment, t0, t1, words, ratio, at}; t0 and t1 are seconds into the hearing video */
  L.clips = () => {
    const raw = store.get("clips", []);
    if (!Array.isArray(raw)) return [];
    return raw.map((c) => {
      if (!c || typeof c !== "object") return null;
      const mid = String(c.moment || c.ref || "");
      if (!mid) return null;
      const m = db(() => SG.db.moment(/^moment:/.test(mid) ? mid : "moment:" + mid), null);
      if (!m) return null;
      const v = L.clipText(c, m);
      const text = v ? v.text : L.quoteText(m);
      const cut = Number.isFinite(c.t0) && Number.isFinite(c.t1) && c.t1 > c.t0 ? Math.round((c.t1 - c.t0) * 1000) : null;
      /* the day heading over the viewer's clips cites the cut (demo:clip-by-you: the clock when the viewer cut it, FC38),
         not the Tuesday moment it was cut from; a clip with no cut time keeps the moment's day and records */
      const byYou = Number.isFinite(ms(c.at)) && ids("demo:clip-by-you").length > 0;
      return text ? { clip: c, moment: m, text, w: v ? v.w : null, cut, at: Number.isFinite(ms(c.at)) ? c.at : m.at, src: byYou ? ["demo:clip-by-you"] : real(m.src) } : null;
    }).filter(Boolean).sort((a, b) => ms(b.at) - ms(a.at));
  };
  /* Today, Yesterday, then the weekday; the heading cites the records it groups */
  L.byDay = (items) => {
    const today = ymd(now()), yest = ymd(now() - 864e5);
    const groups = [];
    for (const it of items || []) {
      const d = ymd(it.at);
      let g = groups.find((x) => x.date === d);
      if (!g) {
        const label = d === today ? "Today" : d === yest ? "Yesterday" : new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" }).format(new Date(ms(it.at)));
        g = { date: d, label, items: [], src: [] };
        groups.push(g);
      }
      g.items.push(it);
      g.src = ids(g.src, it.src);
    }
    return groups;
  };

  /* invites and the firm's own notes on a report: this browser only, nothing is sent */
  L.invites = () => { const v = store.get("team_invites", []); return Array.isArray(v) ? v.filter((x) => x && x.email) : []; };
  L.addInvite = (email, role) => {
    const e = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
    const list = L.invites().filter((x) => x.email !== e);
    list.push({ email: e, role: L.roleWord(role), at: now() });
    store.set("team_invites", list);
    return true;
  };
  L.revokeInvite = (email) => { const list = L.invites(); store.set("team_invites", list.filter((x) => x.email !== email)); return list.find((x) => x.email === email) || null; };
  L.restoreInvite = (inv) => { if (!inv) return; const list = L.invites().filter((x) => x.email !== inv.email); list.push(inv); store.set("team_invites", list); };

  /* ---------- account access: the organization's members, its invitations, and the people outside it who get its
     alerts or review its bills. A signed-in organization reads GET /org/access-roster; a server without it (404) or a
     personal account draws from what this page already knows (Clerk's members, the watch lists' routing, the feedback
     requests). The sample account's are demo records, kept on this device. ---------- */
  const prov = () => SG.prov || (window.__PROV__ = window.__PROV__ || {});
  const provAdd = (id, o) => { const p = prov(); if (p && !p[id]) p[id] = o; return id; };
  const AXS = {
    demo: () => provAdd("demo:team-access", { kind: "demo", title: "Sample organization access", note: "Made-up members, invitations, alert recipients and reviewers for the sample firm. Sign in to see your own organization." }),
    live: () => provAdd("account:team-access", { kind: "account", title: "Your organization's members and invitations", tool: "GET /org/access-roster" }),
    local: () => provAdd("setting:team-access", { kind: "setting", title: "Your organization's members, from your sign-in", tool: "SG.auth.members" }),
  };
  /* W106F: two roles to pick, Admin and Team Leader (who leads chosen watch lists). Outside reviewers are not members:
     they get review links. A stored role never changes until an admin picks a new one */
  L.LEADER = "Team Leader";
  L.ROLES = ["Admin", L.LEADER];
  /* W106H: the service's three tiers (team_roles.py): admin, editor and team_leader. A stored viewer reads as a Team
     Leader there too. A roster row's tier wins over its role; an editor the roster names keeps Editor on its own picker */
  L.roleWord = (r) => {
    const s = String(r || "").toLowerCase().replace(/^org:/, "").replace(/\s+/g, "_");
    return s === "admin" || s === "owner" ? "Admin" : s === "editor" ? "Editor" : L.LEADER;
  };
  /* the service's word: Team Leader goes as "team_leader", the scoped tier that reads only the lists an admin gives it */
  L.roleKey = (r) => { const w = L.roleWord(r); return w === L.LEADER ? "team_leader" : w.toLowerCase(); };
  const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim());
  const AX = { key: "", state: "idle", mode: "", roster: null, pol: null, rowErr: {}, links: {}, busy: {}, q: "", lead: {} };
  const axKey = () => (L.account() ? `${SG.account.id}:${SG.account.org || "-"}` : "sample");
  const WS = () => SG.workspace || null;
  const emitAccess = (what) => { if (SG.emit) SG.emit("team:access", { what }); };
  const reset = () => { const k = axKey(); if (AX.key !== k) Object.assign(AX, { key: k, state: "idle", mode: "", roster: null, pol: null, rowErr: {}, links: {}, busy: {}, q: "", lead: {} }); };
  /* the organization's admin: a signed-in admin of an organization workspace; the sample firm's partner on the sample account */
  L.accessAdmin = () => (L.account()
    ? !!(WS() && WS().isOrg() && WS().canAdmin())
    : !!(SG.db && SG.db.team && SG.db.team.firm && can("team")));
  const arr = (x) => (Array.isArray(x) ? x : []);
  const normRoster = (b) => ({
    members: arr(b.members).filter((m) => m && m.user_id).map((m) => ({ uid: String(m.user_id), name: String(m.name || m.email || ""), email: String(m.email || ""),
      role: L.roleWord(m.tier || (/^(org:)?(member|editor)$/i.test(String(m.role || "")) ? "team_leader" : m.role)), last: m.last_active_at ? ms(m.last_active_at) : null, known: true, channels: m.alert_channels })),
    invitations: arr(b.invitations).filter((x) => x && x.email && (!x.status || /^(pending|sent|open)$/.test(String(x.status)))).map((x) => ({ id: String(x.id || x.email), email: String(x.email), role: L.roleWord(x.role), at: x.created_at ? ms(x.created_at) : null })),
    recipients: arr(b.alert_recipients).filter((x) => x && x.email).map((x) => ({ email: String(x.email), lists: arr(x.lists).map((l) => (typeof l === "string" ? l : (l && (l.name || l.id)) || "")).filter(Boolean) })),
    reviewers: arr(b.guest_reviewers).filter((x) => x && (x.name || x.email)).map((x) => ({ name: String(x.name || x.email), email: String(x.email || ""), bills: Number(x.bill_count) || 0, status: String(x.latest_status || "") })),
  });
  L.accessLoad = async (force) => {
    reset();
    if (!force && AX.state !== "idle") return;
    const k = AX.key;
    AX.state = "loading";
    const pol = SG.alertPolicy && typeof SG.alertPolicy.members === "function" ? SG.alertPolicy.members().catch(() => null) : Promise.resolve(null);
    let mode = L.account() ? "local" : "demo", roster = null;
    if (L.account() && SG.platform && SG.platform.signedIn && SG.platform.signedIn()) {
      try { if (WS() && WS().ready) await WS().ready(); } catch (e) { /* the workspace answers later */ }
      if (WS() && WS().isOrg()) {
        const r = await SG.platform.get("/org/access-roster");
        if (r.ok && r.body && Array.isArray(r.body.members) && r.body.members.length) { roster = normRoster(r.body); mode = "live"; }
      }
    }
    const p = await pol;
    if (AX.key !== k) return;
    Object.assign(AX, { state: "ready", mode, roster, pol: p && Array.isArray(p.members) ? p : null });
    emitAccess("load");
  };
  /* a member's alert channels from the roster ({email: true} or ["email"] or {email: {ready, blocked}}) */
  const chans = (c) => {
    const one = (k) => {
      if (Array.isArray(c)) return { ready: c.includes(k), blocked: false };
      const v = c && typeof c === "object" ? c[k] : null;
      return v && typeof v === "object" ? { ready: !!v.ready, blocked: !!v.blocked } : { ready: !!v, blocked: false };
    };
    return c ? { email: one("email"), sms: one("sms"), push: one("push") } : null;
  };
  /* demo: how long ago each sample teammate was last in, in minutes (the viewer is in now) */
  const DEMO_AGO = [0, 38, 190, 1680, 4400];
  const demoRoles = () => { const v = store.get("team_roles", {}); return v && typeof v === "object" ? v : {}; };
  const demoGone = () => { const v = store.get("team_removed", []); return Array.isArray(v) ? v : []; };
  const SEED_INVITE = { id: "demo-invite-analyst", email: "new.analyst@larkspur.example", role: "Team Leader", ago: 26 * 60 };
  const seedGone = () => !!store.get("team_seed_invite_gone", false);
  const DEMO_RECIPIENTS = [{ email: "board.chair@example.org", n: [0] }, { email: "comms.lead@example.org", n: [0, 1] }];
  const lists = () => db(() => (SG.lane.college && SG.lane.college.ready() ? SG.lane.college.lists() : []), []) || [];
  /* email-only recipients on the watch lists' alert routing (SG.lane.amendAlerts), one row per address */
  const routedRecipients = () => {
    const AA = SG.lane && SG.lane.amendAlerts, out = new Map();
    if (!AA || typeof AA.routing !== "function") return [];
    lists().forEach((l) => db(() => AA.routing(l.id).added, []).forEach((p) => {
      if (!p || !p.email) return;
      const e = String(p.email).toLowerCase(), r = out.get(e) || { email: e, name: p.name || "", lists: [], src: [] };
      r.lists.push(l.name); r.src.push(l.src);
      out.set(e, r);
    }));
    return [...out.values()];
  };
  /* outside reviewers: the people your feedback requests went to (signed in), the sample desk's sends (sample account) */
  const localReviewers = () => {
    const out = new Map();
    const add = (key, o) => { const r = out.get(key) || { name: o.name, email: o.email || "", bills: new Set(), status: "", at: -Infinity, src: [] }; (o.keys || []).forEach((x) => r.bills.add(x)); if (o.at >= r.at) { r.at = o.at; r.status = o.status; } if (o.src) r.src.push(o.src); out.set(key, r); };
    if (L.account()) {
      const F = SG.lane && SG.lane.feedback;
      db(() => F.requests(), []).forEach((r) => (r.people || []).forEach((p) => {
        if (!p || p.revoked || !(p.name || p.email)) return;
        add(String(p.email || p.name).toLowerCase(), { name: p.name || p.email, email: p.email, keys: [r.key], at: ms(r.at) || 0, status: db(() => F.state(r, p).text, ""), src: r.src });
      }));
    } else {
      const C = SG.lane && SG.lane.college;
      if (C && C.ready()) db(() => C.sends(), []).forEach((s) => {
        if (!s || s.revoked || !s.reviewer) return;
        add(String(s.reviewer.name).toLowerCase(), { name: s.reviewer.name, keys: s.keys, at: s.at, status: db(() => C.sendState(s).text, ""), src: s.reviewer.src || s.src });
      });
    }
    return [...out.values()].map((r) => ({ name: r.name, email: r.email, bills: r.bills.size, status: r.status, src: r.src }));
  };
  /* one snapshot the page draws from: members (the viewer first), invitations, recipients, reviewers, and the mode */
  L.access = () => {
    reset();
    if (AX.state === "idle") L.accessLoad();
    const pol = AX.pol ? AX.pol.members : [];
    const polOf = (uid, email) => pol.find((m) => String(m.id) === String(uid)) || (email ? pol.find((m) => m.email && m.email.toLowerCase() === email.toLowerCase()) : null) || null;
    const me = T().me || {}, mine = L.account() ? SG.account.id : me.id;
    let members = [], invitations = [], recipients = [], reviewers = [], src;
    if (AX.mode === "live" && AX.roster) {
      src = AXS.live();
      const R = AX.roster;
      members = R.members.map((m) => ({ ...m, id: m.uid === mine ? me.id : "member:" + m.uid, me: m.uid === mine, src }));
      invitations = R.invitations.map((x) => ({ ...x, src }));
      recipients = R.recipients.map((x) => ({ ...x, src }));
      reviewers = R.reviewers.map((x) => ({ ...x, src }));
    } else if (L.account()) {
      src = AXS.local();
      members = L.people().map((p) => {
        const uid = p.id === me.id ? mine : String(p.id).replace(/^member:/, "");
        return { uid, id: p.id, name: p.name, email: p.email || (p.id === me.id ? SG.account.email || "" : ""), role: L.roleWord(p.role), last: null, me: p.id === me.id, src };
      });
      recipients = routedRecipients();
      reviewers = localReviewers();
    } else {
      src = AXS.demo();
      const t0 = now(), roles = demoRoles(), gone = new Set(demoGone());
      members = (T().teammates || []).filter((p) => !gone.has(p.id)).map((p, i) => ({
        uid: p.id, id: p.id, name: p.name, email: `${first(p.name).toLowerCase()}@larkspur.example`, role: roles[p.id] || (p.id === me.id ? "Admin" : L.LEADER),
        last: t0 - (DEMO_AGO[i] == null ? 6000 : DEMO_AGO[i]) * 6e4, me: p.id === me.id, covers: p.covers, initials: p.initials, src: ids(p.src, src),
      }));
      invitations = (seedGone() ? [] : [{ id: SEED_INVITE.id, email: SEED_INVITE.email, role: SEED_INVITE.role, at: t0 - SEED_INVITE.ago * 6e4, seed: true }])
        .concat(L.invites().map((x) => ({ id: x.email, email: x.email, role: L.roleWord(x.role), at: x.at })))
        .filter((x, i, all) => all.findIndex((y) => y.email === x.email) === i).map((x) => ({ ...x, src }));
      recipients = routedRecipients();
      if (!recipients.length) {
        const ls = lists();
        recipients = ls.length ? DEMO_RECIPIENTS.map((r) => ({ email: r.email, lists: r.n.map((i) => ls[i] && ls[i].name).filter(Boolean), src: ids(src, r.n.map((i) => ls[i] && ls[i].src)) })) : [];
      }
      reviewers = localReviewers();
    }
    members = members.map((m) => {
      const p = polOf(m.uid, m.email);
      return { ...m, initials: m.initials || (p && p.initials) || "", status: p ? p.status : "", channels: chans(m.channels) || (p ? p.channels : null), role: L.roleWord(m.role) };
    }).sort((a, b) => (a.me ? -1 : b.me ? 1 : a.name.localeCompare(b.name)));
    return { mode: AX.mode || (L.account() ? "local" : "demo"), state: AX.state, members, invitations, recipients, reviewers, src, admin: L.accessAdmin(), demo: !L.account() };
  };
  /* ---------- W106F: the watch lists a Team Leader leads ----------
     Signed in to an organization with the live roster: GET /org/members/{user_id}/watch-lists (an admin, or the
     member themselves) and PUT the same path with {scoped, list_ids} (an admin). The sample account keeps its picks on
     this device as demo records. Anywhere else (no platform, a personal account) the lists are not shown. */
  const LEAD_DEMO = "team_leader_lists";
  const LEADS = {
    live: () => provAdd("account:team-lead-lists", { kind: "account", title: "The watch lists each Team Leader leads", tool: "GET /org/members/{user_id}/watch-lists" }),
    demo: () => provAdd("demo:team-lead-lists", { kind: "demo", title: "Sample Team Leader lists", note: "Made-up list assignments for the sample firm. Sign in to assign your own." }),
  };
  const demoLeads = () => { const v = store.get(LEAD_DEMO, null); return v && typeof v === "object" && !Array.isArray(v) ? v : null; };
  /* the organization's watch lists, A to Z */
  L.leadLists = () => {
    const C = SG.lane && SG.lane.college, ls = lists();
    const sorted = C && typeof C.alphaLists === "function" ? db(() => C.alphaLists(ls), ls) : ls.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base", numeric: true }));
    return (sorted || []).map((l) => ({ id: String(l.id), name: String(l.name || ""), src: l.src }));
  };
  /* the sample firm: the first teammate leads the first list until the reader picks */
  const seedLead = (uid) => {
    const me = T().me || {}, mate = (T().teammates || []).find((p) => p.id !== me.id), ls = L.leadLists();
    return mate && mate.id === uid && ls[0] ? [ls[0].id] : [];
  };
  L.leadOn = () => (L.account() ? AX.mode === "live" : true);
  const leadLoad = async (uid) => {
    const k = AX.key;
    AX.lead[uid] = { state: "loading", ids: [] };
    const r = await SG.platform.get(`/org/members/${encodeURIComponent(uid)}/watch-lists`);
    if (AX.key !== k) return;
    const b = r.ok && r.body && typeof r.body === "object" ? r.body : null;
    AX.lead[uid] = b ? { state: "ready", ids: arr(b.list_ids).map(String), scoped: !!b.scoped }
      : { state: r.status === 404 || r.error === "feature_not_entitled" ? "off" : "error", ids: [] };
    emitAccess("lead");
  };
  /* {state: loading|ready|error, ids, names, other, demo, src} for a Team Leader row, or null when lists are not shown */
  L.lead = (m) => {
    if (!m || m.role !== L.LEADER || !L.leadOn()) return null;
    const known = new Map(L.leadLists().map((l) => [l.id, l]));
    const shape = (x, src, demo) => {
      const ids0 = arr(x.ids), on = ids0.filter((id) => known.has(id));
      return { state: x.state, ids: ids0, names: on.map((id) => known.get(id).name), other: ids0.length - on.length, demo, src };
    };
    if (!L.account()) {
      const all = demoLeads();
      return shape({ state: "ready", ids: all && Array.isArray(all[m.uid]) ? all[m.uid].map(String) : seedLead(m.uid) }, LEADS.demo(), true);
    }
    if (!(L.accessAdmin() || m.me)) return null;
    if (!AX.lead[m.uid] && SG.platform && typeof SG.platform.get === "function") leadLoad(m.uid);
    const x = AX.lead[m.uid] || { state: "loading", ids: [] };
    return x.state === "off" ? null : shape(x, LEADS.live(), false);
  };
  /* save the lists a Team Leader leads. A list the service holds that this page cannot see stays on */
  L.accessLead = async (uid, chosen) => {
    const m = L.access().members.find((x) => x.uid === uid);
    if (!m) return { ok: false, error: "That member is gone." };
    const known = new Set(L.leadLists().map((l) => l.id));
    const pick = [...new Set(arr(chosen).map(String).filter((id) => known.has(id)))];
    if (!L.account()) {
      store.set(LEAD_DEMO, { ...(demoLeads() || {}), [uid]: pick });
      emitAccess("lead");
      return { ok: true, n: pick.length };
    }
    if (!L.accessAdmin()) return { ok: false, error: "Only an admin can do that." };
    const held = arr((AX.lead[uid] || {}).ids).filter((id) => !known.has(id));
    const list_ids = [...new Set([...pick, ...held])];
    AX.busy[`lead:${uid}`] = true;
    const r = await SG.platform.put(`/org/members/${encodeURIComponent(uid)}/watch-lists`, { scoped: list_ids.length > 0, list_ids });
    delete AX.busy[`lead:${uid}`];
    if (r.error === "feature_not_entitled") return { ok: false, error: "Watch-list assignments are not part of this plan." };
    if (!r.ok) {
      return { ok: false, error: r.status === 422 && (r.code === "unknown_lists" || (r.body && r.body.detail && r.body.detail.code === "unknown_lists"))
        ? "One of those watch lists is not saved to your organization yet. Try again in a minute." : L.accessError(r) };
    }
    const b = r.body && typeof r.body === "object" ? r.body : {};
    AX.lead[uid] = { state: "ready", ids: Array.isArray(b.list_ids) ? b.list_ids.map(String) : list_ids, scoped: b.scoped != null ? !!b.scoped : list_ids.length > 0 };
    emitAccess("lead");
    return { ok: true, n: AX.lead[uid].ids.length };
  };

  /* ---------- W106F: Outside reviewers, read only: every review link sent, who to, for which bill, when and where it
     stands. Signed in: the organization's feedback requests (SG.lane.feedback), plus any guest reviewer the live roster
     names that this device has no request for. The sample account: the sample desk's sends (demo records). ---------- */
  const billId = (k) => String(k || "").split(":")[1] || String(k || "");
  const billHref = (k) => db(() => SG.lane.college.route(k), "") || "";
  L.reviewLog = () => {
    const out = [];
    if (L.account()) {
      const F = SG.lane && SG.lane.feedback;
      (db(() => F.requests(), []) || []).forEach((r) => (r && Array.isArray(r.people) ? r.people : []).forEach((p, i) => {
        if (!p || !(p.name || p.email)) return;
        const st = db(() => F.state(r, p), null) || {};
        out.push({ id: `${r.id || r.key}:${p.id || p.email || i}`, name: String(p.name || p.email), email: String(p.email || ""), bills: r.key ? [{ id: billId(r.key), href: billHref(r.key) }] : [],
          at: ms(r.at) || null, status: p.revoked ? "Link closed" : st.text || "", tone: p.revoked ? "new" : st.tone || "", src: r.src || "setting:feedback" });
      }));
      if (AX.mode === "live" && AX.roster) {
        const seen = new Set(out.map((x) => (x.email || x.name).toLowerCase()));
        AX.roster.reviewers.forEach((x, i) => {
          if (seen.has((x.email || x.name).toLowerCase())) return;
          out.push({ id: `roster:${i}`, name: x.name, email: x.email, bills: [], count: x.bills, at: null, status: x.status, tone: "", src: AXS.live() });
        });
      }
    } else {
      const C = SG.lane && SG.lane.college;
      if (C && C.ready()) (db(() => C.sends(), []) || []).forEach((x) => {
        if (!x || !x.reviewer) return;
        const st = x.revoked ? { text: "Link closed", tone: "new" } : db(() => C.sendState(x), null) || {};
        out.push({ id: String(x.id), name: String(x.reviewer.name || ""), email: String(x.reviewer.office || ""), bills: (x.keys || []).map((k) => ({ id: billId(k), href: billHref(k) })),
          at: Number.isFinite(x.at) ? x.at : null, status: st.text || "", tone: st.tone || "", src: x.reviewer.src || x.src });
      });
    }
    return out.sort((a, b) => (b.at || 0) - (a.at || 0));
  };
  L.accessErr = (uid) => AX.rowErr[uid] || "";
  L.accessLink = (uid) => { const l = AX.links[uid]; return l && (!l.until || l.until > Date.now()) ? l.url : ""; };
  L.accessQuery = (q) => { if (q != null) AX.q = String(q); return AX.q; };
  /* the service's answer as words for the person who pressed the button */
  /* a refused invite says why in the server's words (already_member, invitation_exists, domain_blocked, role_unavailable) */
  const saidWhy = (r) => { const d = r && [400, 409, 422].includes(r.status) && r.body && r.body.detail; return d && typeof d.message === "string" ? d.message.trim() : ""; };
  L.accessError = (r) => (r && r.status === 409 && r.code === "last_admin" ? "Keep at least one admin."
    : saidWhy(r) ? saidWhy(r)
    : r && r.status === 404 ? "Member management is not enabled on this server yet."
      : r && r.status === 403 ? "Only an admin can do that."
        : r && r.status === 0 ? "No connection. Try again." : "Not saved. Try again.");
  const writes = () => L.account();
  const refresh = () => { if (AX.mode === "live") L.accessLoad(true); else emitAccess("write"); };
  const adminsLeft = (uid) => L.access().members.filter((m) => m.role === "Admin" && m.uid !== uid).length;
  L.accessInvite = async (email, role) => {
    const e = String(email || "").trim().toLowerCase();
    if (!e) return { ok: false, error: "Enter an email address." };
    if (!okEmail(e)) return { ok: false, error: "Check the email address." };
    const word = L.roleWord(role);
    if (!writes()) { L.addInvite(e, word); if (e === SEED_INVITE.email) store.set("team_seed_invite_gone", false); emitAccess("invite"); return { ok: true, email: e, role: word }; }
    const r = await SG.platform.post("/org/invitations", { email: e, role: L.roleKey(word) });
    if (!r.ok) return { ok: false, error: L.accessError(r) };
    if (AX.roster) {
      const b = r.body && typeof r.body === "object" ? r.body : {};
      AX.roster.invitations = AX.roster.invitations.filter((x) => x.email !== e).concat([{ id: String(b.id || e), email: e, role: word, at: b.created_at ? ms(b.created_at) : Date.now() }]);
    }
    refresh();
    return { ok: true, email: e, role: word };
  };
  /* W98C (issues 94 and 80): one invitation's Resend and Revoke. While either runs the row's buttons are busy
     (L.inviteBusy), a refusal stays on the row in plain words (L.inviteErr), and an invitation the service no longer
     holds as pending (revoked or accepted from another tab, by another admin, or by the invitee) leaves the list. */
  const IK = (id) => `inv:${id}`;
  L.INVITE_GONE = "Invitation already revoked or accepted";
  L.inviteBusy = (id) => AX.busy[IK(id)] || "";
  L.inviteErr = (id) => AX.rowErr[IK(id)] || "";
  const inviteGone = (r) => !!r && (r.code === "invitation_not_found" || r.code === "already_revoked");
  /* a refused invitation write as words the admin can act on: the service's own when it gave any */
  const inviteError = (r, verb) => {
    const d = r && r.body && r.body.detail;
    if (d && typeof d.message === "string" && d.message.trim()) return d.message.trim();
    return !r || r.status === 0 ? "No connection. Check it and try again."
      : r.status === 403 ? "Only an admin can do that."
        : r.status === 429 ? "Too many tries just now. Wait a minute, then try again."
          : r.status === 404 ? `This server cannot ${verb} invitations yet.`
            : r.status >= 500 ? "The sign-in service did not answer. Try again in a moment."
              : `Could not ${verb} the invitation. Try again.`;
  };
  const dropInvite = (id) => { if (AX.roster) AX.roster.invitations = AX.roster.invitations.filter((x) => x.id !== id); delete AX.rowErr[IK(id)]; };
  L.accessRevoke = async (id) => {
    const inv = L.access().invitations.find((x) => x.id === id);
    if (!inv) return { ok: false, error: "That invitation is gone." };
    if (!writes()) {
      if (inv.seed) store.set("team_seed_invite_gone", true); else L.revokeInvite(inv.email);
      emitAccess("revoke");
      return { ok: true, inv };
    }
    if (AX.busy[IK(id)]) return { ok: false, busy: true };
    AX.busy[IK(id)] = "revoke";
    delete AX.rowErr[IK(id)];
    const r = await SG.platform.post(`/org/invitations/${encodeURIComponent(id)}/revoke`, {});
    delete AX.busy[IK(id)];
    if (r.error === "feature_not_entitled") { emitAccess("revoke"); return r; }
    /* a 404 that is not the bare "no such route" is the invitation's own, as already_revoked is: the row is stale */
    const gone = inviteGone(r) || (r.status === 404 && r.code !== "Not Found");
    if (!r.ok && !gone) { AX.rowErr[IK(id)] = inviteError(r, "revoke"); emitAccess("revoke"); return { ok: false, error: AX.rowErr[IK(id)] }; }
    dropInvite(id);
    refresh();
    return { ok: true, inv, gone };
  };
  /* Resend: the service revokes the pending invitation and sends a new one to the same address and role, so the row
     comes back with a new id and today's date. A refusal after the old one was revoked shows on a fresh roster. */
  L.accessResend = async (id) => {
    const inv = L.access().invitations.find((x) => x.id === id);
    if (!inv) return { ok: false, error: "That invitation is gone." };
    if (!writes()) return { ok: true, email: inv.email, sample: true };
    if (AX.busy[IK(id)]) return { ok: false, busy: true };
    AX.busy[IK(id)] = "resend";
    delete AX.rowErr[IK(id)];
    const r = await SG.platform.post(`/org/invitations/${encodeURIComponent(id)}/resend`, {});
    delete AX.busy[IK(id)];
    if (r.error === "feature_not_entitled") { emitAccess("resend"); return r; }
    if (r.ok) {
      const b = r.body && typeof r.body === "object" ? r.body : {};
      if (AX.roster) AX.roster.invitations = AX.roster.invitations.map((x) => (x.id === id ? { ...x, id: String(b.id || id), at: b.created_at ? ms(b.created_at) : Date.now() } : x));
      refresh();
      return { ok: true, email: inv.email };
    }
    if (inviteGone(r)) { dropInvite(id); refresh(); return { ok: false, gone: true, error: L.INVITE_GONE }; }
    AX.rowErr[IK(id)] = inviteError(r, "resend");
    refresh();
    return { ok: false, error: AX.rowErr[IK(id)] };
  };
  /* undo a revoke: the sample account's only (a revoked invitation on the service is gone; invite again) */
  L.accessUnrevoke = (inv) => {
    if (!inv || writes()) return;
    if (inv.seed) store.set("team_seed_invite_gone", false); else L.restoreInvite({ email: inv.email, role: inv.role, at: inv.at });
    emitAccess("revoke");
  };
  L.accessRole = async (uid, role) => {
    const m = L.access().members.find((x) => x.uid === uid), word = L.roleWord(role);
    delete AX.rowErr[uid];
    if (!m || m.role === word) { emitAccess("role"); return { ok: true }; }
    const fail = (error) => { AX.rowErr[uid] = error; emitAccess("role"); return { ok: false, error }; };
    if (!writes()) {
      if (m.role === "Admin" && !adminsLeft(uid)) return fail("Keep at least one admin.");
      store.set("team_roles", { ...demoRoles(), [uid]: word });
      emitAccess("role");
      return { ok: true };
    }
    AX.busy[uid] = true;
    const r = await SG.platform.patch(`/org/members/${encodeURIComponent(uid)}/role`, { role: L.roleKey(word) });
    delete AX.busy[uid];
    if (!r.ok) return fail(L.accessError(r));
    if (AX.roster) AX.roster.members = AX.roster.members.map((x) => (x.uid === uid ? { ...x, role: word } : x));
    refresh();
    return { ok: true };
  };
  L.accessRemove = async (uid) => {
    const m = L.access().members.find((x) => x.uid === uid);
    if (!m) return { ok: false, error: "That member is gone." };
    delete AX.rowErr[uid];
    if (!writes()) {
      if (m.role === "Admin" && !adminsLeft(uid)) return { ok: false, error: "Keep at least one admin." };
      store.set("team_removed", demoGone().concat([uid]));
      emitAccess("remove");
      return { ok: true, member: m };
    }
    const r = await SG.platform.del(`/org/members/${encodeURIComponent(uid)}`);
    if (!r.ok) return { ok: false, error: L.accessError(r) };
    if (AX.roster) AX.roster.members = AX.roster.members.filter((x) => x.uid !== uid);
    refresh();
    return { ok: true, member: m };
  };
  L.accessSignin = async (uid) => {
    const m = L.access().members.find((x) => x.uid === uid);
    if (!m) return { ok: false, error: "That member is gone." };
    if (!writes()) return { ok: true, email: m.email, url: "" };
    const r = await SG.platform.post(`/org/members/${encodeURIComponent(uid)}/signin-link`, { send_email: true });
    if (!r.ok) { AX.rowErr[uid] = L.accessError(r); emitAccess("signin"); return { ok: false, error: AX.rowErr[uid] }; }
    const b = r.body && typeof r.body === "object" ? r.body : {};
    delete AX.rowErr[uid];
    if (b.url) AX.links[uid] = { url: String(b.url), until: Number(b.expires_in_seconds) > 0 ? Date.now() + Number(b.expires_in_seconds) * 1000 : 0 };
    emitAccess("signin");
    return { ok: true, email: m.email, url: b.url ? String(b.url) : "", emailed: b.emailed !== false };
  };
  if (typeof SG.on === "function") {
    /* another account, organization or policy answer: read the roster again */
    SG.on("workspace", (e) => { if (e && e.what && e.what !== "me") return; if (AX.state !== "loading") { AX.state = "idle"; L.accessLoad(); } });
    SG.on("alert-policy", (e) => { if (e && e.what === "reset" && AX.state !== "loading") { AX.state = "idle"; L.accessLoad(); } });
  }
  L.firmNotes = (id) => { const c = L.client(id); const all = store.get("team_notes", {}) || {}; return (c && typeof all[c.id] === "string" && all[c.id]) || ""; };
  L.setFirmNotes = (id, text) => { const c = L.client(id); if (!c) return; const all = store.get("team_notes", {}) || {}; all[c.id] = String(text || "").slice(0, 4000); store.set("team_notes", all); };

  /* ---------- small words ---------- */
  /* rule 57: a seat the team has not marked is "unmarked"; a seat missing from the roll call says so, never "unknown" */
  const POS_WORD = { yes: "voted yes", no: "voted no", not_voting: "did not vote", excused: "excused", present: "voted present", unknown: "not in the roll call" };
  const EXP_WORD = { yes: "counted yes", no: "counted no", unknown: "unmarked", none: "unmarked" };
  L.movedText = (mv) => `${EXP_WORD[mv.expected] || "counted " + mv.expected}, ${POS_WORD[mv.actual] || mv.actual}`;

  /* ---------- page parts shared by #/team and #/report ---------- */
  /* a section: the shared heading, an optional aside (a link or one button), the body; nothing when the body is empty */
  L.sec = (title, body, o = {}) => (body
    ? `<section class="pg-sec tm-sec${o.cls ? " " + o.cls : ""}" aria-label="${esc(title)}"${o.key ? ` data-tm-sec="${esc(o.key)}"` : ""}${o.flag ? " data-mark-scope" : ""}>` +
      /* the kit's section head (ui.section): the h2, the flag beside it, the aside at the row's end */
      `<div class="pg-sec-h"><h2 class="sg-sec"${tag(o.titleSrc)}>${esc(title)}</h2>${o.flag ? ui.flag(o.flag) : ""}` +
      (o.aside ? `<span class="tm-sec-aside">${o.aside}</span>` : "") + `</div>${body}</section>`
    : "");
  /* the clock's record, for words that come from it ("now" and the week) */
  L.clockSrc = () => ids(db(() => SG.db.clock.src, null));
  /* the viewer's last check ("since Tue 8:40 AM"): a setting, cited to its own entry, never to the clock's calibration */
  L.sinceSrc = () => { const l = ids(db(() => SG.db.clock.last_checked_src, null), "demo:last-checked"); return l.length ? l : L.clockSrc(); };
  /* a saved record as a feed row: the vote's tally or the speaker's face and who saved it */
  L.savedRow = (s) => {
    if (!s || !s.ref) return null;
    const by = L.mate(s.by);
    let tile = { icon: "save-on", tone: "slate" }, title = null;
    if (/^vote:/.test(s.ref)) {
      const v = db(() => SG.db.vote(s.ref), null);
      if (v && v.tally) tile = { kind: "vote", yes: v.tally.yes, no: v.tally.no, tone: "slate", src: ids(v.src, v.id) };
    } else if (/^moment:/.test(s.ref)) {
      const m = db(() => SG.db.moment(s.ref), null);
      if (m && m.speaker) {
        tile = { kind: "face", person: m.speaker, tone: "photo", src: ids(m.speaker_src) };
        /* the same name the quote card prints: "Rep. Ryan Rose, Joint Budget Committee" */
        const who = m.speaker.display_name || m.speaker_name;
        if (who && m.hearing_title) title = { text: `${L.nbName(who)}, ${m.hearing_title}`, src: real(s.ref, m.speaker_src, m.hearing_ref) };
      }
    }
    title = title || { text: s.title || db(() => SG.db.title(s.ref), s.ref), src: ids(s.ref) };
    /* rule 26, once: the lamp tile carries the tally, so the title does not say it again ("HB1001 passed House") */
    if (tile.kind === "vote" && title.text) {
      const cut = String(title.text).replace(new RegExp(`[\\s,]*\\b${tile.yes}\\s*(?:-|to)\\s*${tile.no}\\s*$`), "");
      if (cut) title = { ...title, text: cut };
    }
    /* a save whose page is walled off stays as a record row with no link (ui.row links through the ref) */
    const open = allow(db(() => SG.db.route(s.ref), null));
    return {
      ref: open ? s.ref : null, src: ids(s.src, s.ref), tile,
      /* "Saved by June Halvorsen" is one unit beside its time: it never wraps inside at 360 (OWN-O59) */
      kicker: { text: by ? L.nbName(`Saved by ${L.whoFull(by)}`) : "Saved", src: ids(s.src, by && by.src), at: s.at, atSrc: ids(s.src) },
      title,
    };
  };
  /* where a client's report stands: paragraphs left to review, ready, or exported */
  L.reportState = (id) => {
    const rs = L.reviewState(id), left = Math.max(0, rs.total - rs.done);
    if (rs.exported && rs.ready) return { ...rs, left, rank: 2, word: `Exported ${clock(rs.exported)}` };
    if (left) return { ...rs, left, rank: 0, word: `${left} to review` };
    return { ...rs, left, rank: 1, word: "Ready to export" };
  };

  /* ---------- helpers ---------- */

  /* rule 57: a teammate's line names the role once ("Senate floor and committees", never "Senate · Senate floor and Senate
     committees"); a beat that does not start with the role keeps it in front ("Local · Pope County and Russellville") */
  L.roleLine = (p) => {
    const r = String((p && p.role) || "").trim(), c = String((p && p.covers) || "").trim();
    if (!r || !c) return r || c;
    const w = r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!new RegExp(`^${w}\\b`, "i").test(c)) return `${r} · ${c}`;
    return c.replace(new RegExp(`(\\band )${w} `, "gi"), "$1");
  };
  /* initials tile for a teammate in that teammate's own hue (kit-ui's SG.ui.teamHue, one hue per person everywhere).
     A lane helper, so it never replaces kit-ui's SG.ui.initials; it adds a name label and initials for a pending invite. */
  L.initials = (p, o = {}) => {
    if (!p) return "";
    const ini = p.initials || String(p.name || p.email || "").split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    const size = o.size === "md" ? " sg-initials--md" : o.size === "lg" ? " sg-initials--lg" : "";
    const hue = typeof ui.teamHue === "function" ? ` sg-hue--${ui.teamHue(p)}` : "";
    const a11y = o.label ? ` role="img" aria-label="${esc(o.label)}"` : ' aria-hidden="true"';
    return `<span class="sg-initials${size}${hue} tm-ini"${tag(p.src)}${a11y}>${esc(ini)}</span>`;
  };

  /* one member row: initials, name, beat; "You" for the viewer; a pending invite shows the address and its access */
  ui.teamPerson = (p, o = {}) => {
    if (!p) return "";
    if (p.pending || (p.email && !p.name)) {
      return `<div class="tm-person" data-state="pending" data-ui>` +
        `<span class="tm-ini-pend" aria-hidden="true">${ui.icon("person")}</span>` +
        `<span class="tm-person-txt"><span class="tm-person-name">${esc(p.email)}</span><span class="tm-person-role">Invited · ${esc(p.role || "Member")}</span></span>` +
        `${o.action || ""}</div>`;
    }
    const role = L.roleLine(p);
    /* the members this teammate holds, by last name: up to three named, or two and how many more (two lines at most in a rail) */
    const hs = can("whip") ? o.holds || [] : [], keep = hs.length > 3 ? 2 : 3, shown = hs.slice(0, keep), rest = hs.slice(keep);
    const names = shown.map((h) => `<span${tag(h.src)} title="${esc(h.full)}">${esc(h.name)}</span>`);
    const holds = hs.length ? `<span class="tm-person-holds"><span data-ui>Assigned: </span>` +
      (rest.length ? names.join(", ") + `<span${tag(rest.map((h) => h.src))}> and ${rest.length} more</span>`
        : names.length > 1 ? names.slice(0, -1).join(", ") + `<span data-ui> and </span>` + names[names.length - 1] : names[0]) + `</span>` : "";
    return `<div class="tm-person"${srcA(p.src)}>${L.initials(p, { size: "md" })}` +
      /* "You" rides the name's line, so the beat and the assigned names get the row's full width */
      `<span class="tm-person-txt"><span class="tm-person-top"><span class="tm-person-name"${tag(p.src)}>${esc(p.name)}</span>${o.me ? `<span class="tm-you" data-ui>You</span>` : ""}</span>` +
      `${role ? `<span class="tm-person-role"${tag(p.src)}>${esc(role)}</span>` : ""}${holds}</span>${o.action || ""}</div>`;
  };

  /* a count the team is running: the team's own count against the votes needed over the one roll-call arc (SG.ui.rollCall):
     before the vote the team's marks sit in the seats over the expected vote's ghost rings; after it the recorded votes light
     the same seats. One line under the arc, from the records. */
  /* the chamber's seats as a roll not yet taken (no positions, no time), so the seats sit where the lamps will light */
  const seatsOf = (c) => ({ id: `seats:${c.ref || c.bill_ref}`, at: "", src: [],
    members: (c.members || []).map((m) => ({ legislator_id: m.legislator_id, slug: m.slug, name: m.name, last_name: m.last_name })) });
  /* the team's floor marks by seat key (legislator id), for the arc */
  const marksOf = (W) => {
    const out = {};
    if (W && W.M && W.M.marks && W.M.marks.floor) W.M.marks.floor.forEach((x, k) => { if (x && x.pos) out[k] = x.pos; });
    return out;
  };
  /* before the vote, the one line: the expected vote ("Expected 80 yes, 17 no · 51 needed").
     Where it comes from lives in Sources (the basis ids ride on data-src), not on the card. */
  const expText = (c) => {
    /* rule 67: beside "Not started" the line names the yes and no only ("Expected 80 yes, 17 no · 51 needed"); the members
       the team has not marked stay in the arc itself. That is data's default form now (READY say-expected) */
    const sd = SG.say && SG.say.of ? db(() => SG.say.of("expected", c), null) : null;
    if (sd && sd.text) return { text: sd.text, src: ids(sd.src, c.src) };
    const t = c.totals || {};
    return { text: `Expected ${t.yes} yes, ${t.no} no`, src: ids(c.src, c.basis && c.basis.src) };
  };
  /* the team's working count, from the count lane's model when it is loaded */
  L.workCount = (c) => {
    const CL = SG.lane && SG.lane.count;
    if (!c || !CL || typeof CL.model !== "function" || typeof CL.tally !== "function") return null;
    const M = db(() => CL.model(c.bill, c.chamber), null);
    const t = M && db(() => CL.tally(M, "floor"), null);
    return t ? { M, t } : null;
  };
  /* after the vote, the kicker: the bill's status and the roll call's time ("Passed both chambers · 9:17 AM") */
  L.resultKick = (st, v) => (st && st.head ? ui.kind(st.head, { src: st.src }) : "") +
    (v && v.at ? `<span class="tm-count-next"${tag(v.src, v.id)}>${esc(clock(v.at))}</span>` : "");
  /* the clock crossing a count's result vote on this tick (e.prev < vote.at <= e.now), or null */
  L.crossing = (e) => {
    if (!e || e.prev == null || e.now == null) return null;
    const a = ms(e.prev), b = ms(e.now);
    if (!(a < b)) return null;
    return L.counts().find((x) => {
      const v = x.count && x.count.result && x.count.result.vote, t = v ? ms(v.at) : NaN;
      return Number.isFinite(t) && a < t && t <= b;
    }) || null;
  };
  /* rule 36 and 37: a count's vote lands on Team from the clock, not from a repaint. The card's seats become the vote's roll
     call and land (SG.ui.rollCallPlay); the kicker turns on the clock's turn beat; on the head beat the header count turns
     and the card leaves "Counts in progress" (fade, then the cards and the section close up). o.intro() gives the header's
     new words; o.done() runs once the card has left. Returns { at, stop } or null when the card is not on screen. */
  L.landCount = (root, e, o = {}) => {
    const c = e && e.count, r = c && c.result;
    const v = r && r.vote ? db(() => SG.db.vote(r.vote.id), null) || r.vote : null;
    const btn = root && v ? [...root.querySelectorAll('[data-act="tm-count-menu"]')].find((b) => b.getAttribute("data-count") === e.key) : null;
    const card = btn && btn.closest(".tm-count"), arc = card && card.querySelector(".tm-count-arc");
    if (!card || !arc || !v.members || !v.members.length || typeof ui.rollCallPlay !== "function" || !SG.h) return null;
    const th = c.threshold || {}, W = L.workCount(c), started = !!(W && W.M && W.M.started);
    const next = SG.h(ui.rollCall(v, { count: c, marks: started ? marksOf(W) : null, needed: th.needed, neededSrc: th.src, cls: "tm-count-arc", state: "land" }));
    if (!next) return null;
    arc.replaceWith(next);
    let live = true;
    const kEl = card.querySelector(".tm-count-k");
    /* the live intro's words only (inside kit-shell's root line part, so its dot stays when the words swap) */
    const introEl = root.querySelector(".tm-intro-x") || root.querySelector(".tm-intro-t") || root.querySelector(".tm-intro > span");
    const st = L.status(c.bill_ref) || {};
    const leave = () => {
      const grid = card.parentElement, sec = card.closest("[data-tm-sec]") || grid;
      const close = () => {
        if (!live) return;
        const others = [...grid.children].filter((x) => x !== card);
        const was = new Map(others.map((x) => [x, x.getBoundingClientRect()]));
        const h0 = sec.getBoundingClientRect().height;
        card.remove();
        let end = null;
        if (!others.length) end = ui.anim(sec, [{ height: `${h0}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { dur: "dur-3", ease: "ease-out" });
        else {
          others.forEach((x) => {
            const a = was.get(x), b = x.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
            if (dx || dy) end = ui.anim(x, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { dur: "dur-3", ease: "ease-out" }) || end;
          });
          const h1 = sec.getBoundingClientRect().height;
          if (Math.abs(h0 - h1) > 1) end = ui.anim(sec, [{ height: `${h0}px` }, { height: `${h1}px` }], { dur: "dur-3", ease: "ease-out" }) || end;
        }
        const fin = () => { if (live) { live = false; if (o.done) o.done(); } };
        if (end && end.finished) end.finished.then(fin, fin); else fin();
      };
      const fade = ui.anim(card, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { dur: "dur-2", ease: "ease-out" });
      if (fade && fade.finished) fade.finished.then(close, close); else close();
    };
    const onRc = (ev) => {
      const ph = ev && ev.detail && ev.detail.phase;
      if (ph !== "head" || !live) return;
      next.removeEventListener("sg:rollcall", onRc);
      if (introEl && o.intro && typeof ui.swapText === "function") ui.swapText(introEl, o.intro());
      leave();
    };
    next.addEventListener("sg:rollcall", onRc);
    ui.rollCallPlay(next, { kicker: kEl ? [{ el: kEl, html: L.resultKick(st, v) }] : [] });
    return { at: ms(v.at), stop: () => { live = false; next.removeEventListener("sg:rollcall", onRc); } };
  };
  ui.teamCount = (e, o = {}) => {
    const c = e && e.count;
    if (!c || !c.totals || !can("whip")) return "";
    const st = L.status(c.bill_ref) || {};
    const r = c.result, th = c.threshold || {};
    const W = L.workCount(c), marks = marksOf(W);
    let kick = "", body = "", started = false;
    /* rule 13: while the vote's landing plays on screen short of its head beat, the card keeps its pre-vote state */
    const held = !!(r && r.vote && ui.landingHeld && ui.landingHeld(r.vote.id));
    if (r && r.vote && !held) {
      /* the result reads once, on the arc's own tallies (27 yes, 6 no) and its line; the kicker carries the status and the time */
      const v = db(() => SG.db.vote(r.vote.id), null) || r.vote;
      kick = L.resultKick(st, v);
      started = !!(W && W.M && W.M.started);
      body = v.members && v.members.length
        ? ui.rollCall(v, { count: c, marks: started ? marks : null, needed: th.needed, neededSrc: th.src, cls: "tm-count-arc", state: o.state })
        : "";
    } else {
      /* held: the status line already reads the result, so it waits with the seats */
      if (st.head && !held) {
        /* live: one phrase with its time, "On the Senate floor since 9:11 AM" */
        if (st.live && st.at) kick = ui.kind(/\snow$/i.test(String(st.head)) ? `${String(st.head).replace(/\s+now$/i, "")} since ${clock(st.at)}` : String(st.head), { live: true, src: st.src });
        else kick = ui.kind(st.head, { src: st.src }) + (st.next ? `<span class="tm-count-next"${tag(st.next.src)}>${esc(st.next.text)}</span>` : "");
      }
      const t = W && W.t;
      started = !!(W && W.M && W.M.started);
      const need = t && t.needed != null ? t.needed : th.needed;
      /* OWN-O62: the team's marks say whose they are, in the Count page's own words ("Team marks", "11 yes · 7 short"),
         so they never read as the record's expectation under them; "18 needed" reads once, in that Expected line */
      const saysNeed = /needed/.test(expText(c).text || "");
      const lab = `<span class="tm-count-lab" data-ui>Team marks</span>`;
      if (t && started) {
        const gap = t.has ? "Has the votes" : `${t.short}\u00a0short`;
        body = `<div class="tm-count-now"><p class="tm-count-line">${lab}<b${tag(W.M.teamSrc)}>${esc(t.yes)}\u00a0yes</b><span${tag(W.M.teamSrc, W.M.needSrc)}>${esc(gap)}</span>` +
          (need && !saysNeed ? `<span${tag(W.M.needSrc)}>${esc(need)}\u00a0needed</span>` : "") + `</p></div>`;
      } else {
        body = `<div class="tm-count-now"><p class="tm-count-line">${lab}<b${tag(e.assign && e.assign.src, W && W.M && W.M.teamSrc)}>Not started</b>` +
          (need && !saysNeed ? `<span${tag(W && W.M ? W.M.needSrc : th.src)}>${esc(need)}\u00a0needed</span>` : "") + `</p></div>`;
      }
      const label = t && started ? `Team count: ${t.yes} yes, ${t.maybe} maybe, ${t.no} no, ${t.none} unmarked. ${need} needed.` : `${(c.members || []).length} seats. Expected ${c.totals.yes} yes, ${c.totals.no} no.`;
      body += ui.rollCall(seatsOf(c), { count: c, marks: started ? marks : null, needed: need, neededSrc: W && W.M ? W.M.needSrc : th.src,
        state: "before", line: expText(c), label, cls: "tm-count-arc" });
    }
    /* live: the room at the replay minute (the latest real frame at or before it), captioned "<who or what> · <time>" */
    const still = st.live && !r ? db(() => SG.db.roomStill(c.chamber), null) : null;
    /* rule 56: one time per card. The status line over the seats says "since 9:11 AM", so the pill names the room only
       ("Senate floor"); the still keeps its own time in its alt and Sources */
    const capOnly = still && st.live && st.at && ui.stillCaption ? Object.assign({}, still, { at: null, caption: ui.stillCaption(still, null, { time: false }) }) : still;
    const room = still && still.file
      ? `<div class="tm-count-roomw">${ui.still(capOnly, { crop: "senate", pos: "50% 30%", cls: "tm-count-room", cap: true, capSrc: still.src })}</div>`
      : "";
    const mate = e.mate, a = e.assign || {};
    /* rule 56: the card's foot names the assignment ("Assigned to Owen Pace"); a mark reads "Marked by" where it shows */
    const who = "Assigned to";
    const foot = mate ? `<div class="tm-count-foot"${srcA(a.src, mate.src)}>${L.initials(mate)}` +
      `<span class="tm-count-who"><span class="tm-count-name"${tag(a.src, mate.src)}>${who} ${esc(mate.name)}</span></span>` +
      (o.menu === false ? "" : ui.button("Count actions", { kind: "quiet", size: "s", iconOnly: true, icon: "more", act: "tm-count-menu", attrs: `data-count="${esc(e.key)}" aria-haspopup="menu"` })) + `</div>` : "";
    return ui.panel({
      cls: "tm-count", src: ids(c.bill_ref, c.src),
      title: { text: `${c.bill} ${c.chamber_name} count`, src: ids(c.bill_ref, c.src) },
      link: c.route ? { label: "View count", href: c.route } : null,
      body: room + (kick ? `<div class="tm-count-k">${kick}</div>` : "") + body + foot,
    }).replace(/^<section/, `<section${o.item || ""}`);
  };

  /* a count as one row (redesign B): bill and chamber, the tally line, the seat strip, the holder, a link to the count.
     Strip cells: filled for a team mark (yes, maybe, no), outlined for an unmarked seat tinted by its expected vote; a notch
     sits at the votes needed */
  ui.teamCountRow = (e, o = {}) => {
    const c = e && e.count;
    if (!c || !c.totals || !can("whip")) return "";
    const st = L.status(c.bill_ref) || {};
    const W = L.workCount(c), marks = marksOf(W), t = W && W.t;
    const started = !!(W && W.M && W.M.started);
    const need = t && t.needed != null ? t.needed : (c.threshold || {}).needed;
    const live = !!(st.live && st.at && !c.result);
    const exp = expText(c);
    let line;
    if (t && started) {
      line = `<b${tag(W.M.teamSrc)}>${esc(t.yes)} of ${esc(need)} yes.</b> <span${tag(W.M.teamSrc, W.M.needSrc)}>${t.has ? "Has the votes" : `${esc(t.short)} short`}</span>`;
    } else {
      line = `<b${tag(e.assign && e.assign.src)}>Not started.</b> <span${tag(exp.src)}>${esc(exp.text)}</span>`;
    }
    const ms0 = (c.members || []);
    const seq = ms0.map((m) => ({ m, mk: marks[m.legislator_id] || marks[m.id] || null }));
    const rank = (x) => (x.mk === "yes" ? 0 : x.mk === "maybe" ? 1 : !x.mk ? (x.m.pos === "yes" ? 2 : x.m.pos === "no" ? 4 : 3) : 5);
    seq.sort((a, b) => rank(a) - rank(b));
    const cells = seq.map((x, i) => `<i class="tm-strip-c ${x.mk ? "is-" + x.mk : "is-open exp-" + (x.m.pos || "none")}"${i + 1 === need ? ' data-need' : ""}></i>`).join("");
    const label = t && started ? `${t.yes} yes, ${t.maybe} maybe, ${t.no} no, ${t.none} unmarked. ${need} needed.` : `${ms0.length} seats. ${exp.text}.`;
    const strip = `<div class="tm-strip${ms0.length > 40 ? " is-wide" : ""}" role="img" aria-label="${esc(label)}">${cells}</div>`;
    const foot = t && started
      ? `<span><b>${esc(t.yes)}</b> yes</span><span><b>${esc(t.no)}</b> no</span><span><b>${esc(t.none)}</b> unmarked</span><span>${esc(need)} needed</span>`
      : "";
    const mate = e.mate, a = e.assign || {};
    const who = mate ? `<span class="tm-crow-who"${srcA(a.src, mate.src)}>${L.initials(mate)}<span>${esc(mate.name)}</span></span>` : "";
    const where = live ? ui.kind(c.chamber_name, { live: true, src: st.src }) : `<span class="tm-crow-ch">${esc(c.chamber_name)}</span>`;
    return `<a class="tm-crow" href="${esc(c.route || "#/count")}"${srcA(c.bill_ref, c.src)}${o.item || ""}>` +
      `<span class="tm-crow-id"><b>${esc(c.bill)}</b>${where}</span>` +
      `<span class="tm-crow-main"><span class="tm-crow-line">${line}</span>${strip}${foot ? `<span class="tm-crow-foot">${foot}</span>` : ""}</span>` +
      `${who}<span class="tm-crow-go" aria-hidden="true">›</span></a>`;
  };

  /* a note from a teammate: who, when, on what, in their words */
  ui.teamNote = (n) => {
    if (!n || !n.text) return "";
    const mate = L.mate(n.by) || {};
    const code = n.on ? db(() => SG.db.title(n.on), null) : null;
    const href0 = n.on ? db(() => SG.db.route(n.on), null) : null;
    const href = allow(href0) ? href0 : null;
    return `<article class="tm-note"${srcA(n.src)}>${L.initials(mate)}` +
      `<div class="tm-note-b"><div class="tm-note-meta"><span class="tm-note-by"${tag(mate.src)}>${esc(mate.name || "Teammate")}</span>${ui.time(n.at, { src: n.src })}` +
      (code ? (href ? `<a class="tm-note-on" href="${esc(href)}"${tag(n.on)}>${esc(code)}</a>` : `<span class="tm-note-on"${tag(n.on)}>${esc(code)}</span>`) : "") +
      `</div><p class="tm-note-t"${tag(n.src)}>${esc(n.text)}</p></div></article>`;
  };

  /* one generated paragraph: Generated mark, numbered sources per sentence, and a Reviewed toggle */
  ui.teamPara = (p, o = {}) => {
    if (!p || !(p.sentences || []).length) return "";
    const done = !!o.reviewed;
    let n = o.start || 0;
    const body = p.sentences.map((s) => {
      n += 1;
      /* a checked sentence cites only the records it was checked against */
      const src = ids(s.src), all = s.own ? src : ids(p.key, src);
      /* rule 58: a hyphenated word ("out-of-state") never breaks at its hyphen */
      return `<span class="tm-para-s"${srcA(all)}>${esc(s.text).replace(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+/g, (w) => `<span class="tm-keep">${w}</span>`)}</span>` +
        (src.length ? `<button class="tm-cite" type="button" data-act="sources" data-ids="${esc(all.join(" "))}" aria-label="Sources for sentence ${n}" data-ui>${n}</button>` : "");
    }).join(" ");
    const btn = o.review === false ? "" : ui.button(done ? "Reviewed" : "Mark reviewed", {
      kind: done ? "quiet" : "secondary", size: "s", icon: done ? "check" : "", act: "tm-review",
      attrs: `data-para="${esc(p.key)}" aria-pressed="${done}"`,
    });
    return `<section class="tm-para" data-para="${esc(p.key)}" data-state="${done ? "done" : "todo"}" data-mark-scope${srcA(p.key)}>` +
      `<header class="tm-para-h"><h3 class="tm-para-t"${tag(p.key)}>${esc(p.title)}</h3></header>` +
      `<p class="tm-para-b">${body}${typeof ui.genMark === "function" ? " " + ui.genMark() : ui.flag("generated")}</p>${btn ? `<div class="tm-para-f">${btn}</div>` : ""}</section>`;
  };

  /* the review gate: export unlocks once every generated paragraph is marked reviewed. The state is a filled count:
     "1 of 2 reviewed" over one bar per paragraph that fills as it is reviewed (the paragraph's own button does the marking) */
  ui.teamReview = (s = {}, o = {}) => {
    const total = s.total || 0, done = Math.min(s.done || 0, total), ready = done >= total;
    const paras = (o.paras && o.paras.length ? o.paras : Array.from({ length: total }, (_, i) => ({ key: "", n: i + 1, done: i < done })));
    const fill = paras.map((p) => `<i${p.done ? " data-on" : ""}></i>`).join("");
    const count = total
      ? `<p class="tm-rev-n" data-ui><b class="tm-rev-big">${done}</b><span>of ${total} reviewed</span></p><span class="tm-rev-fill" aria-hidden="true">${fill}</span>`
      : `<p class="tm-rev-n" data-ui>Nothing generated to review</p>`;
    const ok = s.exported ? `<p class="tm-rev-ok" data-ui><span class="tm-rev-ic" aria-hidden="true">${ui.icon("check")}</span><span>Exported ${esc(clock(s.exported))}</span></p>` : "";
    /* critique line 14: one main button. Before every paragraph is reviewed it reads "Review and export": each press brings
       the next unreviewed paragraph into view and marks it reviewed as the person reaches it; after the last it exports.
       It never exports a paragraph nobody reached. */
    const next = paras.find((p) => !p.done && p.key);
    /* W32D: one solid primary per page. The report's head carries the filled copy of this button, so the rail panel's
       copy is secondary; the dock (o.dock, below 1280 px) keeps the fill as the report's main action (rule 69) */
    const main = o.dock ? "fill" : "secondary";
    const btn = ready || !next
      ? ui.button(s.exported ? "Export again" : "Export PDF", { kind: ready ? main : "secondary", icon: "doc", act: "tm-export", cls: "tm-rev-btn", attrs: ready ? "" : 'disabled aria-disabled="true"' })
      : ui.button("Review and export", { kind: main, icon: "doc", act: "tm-step", cls: "tm-rev-btn", attrs: `data-para="${esc(next.key)}"` });
    /* rule 69, o.dock: the same state and the same one button as a slim bar, the report's main action below 1280 px (sticky
       above the tab bar on the phone, at the column's foot from 1024 to 1279): "0 of 1 reviewed" then "Review and export";
       once all are reviewed "1 of 1 reviewed" then "Export PDF"; after it, the export's time then "Export again" */
    if (o.dock) {
      const state = s.exported
        ? `<p class="tm-rev-n" data-ui><span class="tm-rev-ic" aria-hidden="true">${ui.icon("check")}</span><span>Exported ${esc(clock(s.exported))}</span></p>`
        : total ? `<p class="tm-rev-n" data-ui><b>${done}</b><span>of ${total} reviewed</span></p>` : `<p class="tm-rev-n" data-ui>Nothing to review</p>`;
      return `<div class="tm-rev tm-rev--dock" data-state="${ready ? "ready" : "todo"}">${state}${btn}</div>`;
    }
    /* the button names the step, so only the export says where it goes */
    return `<div class="tm-rev" data-state="${ready ? "ready" : "todo"}">${count}${ok}${btn}</div>`;
  };

  /* the week's record as a log, grouped by day; votes and acts carry weight */
  ui.teamLog = (groups = [], o = {}) => {
    if (!groups.length) return o.empty || "";
    return `<div class="tm-log">` + groups.map((g) => `<section class="tm-log-day"><h3 class="tm-day"${tag(g.src)}>${esc(g.label)}</h3><ol class="tm-log-l">` +
      g.items.map((e) => {
        const href0 = db(() => SG.db.route(e.id), null);
        const href = allow(href0) ? href0 : null;
        const key = e.kind === "vote" || e.kind === "act" ? " data-key" : "";
        /* rule 49: a meeting's end is one sentence that holds its time ("Joint Budget met until 8:37 AM", SG.say met); the time cell stays empty */
        const met = e.kind === "hearing_end" && e.met_room && e.hearing && SG.say ? db(() => SG.say("met", e.hearing.id || e.hearing, { room: true }), "") : "";
        const inner = met
          ? `<span class="tm-log-t"></span><span class="tm-log-h">${met}</span>`
          : `<span class="tm-log-t">${ui.time(e.at, { fmt: "clock", src: e.src })}</span><span class="tm-log-h"${tag(e.src)}>${esc(e.title)}</span>`;
        return `<li class="tm-log-i"${key}>${href ? `<a class="tm-log-a" href="${esc(href)}">${inner}</a>` : `<div class="tm-log-a">${inner}</div>`}</li>`;
      }).join("") + `</ol></section>`).join("") + `</div>`;
  };

  /* where one followed item stands: code, state, what comes next */
  ui.teamFollow = (st) => {
    if (!st) return "";
    /* one wording per fact (rule 15): a live "On the Senate floor now" with its start reads "On the Senate floor since 9:11 AM" */
    const nowForm = !!(st.live && st.at && /\snow$/.test(String(st.head || "")));
    /* data's status already says "since 9:11 AM" (SG.say status); the old "now" form is rebuilt; either way no second "Since" line */
    const liveSince = nowForm || !!(st.live && /\ssince\s/.test(String(st.head || "")));
    const headText = (nowForm ? `${String(st.head).replace(/\s+now$/, "")} since ${clock(st.at)}` : String(st.head || "")).replace(/(\d) (AM|PM)\b/g, "$1\u00a0$2");
    const head = st.head
      ? `<span class="tm-follow-h"${tag(st.src)}>${st.live ? ui.dot() : ""}<span>${esc(L.keepLast(headText))}</span></span>`
      : `<span class="tm-follow-h">${ui.unknown(st.unknown || "Not known yet", { src: st.src })}</span>`;
    let sub = "";
    if (liveSince) sub = st.next ? `<span class="tm-follow-sub"${tag(st.next.src)}>${esc(st.next.text)}</span>` : "";
    else if (st.live && st.at) sub = `<span class="tm-follow-sub"${tag(st.src)}>Since ${esc(clock(st.at))}</span>`;
    else if (st.next) sub = `<span class="tm-follow-sub"${tag(st.next.src)}>${esc(st.next.text)}</span>`;
    else if (st.nextUnknown) sub = `<span class="tm-follow-sub">${ui.unknown(st.nextUnknown)}</span>`;
    /* rule 43: a bill stands as its lamp tile (kit-ui's SG.ui.billTile), its number on the first line beside it */
    const isBill = /^bill:/.test(String(st.ref || "")) && typeof ui.billTile === "function";
    const key = String(st.code || "").replace(/\s+/g, "");
    /* OWN-O56: the tile draws the bill's latest roll call, which may be the other chamber's (79-17 in the House beside "On the
       Senate floor"); the chamber's name sits under the tile, from the same vote the tile draws */
    const tv = isBill ? (() => {
      const l = (db(() => SG.db.votes({ bill: key }), []) || []).filter((x) => !(ui.landingHeld && ui.landingHeld(x.id)));
      const v = l[l.length - 1];
      return v ? db(() => SG.db.vote(v.id), null) || v : null;
    })() : null;
    const ch = tv && tv.chamber_name ? `<span class="tm-follow-ch"${tag(tv.src, tv.id)}>${esc(tv.chamber_name)}</span>` : "";
    /* OWN-O57: a committee stands as its room still in a tile the size of a bill's, its name on the first line beside it */
    const room = !isBill && st.still && st.still.file
      ? ui.tile({ kind: "photo", photo: { file: st.still.file, alt: st.still.alt || "", src: st.still.src, pos: "50% 40%", crop: 0 }, tone: "photo", src: st.still.src })
      : "";
    const lead = isBill ? `<span class="tm-follow-lead">${ui.billTile(key)}${ch}</span>`
      : room ? `<span class="tm-follow-lead">${room}</span>`
      : `<span class="tm-follow-code"${tag(st.ref)}>${esc(st.code)}</span>`;
    const named = isBill || !!room;
    const go = !!st.route && allow(st.route);
    const inner = `${lead}<span class="tm-follow-txt">${named ? `<span class="tm-follow-n"${tag(st.ref)}>${esc(st.code)}</span>` : ""}${head}${sub}</span>${go ? ui.icon("chev-r", "tm-follow-chev") : "<span></span>"}`;
    return go ? `<a class="tm-follow" href="${esc(st.route)}"${srcA(st.ref)}${st.live ? " data-live" : ""}>${inner}</a>` : `<div class="tm-follow"${srcA(st.ref)}>${inner}</div>`;
  };

  /* one line on the viewer's punch list: a box that fills when the work is done, the job, and what is left */
  ui.teamTask = (t) => {
    if (!t || !t.title) return "";
    if (t.href && !allow(t.href)) t = { ...t, href: null };
    const state = t.state === "done" ? "done" : t.state === "ready" ? "ready" : "todo";
    const subs = (t.sub || []).filter((x) => x && x.text).map((x) => `<span${tag(x.src)}>${x.html || esc(x.text)}</span>`).join('<span class="tm-task-dot" aria-hidden="true">·</span>');
    const box = state === "done" ? ui.icon("check") : state === "ready" ? ui.icon("doc") : t.box ? `<b${tag(t.box.src)}>${esc(t.box.text)}</b><span class="tm-task-box-l" data-ui>${esc(t.box.label || "")}</span>` : ui.icon("report");
    const inner = `<span class="tm-task-box" aria-hidden="true">${box}</span>` +
      `<span class="tm-task-txt"><span class="tm-task-h"${tag(t.src)}>${esc(t.title)}</span>${subs ? `<span class="tm-task-sub">${subs}</span>` : ""}</span>` +
      (t.href ? ui.icon("chev-r", "tm-task-chev") : "");
    const a = `${srcA(t.src)} data-state="${state}"${state === "done" ? ' aria-label="' + esc(t.title + ", done") + '"' : ""}`;
    return t.href ? `<a class="tm-task" href="${esc(t.href)}"${a}>${inner}</a>` : `<div class="tm-task"${a}>${inner}</div>`;
  };
  /* the viewer's report work as tasks, the ones with paragraphs left first */
  L.tasks = () => {
    return L.clients().map((c) => {
      const st = L.reportState(c.id), ps = L.paras(c.id) || [];
      const name = L.cname(c);
      const fresh = L.clientN(c.id);
      /* the count belongs to the client's demo report; the generated paragraphs cite themselves on the report page */
      const paraSrc = ids(c.src);
      void ps;
      let task;
      if (st.rank === 2) task = { state: "done", title: `Export the ${name} report`, sub: [{ text: `Exported ${clock(st.exported)}`, src: paraSrc }, fresh] };
      else if (st.rank === 1) task = { state: "ready", title: `Export the ${name} report`, sub: [{ text: "Reviewed", src: paraSrc }, fresh] };
      /* one number per client (rule 32): the row carries data's client number, not a second "to review" count */
      else task = { state: "todo", title: `Review the ${name} report`, sub: [fresh] };
      return { rank: st.rank, left: st.left, task: { ...task, src: ids(c.src), href: SG.db.route(c.id) } };
    }).sort((a, b) => a.rank - b.rank || b.left - a.left).map((x) => x.task);
  };

  /* a moment ready to clip, or a clip the viewer made: where, when, how long, the words, and two ways in */
  ui.teamClip = (it, o = {}) => {
    const m = it && (it.moment || it);
    if (!m || !m.id) return "";
    /* rule 28: a cut quote's closing ellipsis stays on the line with the last word ("about $50 \u2026", team-clips-love@390) */
    const text = String(it.text || L.quoteText(m) || "").replace(/\s+(\u2026|\.\.\.)(?=\W*$)/, "\u00a0$1");
    const q = text ? ui.quote(m, { paper: true, text }) : "";
    if (!q) return "";
    const id = String(m.id).replace(/^moment:/, "");
    const mine = !!it.clip;
    const len = mine && Number.isFinite(it.cut) ? it.cut : m.dur_ms;
    const dur = Number.isFinite(len) ? `<span class="tm-clip-dur"${rtag(m.timing_src, m.src)}>${esc(SG.time.mmss(len))}</span>` : "";
    const by = it.saved ? L.mate(it.saved.by) : null;
    const forWho = "<span></span>";
    return `<article class="tm-clip"${srcA(m.id)}>` +
      `<div class="tm-clip-meta"><span class="tm-clip-k sg-field sg-field--spruce" aria-hidden="true">${ui.icon("clip")}</span>` +
      `<span class="tm-clip-where"${rtag(m.hearing_ref, m.src)}>${esc(m.hearing_title || "Hearing")}</span>${dur}</div>` +
      q +
      `<div class="tm-clip-f">${mine ? `<span class="tm-clip-by" data-ui>Cut by you</span>` : by ? `<span class="tm-clip-by"${tag(it.saved.src, by.src)}>${esc(L.nbName(`Saved by ${L.whoFull(by)}`))}</span>` : forWho}` +
      `<span class="tm-clip-acts">${o.clip === false || !can("clips") ? "" : mine
        ? ui.button("Recut", { kind: "secondary", size: "s", icon: "clip", href: `#/clip/${id}?t0=${encodeURIComponent(it.clip.t0)}&t1=${encodeURIComponent(it.clip.t1)}` })
        : ui.button("Clip", { kind: "secondary", size: "s", icon: "clip", href: "#/clip/" + id })}` +
      `${can("watch") ? ui.button("Watch", { kind: "quiet", size: "s", icon: "play", href: mine && it.w != null ? `#/watch?m=${id}&w=${it.w}` : m.route || "#/watch?m=" + id }) : ""}</span></div></article>`;
  };

  /* ---------- surface plumbing shared by #/team and #/report ---------- */
  L.haptic = () => {
    if (window.SG.native && typeof window.SG.native.haptic === "function") { try { window.SG.native.haptic("light"); } catch (e) { /* no device */ } }
  };
  /* paint a surface, repaint on replay ticks without losing the reader's place, and own the
     lane's tm-* acts, forms and inputs until cleanup */
  L.mount = (root, o = {}) => {
    let last = null, lastRail = null, alive = true;
    /* the rail may sit in this view's fold (1024 to 1279): move it out before the view is replaced */
    const rescueRail = () => {
      const r = document.querySelector(".sg-rail[data-shell-rail]");
      if (r && root.contains(r)) { const fr = root.closest(".sg-frame"); if (fr) fr.appendChild(r); }
    };
    const paint = (force) => {
      if (!alive) return;
      const ae = document.activeElement;
      if (!force && ae && root.contains(ae) && /^(TEXTAREA|INPUT|SELECT)$/.test(ae.tagName)) return;
      const html = o.build();
      const changed = force || html !== last;
      if (changed) {
        const keep = ae && root.contains(ae) && ae.getAttribute ? ae.getAttribute("data-para") : null;
        rescueRail();
        root.innerHTML = html;
        last = html;
        if (o.after) o.after(root);
        if (typeof ui.wire === "function") ui.wire(root);
        if (keep) {
          const b = [...root.querySelectorAll('[data-act="tm-review"]')].find((x) => x.getAttribute("data-para") === keep);
          if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
        }
      }
      if (o.rail && SG.shell && typeof SG.shell.rail === "function") {
        const rh = o.rail();
        if (changed || rh !== lastRail) { lastRail = rh; SG.shell.rail(rh); }
      }
    };
    /* o.hold(ev, e): true keeps this repaint back (a landing plays on screen and repaints when it is done) */
    const offs = (o.on || ["tick"]).map((ev) => (typeof SG.on === "function" ? SG.on(ev, (e) => { if (o.hold && o.hold(ev, e)) return; paint(false); }) : null)).filter((f) => typeof f === "function");
    const onClick = (e) => {
      const el = e.target && e.target.closest ? e.target.closest("[data-act]") : null;
      const fn = el && o.acts ? o.acts[el.getAttribute("data-act")] : null;
      if (!fn || el.disabled || el.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      fn(el, e);
    };
    const onSubmit = (e) => {
      const f = e.target && e.target.closest ? e.target.closest("form[data-tm-form]") : null;
      const fn = f && o.submit ? o.submit[f.getAttribute("data-tm-form")] : null;
      if (!fn) return;
      e.preventDefault();
      fn(f, e);
    };
    const onInput = (e) => { if (o.input) o.input(e.target, e); };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    document.addEventListener("input", onInput);
    paint(true);
    return {
      paint,
      cleanup() {
        alive = false;
        offs.forEach((f) => { try { f(); } catch (e) { /* already gone */ } });
        document.removeEventListener("click", onClick);
        document.removeEventListener("submit", onSubmit);
        document.removeEventListener("input", onInput);
      },
    };
  };

  L.openCountMenu = (el) => {
    const e = L.counts().find((x) => x.key === el.getAttribute("data-count"));
    if (!e || typeof ui.menu !== "function") return null;
    const c = e.count;
    if (!c.route || !can("whip")) return null;
    const items = [{ icon: "count", label: "View count", href: c.route }];
    const desk = SG.shell && typeof SG.shell.isDesk === "function" ? SG.shell.isDesk(el) : false;
    const menu = ui.menu(items, { sheet: !desk, label: "Count actions" });
    if (desk && typeof ui.popover === "function") return ui.popover(el, menu, { label: "Count actions" });
    return ui.sheet(menu, { title: `${c.bill} ${c.chamber_name} count`, titleSrc: ids(c.bill_ref, c.src), label: "Count actions", from: el, as: "sheet" });
  };
  /* ---------- account access: rows, the invite dialog, the confirm ---------- */
  const AL_BADGE = { inheriting: "Inheriting", custom: "Custom", admin_set: "Admin-set" };
  const vh = (t) => `<span class="tm-vh">${esc(t)}</span>`;
  const pill = (k, label, p) => {
    const st = p && p.blocked ? "blocked" : p && p.ready ? "ok" : "none";
    const word = st === "ok" ? "ready" : st === "blocked" ? (k === "email" ? "suppressed" : "opted out") : "not set up";
    return `<span class="st-al-pill" data-state="${st}" title="${esc(`${label} ${word}`)}"><span data-ui>${esc(label)}</span>${vh(" " + word)}</span>`;
  };
  L.alertHref = (m) => "#/settings?" + new URLSearchParams(m.me ? { section: "alerts", tab: "my" } : { section: "alerts", tab: "team", member: m.uid }).toString();
  /* when a member was last in: the service's times are real ones, the sample firm's ride the clock */
  const lastWords = (t, known) => {
    if (!Number.isFinite(t)) return known ? "Not signed in yet" : "";
    const n = L.account() ? Date.now() : now(), T0 = SG.time;
    if (n - t < 10 * 6e4) return "Active now";
    if (T0.ymd(t) === T0.ymd(n)) return `Active ${T0.clock(t)}`;
    if (n - t < 6 * 864e5) return `Active ${T0.day(t)} ${T0.clock(t)}`;
    return `Active ${T0.date(t)}`;
  };
  /* Admin and Team Leader; a member who is a Viewer keeps Viewer as the selected option until an admin picks another */
  const roleSel = (m, o = {}) =>
    `<span class="tm-sel"><select class="tm-sel-s" data-tm-role="${esc(m.uid)}" aria-label="Role for ${esc(m.me ? "you" : m.name)}"${o.busy ? " disabled" : ""}>` +
    (L.ROLES.includes(m.role) ? L.ROLES : L.ROLES.concat([m.role])).map((r) => `<option value="${esc(r)}"${r === m.role ? " selected" : ""}>${esc(r)}</option>`).join("") +
    `</select>${ui.icon("chev", "tm-sel-i")}</span>`;
  /* W106F: a Team Leader's lists under the role: the names A to Z, and for an admin Choose lists */
  const leadLine = (m, lead, admin) => {
    if (!lead) return "";
    const busy = lead.state === "loading", err = lead.state === "error";
    const names = lead.names.concat(lead.other ? [`${lead.other} other ${lead.other === 1 ? "list" : "lists"}`] : []);
    const val = busy ? `<span class="tm-lead-v tm-lead-v--none" data-ui>Loading</span>`
      : err ? `<span class="tm-lead-v tm-lead-err" data-ui>Lists did not load</span>`
        : names.length ? `<span class="tm-lead-v" data-tm-lead-names${tag(lead.src)}>${esc(names.join(", "))}</span>`
          : `<span class="tm-lead-v tm-lead-v--none" data-tm-lead-names data-ui>No watch lists yet</span>`;
    const word = names.length ? "Change lists" : "Choose lists";
    const btn = admin && !busy && !err ? ui.button(word, { kind: "quiet", size: "s", act: "tm-lead", cls: "tm-lead-b",
      attrs: `data-uid="${esc(m.uid)}" aria-haspopup="dialog" aria-label="${esc(`${word} for ${m.me ? "you" : m.name}`)}"` }) : "";
    return `<span class="tm-lead" data-tm-lead="${esc(m.uid)}"${busy ? ' aria-busy="true"' : ""}><span class="tm-lead-k" data-ui>Leads</span>${val}${btn}</span>`;
  };
  /* one member: initials, name and You, the address, the role (a select for an admin), when last in, the alert channels
     and policy status; Alert settings, and for an admin on another member, Send sign-in link and Remove */
  ui.teamMember = (m, o = {}) => {
    if (!m) return "";
    const admin = !!o.admin, other = !m.me, err = o.error || "", link = o.link || "";
    const q = `${m.name} ${m.email}`.toLowerCase();
    const role = admin ? roleSel(m, { busy: o.busy }) : `<span class="tm-person-role tm-role" data-role="${esc(L.roleKey(m.role))}" data-ui>${esc(m.role)}</span>`;
    const last = lastWords(m.last, m.known);
    const al = m.status || m.channels ? `<span class="tm-mem-al">${m.status ? `<span class="st-al-badge" data-status="${esc(m.status)}" data-ui>${AL_BADGE[m.status] || ""}</span>` : ""}` +
      (m.channels ? `<span class="st-al-pills">${pill("email", "Email", m.channels.email)}${pill("sms", "SMS", m.channels.sms)}${pill("push", "Push", m.channels.push)}</span>` : "") + `</span>` : "";
    const acts = [
      admin || m.me ? ui.button("Alert settings", { kind: "quiet", size: "s", icon: "bell", href: L.alertHref(m), cls: "tm-al", aria: `Alert settings for ${m.me ? "you" : m.name}` }) : "",
      admin && other && m.email ? ui.button("Send sign-in link", { kind: "secondary", size: "s", act: "tm-signin", attrs: `data-uid="${esc(m.uid)}" aria-label="Send sign-in link to ${esc(m.name)}"` }) : "",
      admin && other && link ? ui.button("Copy link", { kind: "quiet", size: "s", icon: "copy", act: "tm-copy-link", attrs: `data-uid="${esc(m.uid)}" aria-label="Copy link to sign in as ${esc(m.name)}"` }) : "",
      admin && other ? ui.button("Remove", { kind: "quiet", size: "s", act: "tm-remove", cls: "tm-rm", attrs: `data-uid="${esc(m.uid)}" aria-haspopup="dialog" aria-label="Remove ${esc(m.name)}"` }) : "",
    ].filter(Boolean).join("");
    return `<li class="tm-person tm-mem" data-tm-row data-uid="${esc(m.uid)}" data-q="${esc(q)}"${tag(m.src)}${o.hidden ? " hidden" : ""}>${L.initials(m, { size: "md" })}` +
      `<span class="tm-person-txt"><span class="tm-person-top"><span class="tm-person-name"${tag(m.src)}>${esc(m.name)}</span>${m.me ? `<span class="tm-you" data-ui>You</span>` : ""}</span>` +
      (m.email ? `<span class="tm-mem-email"${tag(m.src)}>${esc(m.email)}</span>` : "") +
      (m.covers ? `<span class="tm-mem-beat"${tag(m.src)}>${esc(m.covers)}</span>` : "") +
      `<span class="tm-mem-meta">${role}${last ? `<span class="tm-mem-last"${tag(m.src)}>${esc(last)}</span>` : ""}</span>${leadLine(m, o.lead, admin)}${al}</span>` +
      (acts ? `<span class="tm-mem-acts">${acts}</span>` : "") +
      `<p class="tm-mem-err" role="alert" data-ui${err ? "" : " hidden"}>${esc(err)}</p></li>`;
  };
  /* one pending invitation: the address, its role, when it went, and Resend and Revoke for an admin. o.busy ("resend" or
     "revoke") holds both buttons while one runs; o.error is the service's refusal, on the row */
  ui.teamInvite = (x, o = {}) => {
    if (!x) return "";
    const busy = o.busy || "", held = busy ? ' disabled aria-busy="true"' : "", err = o.error || "";
    const acts = !o.admin ? "" : `<span class="tm-inv-acts">` +
      ui.button(busy === "resend" ? "Sending" : "Resend", { kind: "secondary", size: "s", act: "tm-resend", cls: "tm-inv-re", attrs: `data-inv="${esc(x.id)}" aria-label="Resend the invitation to ${esc(x.email)}"${held}` }) +
      ui.button(busy === "revoke" ? "Revoking" : "Revoke", { kind: "quiet", size: "s", act: "tm-revoke", cls: "tm-inv-x", attrs: `data-inv="${esc(x.id)}" aria-label="Revoke the invitation for ${esc(x.email)}"${held}` }) + `</span>`;
    return `<li class="tm-inv" data-inv="${esc(x.id)}"${tag(x.src)}><span class="tm-ini-pend" aria-hidden="true">${ui.icon("person")}</span>` +
      `<span class="tm-inv-t"><span class="tm-inv-e"${tag(x.src)}>${esc(x.email)}</span><span class="tm-inv-m"><span class="tm-role" data-role="${esc(L.roleKey(x.role))}" data-ui>${esc(L.roleWord(x.role))}</span>` +
      (Number.isFinite(x.at) ? `<span${tag(x.src)}>Sent ${esc(SG.time.date(x.at))}</span>` : "") + `</span></span>` + acts +
      `<p class="tm-inv-err tm-inv-rowerr" role="alert" data-ui${err ? "" : " hidden"}>${esc(err)}</p></li>`;
  };
  /* W106F: one review link in the Outside reviewers audit: who, which bill, when it went and where it stands. Read only */
  ui.teamReviewer = (x) => {
    if (!x) return "";
    const bills = x.bills.length ? x.bills.map((b) => (b.href && allow(b.href) ? `<a class="tm-rv-bl" href="${esc(b.href)}"${tag(x.src)}>${esc(b.id)}</a>` : `<span${tag(x.src)}>${esc(b.id)}</span>`)).join(", ")
      : x.count ? `<span${tag(x.src)}>${x.count} ${x.count === 1 ? "bill" : "bills"}</span>` : "";
    return `<li class="tm-rv" data-tm-rv="${esc(x.id)}"${tag(x.src)}>${L.initials({ name: x.name, src: x.src }, { size: "md" })}` +
      `<span class="tm-rv-t"><span class="tm-rv-n"${tag(x.src)}>${esc(x.name)}</span>` +
      (x.email ? `<span class="tm-rv-e"${tag(x.src)}>${esc(x.email)}</span>` : "") +
      `<span class="tm-rv-m">${bills ? `<span class="tm-rv-b" data-tm-rv-bill>${bills}</span>` : ""}` +
      (Number.isFinite(x.at) ? `<span class="tm-rv-d" data-tm-rv-sent${tag(x.src)}>Sent ${esc(SG.time.date(x.at))}</span>` : "") + `</span></span>` +
      (x.status ? `<span class="tm-rv-s" data-tm-rv-status data-tone="${esc(x.tone || "")}"${tag(x.src)}>${esc(x.status)}</span>` : "") + `</li>`;
  };
  /* the access summary card's lines: members, admins, pending invitations, alert recipients */
  ui.teamAccessSummary = (a, o = {}) => {
    const n = (k, v, one, many) => `<div class="tm-acc-r"><dt data-ui>${esc(v === 1 ? one : many)}</dt><dd${tag(a.src)} data-acc="${k}">${v}</dd></div>`;
    const admins = a.members.filter((m) => m.role === "Admin").length;
    return `<dl class="tm-acc">${n("members", a.members.length, "Member", "Members")}${n("admins", admins, "Admin", "Admins")}` +
      `${n("invites", a.invitations.length, "Pending invite", "Pending invites")}${n("recipients", a.recipients.length, "Alert recipient", "Alert recipients")}</dl>` +
      (o.admin ? `<a class="pg-sec-link tm-acc-l" href="#/settings?section=alerts&amp;tab=org" data-ui>Org alert defaults</a>` : "");
  };

  /* the invite dialog: Email address, Role, Send invite. It traps focus, closes on Escape and gives focus back to the
     button that opened it (ui.sheet) */
  L.openInvite = (from, done) => {
    if (typeof ui.sheet !== "function") return null;
    const body = `<form class="tm-invf" data-tm-inv novalidate>` +
      (L.account() ? "" : `<p class="tm-inv-note">${ui.flag("demo")}</p>`) +
      `<label class="tm-fld"><span class="tm-fld-l" data-ui>Email address</span><input class="sg-input tm-fld-i" type="email" name="email" autocomplete="email" inputmode="email" required spellcheck="false" aria-describedby="tm-inv-err"></label>` +
      `<label class="tm-fld"><span class="tm-fld-l" data-ui>Role</span><span class="tm-sel tm-sel--wide"><select class="tm-sel-s" name="role">${[L.LEADER, "Admin"].map((r) => `<option value="${esc(r)}"${r === L.LEADER ? " selected" : ""}>${esc(r)}</option>`).join("")}</select>${ui.icon("chev", "tm-sel-i")}</span></label>` +
      `<p class="tm-inv-err" id="tm-inv-err" role="alert" data-ui hidden></p>` +
      `<div class="tm-invf-f">${ui.button("Cancel", { kind: "secondary", attrs: "data-close" })}${ui.button("Send invite", { kind: "fill", type: "submit", attrs: "data-tm-send" })}</div></form>`;
    const rec = ui.sheet(body, { title: "Invite a member", from, dialog: true, focus: "input[name=email]" });
    const f = rec && rec.panel && rec.panel.querySelector("form[data-tm-inv]");
    if (!f) return rec;
    const err = f.querySelector(".tm-inv-err"), send = f.querySelector("[data-tm-send]"), input = f.querySelector("input[name=email]");
    const say = (t) => { err.textContent = t || ""; err.hidden = !t; input.setAttribute("aria-invalid", t ? "true" : "false"); };
    input.addEventListener("input", () => say(""));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (send.disabled) return;
      send.disabled = true;
      const r = await L.accessInvite(input.value, f.elements.role.value);
      send.disabled = false;
      if (!r.ok) { say(r.error); input.focus(); return; }
      L.haptic();
      ui.closeLayer(rec);
      if (typeof ui.toast === "function") ui.toast(`Invited ${r.email} as ${r.role === "Admin" ? "an Admin" : "a " + r.role}`, { from });
      if (typeof done === "function") done(r);
    });
    return rec;
  };
  /* W106F: Choose lists: the organization's watch lists A to Z as checkboxes; Save writes them (PUT on the service) */
  L.openLead = (from, uid, done) => {
    const m = L.access().members.find((x) => x.uid === uid), lead = L.lead(m);
    if (!m || !lead || typeof ui.sheet !== "function") return null;
    const ls = L.leadLists(), on = new Set(lead.ids);
    const who = m.me ? "you lead" : `${m.name} leads`;
    const body = `<form class="tm-invf tm-leadf" data-tm-lead-f novalidate>` +
      (L.account() ? "" : `<p class="tm-inv-note">${ui.flag("demo")}</p>`) +
      (ls.length ? `<fieldset class="tm-leadf-fs"><legend class="tm-vh" data-ui>Watch lists ${esc(who)}</legend><div class="tm-leadf-l">` +
        ls.map((l) => `<label class="tm-ck"><input type="checkbox" name="list" value="${esc(l.id)}"${on.has(l.id) ? " checked" : ""}><span${tag(l.src)}>${esc(l.name)}</span></label>`).join("") + `</div></fieldset>`
        : `<p class="tm-none" data-ui>No watch lists yet.</p><p>${ui.button("Make a watch list", { kind: "secondary", size: "s", href: "#/lists" })}</p>`) +
      `<p class="tm-inv-err" role="alert" data-ui hidden></p>` +
      `<div class="tm-invf-f">${ui.button("Cancel", { kind: "secondary", attrs: "data-close" })}${ls.length ? ui.button("Save", { kind: "fill", type: "submit", attrs: "data-tm-lead-save" }) : ""}</div></form>`;
    const rec = ui.sheet(body, { title: `Watch lists ${who}`, from, dialog: true, focus: ls.length ? "input[name=list]" : "[data-close].sg-btn" });
    const f = rec && rec.panel && rec.panel.querySelector("form[data-tm-lead-f]");
    if (!f) return rec;
    const err = f.querySelector(".tm-inv-err"), save = f.querySelector("[data-tm-lead-save]");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!save || save.disabled) return;
      save.disabled = true;
      const pick = [...f.querySelectorAll("input[name=list]:checked")].map((x) => x.value);
      const r = await L.accessLead(uid, pick);
      save.disabled = false;
      if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
      ui.closeLayer(rec);
      if (typeof ui.toast === "function") ui.toast(r.n ? `${m.me ? "You lead" : `${m.name} leads`} ${r.n} ${r.n === 1 ? "list" : "lists"}` : `No lists for ${m.me ? "you" : m.name}`, { from });
      if (typeof done === "function") done(r);
    });
    return rec;
  };
  /* Remove a member: a confirm first, then the write; a refusal shows in the dialog */
  L.openRemove = (from, uid, done) => {
    const m = L.access().members.find((x) => x.uid === uid);
    if (!m || typeof ui.sheet !== "function") return null;
    const body = `<div class="tm-rmf"><p class="tm-rmf-t"${tag(m.src)}>${esc(m.name)}${m.email ? ` (${esc(m.email)})` : ""} loses access to this organization.</p>` +
      `<p class="tm-inv-err" role="alert" data-ui hidden></p>` +
      `<div class="tm-invf-f">${ui.button("Cancel", { kind: "secondary", attrs: "data-close" })}${ui.button("Remove", { kind: "fill", cls: "tm-rm-go", attrs: "data-tm-rm-go" })}</div></div>`;
    const rec = ui.sheet(body, { title: "Remove member?", from, dialog: true, focus: "[data-close].sg-btn" });
    const go = rec && rec.panel && rec.panel.querySelector("[data-tm-rm-go]");
    if (!go) return rec;
    const err = rec.panel.querySelector(".tm-inv-err");
    go.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (go.disabled) return;
      go.disabled = true;
      const r = await L.accessRemove(uid);
      go.disabled = false;
      if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
      ui.closeLayer(rec);
      if (typeof ui.toast === "function") ui.toast(`Removed ${m.name}`, { near: document.querySelector("[data-tm-sec=members]") });
      if (typeof done === "function") done(r);
    });
    return rec;
  };
  L.signin = async (el) => {
    const uid = el.getAttribute("data-uid");
    el.disabled = true;
    const r = await L.accessSignin(uid);
    el.disabled = false;
    if (r.ok && typeof ui.toast === "function") ui.toast(`Sign-in link sent to ${r.email}`, { from: el });
  };
  L.copyLink = async (el) => {
    const url = L.accessLink(el.getAttribute("data-uid"));
    if (!url) return;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { ok = false; }
    if (typeof ui.toast === "function") ui.toast(ok ? "Link copied" : "Copy did not work. Try again.", { from: el });
  };
  /* the pressed button says what it is doing and both of the row's buttons hold until the service answers; the page
     redraws the row from the roster when it does (team:access) */
  const holdInvite = (el, word) => {
    const row = el.closest(".tm-inv"), label = el.querySelector("span:not(.sg-i)") || el, was = label.textContent;
    const btns = row ? [...row.querySelectorAll(".tm-inv-acts .sg-btn")] : [el];
    btns.forEach((b) => { b.disabled = true; b.setAttribute("aria-busy", "true"); });
    label.textContent = word;
    return () => { if (!el.isConnected) return; btns.forEach((b) => { b.disabled = false; b.removeAttribute("aria-busy"); }); label.textContent = was; };
  };
  const inviteSaid = (el, text, o = {}) => { if (typeof ui.toast === "function") ui.toast(text, { near: document.querySelector("[data-tm-sec=invites]") || undefined, from: el.isConnected ? el : undefined, ...o }); };
  L.revoke = async (el) => {
    if (el.disabled) return;
    const free = L.account() ? holdInvite(el, "Revoking") : () => {};
    const r = await L.accessRevoke(el.getAttribute("data-inv"));
    free();
    if (r.busy || r.error === "feature_not_entitled") return;
    /* a refusal from the service is on the row itself (L.inviteErr); only one with no row left to hold it is a toast */
    if (!r.ok) { if (!L.inviteErr(el.getAttribute("data-inv"))) inviteSaid(el, r.error, { icon: "x" }); return; }
    if (r.gone) { inviteSaid(el, L.INVITE_GONE); return; }
    inviteSaid(el, "Invite revoked", { undo: L.account() ? null : () => L.accessUnrevoke(r.inv) });
  };
  L.resend = async (el) => {
    if (el.disabled) return;
    const free = L.account() ? holdInvite(el, "Sending") : () => {};
    const r = await L.accessResend(el.getAttribute("data-inv"));
    free();
    if (r.busy || r.error === "feature_not_entitled") return;
    if (r.ok) { L.haptic(); inviteSaid(el, `Invitation resent to ${r.email}`, r.sample ? { src: [AXS.demo()] } : {}); return; }
    if (r.gone || !L.inviteErr(el.getAttribute("data-inv"))) inviteSaid(el, r.error, r.gone ? {} : { icon: "x" });
  };

  /* ---------- the master sheet ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const page = (html) => `<div class="tm tm-kit" data-mark-scope>${html}</div>`;
    const people = () => L.people();
    kit.add({
      id: "team-person", group: "Blocks", name: "Team member", frame: "phone",
      helper: "SG.ui.teamPerson(p, {me, action, holds}) · SG.lane.team.initials(p, {size, label}) in its SG.ui.teamHue · holds from SG.lane.team.holds()",
      variants: ["Teammate with role and beat", "The viewer, marked You", "Members held, from the shared holder store", "Pending invite with Resend and Revoke"],
      demo: () => {
        const me = L.me(), ps = people(), hs = L.holds();
        return page(`<div class="tm-people">${ps.slice(0, 2).map((p) => ui.teamPerson(p, { me: me && p.id === me.id, holds: hs[p.id] })).join("")}` +
          ui.teamPerson({ pending: true, email: "new.analyst@larkspur.example", role: "Member" }, { action: ui.button("Revoke", { kind: "quiet", size: "s" }) }) + `</div>` +
          `<div class="tm-faces">${ps.map((p) => L.initials(p, { size: "md", label: p.name })).join("")}</div>${ui.flag("demo")}`);
      },
    });
    kit.add({
      id: "team-access", group: "Blocks", name: "Member access row", frame: "phone",
      helper: "SG.ui.teamMember(member, {admin, error, link, busy}) · SG.ui.teamInvite(invitation, {admin}) · SG.ui.teamAccessSummary(access, {admin}) · from SG.lane.team.access()",
      variants: ["Admin view: role select, sign-in link, Remove", "Read-only view: role badge", "Refused role change with its inline error", "Pending invitation with Resend and Revoke", "Account access summary"],
      demo: () => {
        const a = L.access(), ms0 = a.members;
        return page(`<ul class="tm-people tm-mems">${ms0.slice(0, 2).map((m) => ui.teamMember(m, { admin: true })).join("")}` +
          (ms0[2] ? ui.teamMember(ms0[2], { admin: false }) : "") +
          (ms0[1] ? ui.teamMember({ ...ms0[1], uid: ms0[1].uid + ":kit" }, { admin: true, error: "Keep at least one admin." }) : "") + `</ul>` +
          `<ul class="tm-invs">${a.invitations.slice(0, 1).map((x) => ui.teamInvite(x, { admin: true })).join("")}</ul>` +
          ui.panel({ title: "Account access", body: ui.teamAccessSummary(a, { admin: true }) }) + ui.flag("demo"));
      },
    });
    kit.add({
      id: "team-count", group: "Blocks", name: "Team count", frame: "phone",
      helper: "SG.ui.teamCount({count, assign, mate, key}, {menu})",
      variants: ["Live: expected against needed, owner and actions", "After the roll call: the result against the count, and who moved"],
      demo: () => page(`<div class="tm-counts">${L.counts().map((e) => ui.teamCount(e)).join("")}</div>`),
    });
    kit.add({
      id: "team-count-row", group: "Blocks", name: "Open count rows", frame: "phone",
      helper: "SG.ui.teamCountRow({count, assign, mate, key})",
      variants: ["Started", "Awaiting first mark"],
      demo: () => page(`<div class="sg-list tm-crows">${L.counts().filter((e) => !e.count.result).map(ui.teamCountRow).join("")}</div><div>${ui.flag("demo")}</div>`),
    });
    kit.add({
      id: "team-note", group: "Blocks", name: "Team note", frame: "phone",
      helper: "SG.ui.teamNote(note)",
      variants: ["Teammate, time, bill, their words"],
      demo: () => page(`<div class="tm-notes">${L.notes().slice(0, 2).map(ui.teamNote).join("")}</div>${ui.flag("demo")}`),
    });
    kit.add({
      id: "team-para", group: "Blocks", name: "Report paragraph and review", frame: "phone",
      helper: "SG.ui.teamPara(para, {reviewed, start, review}) · SG.ui.teamReview({total, done, exported}, {paras, dock})",
      variants: ["Generated paragraph to review", "Reviewed", "Review and export: shows each paragraph, then exports", "Export ready"],
      demo: () => {
        const ps = L.paras("demo:client-manufacturers");
        return page(`<div class="tm-paras">${ui.teamPara(ps[0], { start: 0 })}${ui.teamPara(ps[1], { reviewed: true, start: (ps[0] || { sentences: [] }).sentences.length })}</div>` +
          `<div class="tm-kit-pair">${ui.panel({ title: "Review", body: ui.teamReview({ total: 2, done: 1 }) })}${ui.panel({ title: "Review", body: ui.teamReview({ total: 2, done: 2 }) })}</div>` +
          /* rule 69: the dock, the report's main action below 1280 px */
          `<div class="tm-kit-pair">${ui.teamReview({ total: 1, done: 0 }, { dock: true, paras: [{ key: "kit", done: false }] })}${ui.teamReview({ total: 1, done: 1 }, { dock: true })}</div>`);
      },
    });
    kit.add({
      id: "team-log", group: "Blocks", name: "Report log and where it stands", frame: "phone",
      helper: "SG.ui.teamLog(groups) · SG.ui.teamFollow(status)",
      variants: ["Live bill, waiting bill, committee with an unknown next meeting", "The week's record by day"],
      demo: () => {
        const c = L.client("hospitals");
        const sp = L.split(c.id) || { fresh: [] };
        return page(`<div class="tm-follows">${(c.follows || []).map((r) => ui.teamFollow(L.status(r, c.id))).join("")}${ui.teamFollow(L.status("bill:2026S1:SB1"))}</div>` +
          ui.teamLog(L.byDay(sp.fresh.slice(0, 4))));
      },
    });
    kit.add({
      id: "team-task", group: "Blocks", name: "Punch list task", frame: "phone",
      helper: "SG.ui.teamTask({title, state, sub, href, src})",
      variants: ["To review", "Ready to export", "Done"],
      demo: () => {
        const ts = L.tasks();
        const t0 = ts[0] || { title: "Review the report", sub: [] };
        const all = [t0, { ...t0, state: "ready", title: t0.title.replace(/^Review/, "Export"), sub: [{ text: "Reviewed" }] },
          { ...t0, state: "done", title: t0.title.replace(/^Review/, "Export"), sub: [{ text: `Exported ${clock(now())}` }] }];
        return page(`<div class="tm-tasks">${all.map(ui.teamTask).join("")}</div>${ui.flag("demo")}`);
      },
    });
    kit.add({
      id: "team-clip", group: "Blocks", name: "Clip card", frame: "phone",
      helper: "SG.ui.teamClip({moment, text, saved, clip, cut, w}, {clip})",
      variants: ["Saved moment ready to clip", "Moment on a followed bill", "Your clip: the words you cut, its length, Recut and Watch"],
      demo: () => {
        /* a cut of the first twelve words of a ready moment, shaped like the clip surface stores it */
        const r = L.ready().find((x) => x.moment && (x.moment.words || []).length > 12);
        let yours = "";
        if (r) {
          const m = r.moment, ws = m.words.slice(0, 12), off = m.cut_offset_ms || 0;
          const c = { moment: String(m.id).replace(/^moment:/, ""), t0: (off + ws[0].s) / 1000, t1: (off + ws[11].e) / 1000, words: ws.map((w) => w.w).join(" "), ratio: "9:16" };
          const v = L.clipText(c, m);
          if (v) yours = ui.teamClip({ clip: c, moment: m, text: v.text, w: v.w, cut: Math.round((c.t1 - c.t0) * 1000) });
        }
        return page(`<div class="tm-clips">${L.ready().slice(0, 2).map((x) => ui.teamClip(x)).join("")}${yours}</div>`);
      },
    });
  }
})();
