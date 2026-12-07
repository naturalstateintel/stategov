/* Peek: look without leaving (review/beauty/BRIEF2.md, "Lane peek").

   Rest the pointer on a link to a bill, a legislator or a committee and a small glass card says what the page behind
   it would say first: where the bill is now and its path, who the member is and when they last spoke, when the
   committee meets. The link under the pointer stays the one action: the card holds no controls and never takes the
   pointer (pointer-events: none), so it can never sit between the reader and a click.

   SG.lane.peek
     open(elOrSelector, {by, x, animate})  open the card for that link now (QA frames and motion strips)
     close()                               close it now
     isOpen(), anchor()                    what is showing
     accepts(el)                           the link this element would peek, or null

   Scope: pointer devices at the desk width only. Never the sidebar, the top bar, the phone capsule, anything inside a
   layer or inside the card, a control inside a row link, a row that is the page's current selection, or a link to the
   record the page already shows. Every word comes from the calls the full page makes (SG.lane.bill.model, SG.db.person,
   SG.db.committee, SG.say), with the same data-src, so the card can never disagree with the page it previews.

   Lighter than a layer: no focus trap, no outside-click registration, not in the layer stack. It stays shut while a
   real layer is open and closes when one opens. One card, one element (#pk, role="tooltip"), no network. */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const ui = SG.ui || {};
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };
  const L = ((SG.lane = SG.lane || {}).peek = SG.lane.peek || {});
  const ids = (...xs) => (ui.ids ? ui.ids(...xs) : []);
  const srcA = (...xs) => { const a = ids(...xs); return a.length ? ` data-src="${esc(a.join(" "))}"` : ""; };
  const tag = (...xs) => srcA(...xs) || " data-ui";
  const past = (at) => !at || SG.clock.isPast(at);
  const say = (kind, x, o) => db(() => SG.say(kind, x, o), "") || "";
  const sayOf = (kind, x, o) => db(() => SG.say.of(kind, x, o), null);
  /* a Demo or Generated source says so beside the fact, as the bill page's count line does */
  const mark = (...xs) => {
    const P = SG.prov || {}, kinds = ids(...xs).map((i) => String((P[i] || {}).kind || ""));
    return kinds.some((k) => /^demo/.test(k)) ? ui.flag("demo") : kinds.some((k) => /^gen/.test(k)) ? ui.flag("generated") : "";
  };

  /* ---------- which record a link opens ---------- */
  const HREF = /^#\/(bill|legislator|committee)\/([^/?#]+)/;
  const resolve = (href) => {
    const m = HREF.exec(String(href || ""));
    if (!m) return null;
    const id = db(() => decodeURIComponent(m[2]), m[2]);
    if (m[1] === "bill") {
      const BB = SG.lane.bills, BL = SG.lane.bill;
      const shown = (fb) => !!fb && (BB.shown ? db(() => BB.shown(fb), false) : db(() => BB.all().includes(fb), false));
      /* a bill from another session has no replay model: the Bills lane's own record */
      if (BB && BB.isOther && BB.isOther(id)) { const fb = db(() => BB.get(id), null); return shown(fb) ? { kind: "bill", key: `bill:${fb.key}`, cat: fb } : null; }
      const model = BL && BL.model ? db(() => BL.model(id), null) : null;
      if (model && model.bill) return { kind: "bill", key: model.bill.ref, model };
      const fb = BB && BB.get ? db(() => BB.get(id), null) : null;
      return shown(fb) ? { kind: "bill", key: `bill:${fb.key}`, cat: fb } : null;
    }
    if (m[1] === "legislator") { const p = db(() => SG.db.person(id), null); return p ? { kind: "legislator", key: p.id, p } : null; }
    const c = db(() => SG.db.committee(id), null);
    return c ? { kind: "committee", key: c.id, c } : null;
  };

  /* ---------- the cards ---------- */
  /* "You follow HB1001" and the week's bars, the same bars the sidebar's Following row draws */
  const followLine = (ref, text) => {
    const level = db(() => SG.db.followLevel(ref), null);
    if (!level || level === "Off") return "";
    const F = SG.shell && SG.shell.follows ? db(() => SG.shell.follows(), null) : null;
    const row = F ? (F.groups || []).flatMap((g) => g.rows || []).find((r) => r.f && r.f.ref === ref) : null;
    const bars = row && row.days && row.days.length && ui.bars ? ui.bars(row.days, { aria: row.aria }) : "";
    return `<p class="pk-follow"><span class="pk-follow-t"${tag(ref, "demo:follows")}>${esc(text)}</span>${bars}</p>`;
  };

  /* the path: Today's five stations (its story card's track), from the same thread, read at the clock.
     Done in green, the one it is at in teal with the live halo, the next one dashed, the rest empty. */
  const CHN = { H: "House", S: "Senate" };
  const pathOf = (model) => {
    const b = model.bill;
    const o = b.chamber === "S" ? "S" : "H", x = o === "H" ? "S" : "H";
    const steps = (model.steps || []).filter((s) => s && past(s.at));
    const by = (st) => steps.filter((s) => s.stage === st).pop() || null;
    const defs = [
      { st: `committee_${o}`, long: `${CHN[o]} committee`, short: "Cmte", ch: o },
      { st: `passed_${o}`, long: `${CHN[o]} floor`, short: CHN[o], ch: o, floor: true },
      { st: `committee_${x}`, long: `${CHN[x]} committee`, short: "Cmte", ch: x },
      { st: `passed_${x}`, long: `${CHN[x]} floor`, short: CHN[x], ch: x, floor: true },
      { st: "governor", long: "Governor", short: "Gov" },
    ];
    const live = b.live && past(b.live.since) ? b.live : null;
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
    const sub = (d) => {
      if (d.state === "done" && d.rec) {
        const tally = /(\d{1,3}-\d{1,3})/.exec(d.rec.label || ""), act = /\b(Act \d+)\b/.exec(d.rec.label || "");
        const t = tally && d.floor ? tally[1] : act ? act[1] : "";
        return t ? `<span class="pk-st-s"${srcA(d.rec.src)}>${esc(t)}</span>` : "";
      }
      if (d.state === "now") return `<span class="pk-st-s pk-st-s--now"${srcA(live ? live.src : d.sent.src)}>Now</span>`;
      return "";
    };
    const word = (d) => `${d.long}${d.state === "now" ? ", now" : d.state === "next" ? ", next" : d.state === "done" ? ", done" : ""}`;
    return `<ol class="pk-path" aria-label="${esc(`${b.label} path`)}">` +
      defs.map((d, i) => `<li class="pk-st is-${d.state}${d.state === "done" && defs[i + 1] && /^(done|now)$/.test(defs[i + 1].state) ? " is-through" : ""}" aria-label="${esc(word(d))}"><i class="pk-st-dot" aria-hidden="true"></i>` +
        `<span class="pk-st-l" data-ui>${esc(d.short)}</span>${sub(d)}</li>`).join("") + `</ol>`;
  };

  const billCard = (model) => {
    const b = model.bill, ref = b.ref;
    const st = sayOf("status", ref);
    const live = !!(st && /\blive\b/.test(st.form || ""));
    const status = say("status", ref);
    /* the count line: the phrasebook's own words; it goes quiet once the roll call lands (the status and path say it) */
    const c = can("whip") ? model.count : null;
    const exp = c ? say("expected", c, { landed: true }) : "";
    const expMark = exp ? mark(c.src, c.basis && c.basis.src, c.threshold && c.threshold.src) : "";
    return `<div class="pk-b pk-b--bill">` +
      `<p class="pk-eye"${tag(b.src)}>${esc(b.label)}</p>` +
      `<p class="pk-title"${tag(b.src)}>${esc(b.title_plain || b.title || "")}</p>` +
      (status ? `<p class="pk-status${live ? " is-live" : ""}">${live && ui.dot ? ui.dot() : ""}${status}</p>` : "") +
      pathOf(model) +
      (exp ? `<p class="pk-count" data-mark-scope>${exp}${expMark}</p>` : "") +
      followLine(ref, `You follow ${b.label}`) + `</div>`;
  };

  /* a bill from another session: number, session, title, where its record stands, its sponsor */
  const catCard = (fb) => {
    const BB = SG.lane.bills;
    const stage = db(() => BB.stage(fb), null), sp = db(() => BB.sponsor(fb), null);
    const sess = db(() => BB.sessionWords(BB.session(fb.session), fb.session), "");
    return `<div class="pk-b pk-b--bill">` +
      `<p class="pk-eye"${tag(fb.src)}>${esc(fb.id)}${sess ? `<span class="pk-eye-s">${esc(sess)}</span>` : ""}</p>` +
      `<p class="pk-title pk-title--long"${tag(fb.src)}>${esc(db(() => BB.title(fb), fb.title) || "")}</p>` +
      (stage && stage.text ? `<p class="pk-status"${tag(stage.src)}>${esc(stage.text)}</p>` : "") +
      (sp && sp.text ? `<p class="pk-meta"><span class="pk-k" data-ui>Sponsor</span><span${tag(sp.src)}>${esc(sp.text)}</span></p>` : "") +
      followLine(db(() => BB.ref(fb), `bill:${fb.key}`), `You follow ${fb.id}`) + `</div>`;
  };

  /* ---------- before you walk up: the member on the record the page behind the card is about ----------
     On a bill or count page, what this member has done on that bill (sponsor, recorded vote, the team's mark and
     holder, their latest words on it); on a committee or hearing page, their seat on that committee and their latest
     words in that room. Each line is the same call the full page makes, with its data-src; a line with no record is
     not drawn, and no lines means no section. Every other page keeps the plain card. */
  const CTX = /^#\/(bill|count|hearing|committee)\/([^/?#]+)(?:\?([^#]*))?/;
  const hereCtx = () => {
    const m = CTX.exec(String(location.hash || ""));
    if (!m) return null;
    const id = db(() => decodeURIComponent(m[2]), m[2]);
    if (m[1] === "bill" || m[1] === "count") {
      const b = db(() => SG.db.bill(id), null);
      if (!b || !b.ref) return null;
      const ch = m[1] === "count" ? (/(?:^|&)chamber=([SH])\b/.exec(m[3] || "") || [])[1] || null : null;
      const tw = b.twin_ref ? db(() => SG.db.bill(b.twin_ref), null) : null;
      return { kind: "bill", b, tw, ch };
    }
    if (m[1] === "committee") { const c = db(() => SG.db.committee(id), null); return c ? { kind: "committee", c, cms: [c] } : null; }
    const h = db(() => SG.db.hearing(id), null);
    if (!h) return null;
    const cms = (h.committee_ids || []).map((cid) => db(() => SG.db.committee(cid), null)).filter(Boolean);
    return { kind: "hearing", h, cms };
  };
  const ROLE = { chair: "Chair", vice_chair: "Vice chair", co_chair: "Co-chair", member: "Member" };
  const CHW = { H: "House", S: "Senate" };
  const VOTED = { yes: "Voted yes on", no: "Voted no on", present: "Voted present on", not_voting: "Did not vote on", excused: "Excused from the vote on" };
  /* a quote held to a line or two: whole words, the record's own leading and trailing ellipses dropped */
  const QMAX = 120;
  const trimQ = (t) => {
    let s = String(t || "").replace(/\s+/g, " ").replace(/^(\.\.\.|…)\s*/, "").replace(/\s*(\.\.\.|…)$/, "").trim();
    if (s.length > QMAX) s = s.slice(0, QMAX).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "") + "…";
    return s;
  };
  const quoteLine = (mo) => {
    if (!mo) return "";
    const q = mo.quote_line && mo.quote_line.text ? mo.quote_line : null;
    const text = trimQ(q ? q.text : mo.excerpt);
    const src = srcA(q ? q.src : mo.excerpt_src, mo.id, mo.speaker_src);
    if (!text || !src) return "";
    const when = say("moment-time", mo);
    return `<p class="pk-ctx-q">${when ? `<span class="pk-ctx-qt">${when}</span>` : ""}<span class="pk-ctx-qx"${src}>“${esc(text)}”</span></p>`;
  };
  const line = (text, src, extra = "") => (text && src ? `<p class="pk-ctx-l"><span${src}>${esc(text)}</span>${extra}</p>` : "");
  const billCtx = (p, X, mos) => {
    const lid = p.legislator_id, b = X.b, tw = X.tw;
    const out = [];
    /* sponsorship: this bill, else its companion (the count lane's wording, rule 26) */
    const spOf = (bb) => { const s = bb && (bb.sponsors || []).find((x) => x.legislator_id === lid); return s ? { s, bb } : null; };
    const sp = spOf(b) || spOf(tw);
    if (sp) {
      const t = sp.s.sponsor_type === "primary" ? `Sponsor of ${sp.bb.label}${CHW[sp.s.chamber] ? ` in the ${CHW[sp.s.chamber]}` : ""}` : `Cosponsor of ${sp.bb.label}`;
      out.push(line(t, srcA(sp.s.src, sp.bb.id)));
    }
    /* the recorded vote: this bill's roll call first, then the companion's, latest first */
    const labelOf = (k) => (k === b.label ? b.label : tw && k === tw.label ? tw.label : null);
    const vs = (p.votes || []).filter((v) => labelOf(v.bill_id) && past(v.at)).sort((x, y) => (x.bill_id === b.label ? 0 : 1) - (y.bill_id === b.label ? 0 : 1) || SG.time.ms(y.at) - SG.time.ms(x.at));
    const v = vs[0];
    if (v && VOTED[v.pos]) out.push(line(`${VOTED[v.pos]} ${labelOf(v.bill_id)}`, srcA(v.src)));
    /* the team's count in this member's chamber: their mark and who holds them, Demo when it is the demo team's */
    const C = SG.lane.count;
    const ch = X.ch || p.chamber;
    if (C && C.model && p.chamber === ch && can("whip")) {
      const key = String(b.ref).split(":").pop();
      const M = db(() => C.model(key, ch), null);
      const r = M && (M.rows || []).find((x) => x.m && x.m.legislator_id === lid && !x.vacant);
      if (r) {
        const mk = (M.marks.floor && M.marks.floor.get(r.key)) || (M.marks.committee && M.marks.committee.get(r.key)) || null;
        const h = M.started || mk ? db(() => C.holder(M, r), null) : null;
        const t = mk && mk.pos && M.mate ? M.mate(mk.by) : null;
        const markA = mk && mk.pos ? srcA(M.c && M.c.src, t && t.src, mk.mine && M.me ? M.me.src : null) : "";
        const holdA = h && h.teammate ? srcA(h.src, h.teammate.src) : "";
        const holdT = holdA ? `Held by ${M.me && h.teammate.id === M.me.id ? "you" : h.teammate.name}` : "";
        /* two short lines, the mark with the Demo flag beside it, then who holds them: each stays on one line */
        const head = markA ? `<span${markA}>Marked ${esc(mk.pos)}</span>` : holdA ? `<span${holdA}>${esc(holdT)}</span>` : "";
        if (head) {
          out.push(`<div class="pk-ctx-c" data-mark-scope><p class="pk-ctx-l"><span class="pk-k" data-ui>Count</span>${head}${M.mode === "demo" ? ui.flag("demo") : ""}</p>` +
            (markA && holdA ? `<p class="pk-ctx-l"><span${holdA}>${esc(holdT)}</span></p>` : "") + `</div>`);
        }
      }
    }
    /* their latest words on it: a moment about this bill or its companion, else one in a hearing that took it up */
    const refs = [b.ref, tw && tw.ref].filter(Boolean);
    const on = mos.find((m) => (m.bills || []).some((x) => refs.includes(x)));
    const inRoom = on ? null : mos.find((m) => { const hh = db(() => SG.db.hearing(m.hearing_id), null); return hh && (hh.bills || []).some((x) => refs.includes(x)); });
    out.push(quoteLine(on || inRoom));
    const body = out.filter(Boolean).join("");
    return body ? `<div class="pk-ctx"><p class="pk-ctx-h"${srcA(b.src)}>On ${esc(b.label)}</p>${body}</div>` : "";
  };
  const roomCtx = (p, X, mos) => {
    const lid = p.legislator_id, out = [];
    X.cms.forEach((c) => {
      const r = (c.roster || []).find((x) => x.legislator_id === lid);
      const name = c.short || c.name || "";
      if (r && name) out.push(line(`${ROLE[r.role] || "Member"}${X.kind === "hearing" || X.cms.length > 1 ? ` of ${name}` : ""}`, srcA(r.src)));
    });
    const hids = X.kind === "hearing" ? [X.h.hearing_id] : (X.c.hearings || []).map((h) => h.hearing_id);
    out.push(quoteLine(mos.find((m) => hids.includes(m.hearing_id))));
    const body = out.filter(Boolean).join("");
    return body ? `<div class="pk-ctx"><p class="pk-ctx-h" data-ui>${X.kind === "hearing" ? "In this hearing" : "In this committee"}</p>${body}</div>` : "";
  };
  const contextOf = (p, mos) => {
    const X = hereCtx();
    if (!X || !p || !p.legislator_id) return "";
    return db(() => (X.kind === "bill" ? billCtx(p, X, mos) : roomCtx(p, X, mos)), "") || "";
  };

  const personCard = (p) => {
    const PL = SG.lane.people || {};
    const seat = p.role_title || (p.chamber === "S" ? "Senator" : p.chamber === "H" ? "Representative" : "");
    const name = (PL.bare ? db(() => PL.bare(p), "") : "") || p.name || p.full_name || p.display_name || "";
    const cms = PL.committeesOf ? db(() => PL.committeesOf(p), []) : [];
    /* each committee is its own piece, so fitCms() can drop whole names from the end and say how many it dropped */
    const cmNames = cms.map((c) => say("committee", c.id || c.committee_id) || (c.short || c.name ? `<span${tag(c.src)}>${esc(c.short || c.name)}</span>` : "")).filter(Boolean);
    const cmLine = cmNames.map((h, i) => `<span class="pk-cm">${i ? `<span data-ui>, </span>` : ""}${h}</span>`).join("") +
      (cmNames.length > 1 ? `<span class="pk-cm-more"${tag(cms.map((c) => c.src))} hidden></span>` : "");
    /* the last time they spoke in a moment the app holds: confirmed speaker, words already said (the member page's rule) */
    const mos = PL.momentsOf ? db(() => PL.momentsOf(p), []) || [] : [];
    const ctx = contextOf(p, mos);
    const mo = mos[0] || null;
    let spoke = "";
    /* on a bill, count, committee or hearing page the section about that record replaces the generic last-spoke line */
    if (mo && !ctx) {
      const bill = (mo.bills || []).map((r) => db(() => SG.db.bill(r), null)).filter(Boolean)[0];
      const room = say("room", mo.hearing_id), when = say("moment-time", mo);
      const what = bill ? `<span class="pk-spoke-t"${tag(mo.bill_src, mo.id, mo.speaker_src)}>Spoke on ${esc(bill.label)}</span>`
        : `<span class="pk-spoke-t"${tag(mo.speaker_src, mo.id)}>Spoke</span>`;
      spoke = `<p class="pk-spoke">${what}<span class="pk-spoke-w">${room}${room && when ? `<span class="pk-sep" data-ui aria-hidden="true">·</span>` : ""}${when}</span></p>`;
    }
    return `<div class="pk-b pk-b--person">` +
      `<div class="pk-who">${ui.portrait ? ui.portrait(p, { size: "m", cls: "pk-face", alt: "" }) : ""}<div class="pk-who-t">` +
      (seat ? `<p class="pk-eye"${tag(p.src)}>${esc(seat)}</p>` : "") +
      `<p class="pk-title"${tag(p.src)}>${esc(name)}</p>` +
      (p.district_label ? `<p class="pk-status"${tag(p.src)}>${esc(p.district_label)}</p>` : "") +
      `</div></div>` +
      (cmLine ? `<p class="pk-cms">${cmLine}</p>` : "") + (ctx || spoke) + `</div>`;
  };

  const committeeCard = (c) => {
    const PL = SG.lane.people || {};
    const st = PL.meetingState ? db(() => PL.meetingState(c), null) : null;
    const h = st ? st.live || st.next || st.last : null;
    const hid = h ? h.hearing_id || h.id : null;
    const met = hid ? say("met", hid, { today: true }) : "";
    const name = say("committee", c.id || c.committee_id) || `<span${tag(c.src)}>${esc(c.short || c.name || "")}</span>`;
    const follow = followLine(c.id, "You follow this committee");
    /* a name alone is what the link already says: no card */
    if (!met && !follow) return "";
    return `<div class="pk-b pk-b--cm">` +
      `<p class="pk-eye" data-ui>Committee</p>` +
      `<p class="pk-title">${name}</p>` +
      (met ? `<p class="pk-status${st.live ? " is-live" : ""}">${st.live && ui.dot ? ui.dot() : ""}${met}</p>` : "") +
      follow + `</div>`;
  };

  /* A member of many committees: the line holds two rows of whole names, then counts the rest. Measured, because the
     names are the record's and run from "Joint Budget" to a full council subcommittee. */
  const fitCms = (box) => {
    const line = box.querySelector(".pk-cms"), more = line && line.querySelector(".pk-cm-more");
    if (!more) return;
    const items = [...line.querySelectorAll(".pk-cm")];
    const cs = getComputedStyle(line), lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.42;
    let shown = items.length;
    while (shown > 1 && line.getBoundingClientRect().height > lh * 2 + 1) {
      items[--shown].hidden = true;
      more.hidden = false; more.textContent = ` and ${items.length - shown} more`;
    }
  };

  const render = (rec) => db(() => (rec.kind === "bill" ? (rec.model ? billCard(rec.model) : catCard(rec.cat))
    : rec.kind === "legislator" ? personCard(rec.p) : committeeCard(rec.c)), "");

  /* ---------- which links peek ---------- */
  const LINK = "a[href], [data-href]";
  const CONTROL = "button, input, select, textarea, label, summary, [role=button], [role=menuitem], [role=tab]";
  /* shell chrome, layers and the card itself never peek; [data-no-peek] lets a surface opt a region out */
  const NEVER = ".sg-side, .sg-top, .sg-cap, .sg-layer, .pk, [data-no-peek]";
  const hrefOf = (a) => (a.matches("a[href]") ? a.getAttribute("href") : a.getAttribute("data-href")) || "";
  const linkOf = (t) => {
    if (!t || !t.closest) return null;
    const a = t.closest(LINK);
    if (!a || a.closest(NEVER) || !HREF.test(hrefOf(a))) return null;
    /* a control inside a row link is its own action; the row the page already shows beside the list is not news */
    const ctl = t.closest(CONTROL);
    if (ctl && ctl !== a && a.contains(ctl)) return null;
    if (a.matches('[aria-current], [aria-selected="true"], .is-sel')) return null;
    return a;
  };
  const shell = () => document.querySelector(".sg-shell[data-shell]");
  const mq = window.matchMedia ? window.matchMedia("(hover: hover) and (pointer: fine)") : null;
  const fine = () => !!(mq && mq.matches) && (SG.shell && SG.shell.isDesk ? !!db(() => SG.shell.isDesk(shell()), false) : window.innerWidth >= 1024);
  const layerUp = () => !!(ui.topLayer && db(() => ui.topLayer(), null)) || !!document.querySelector(".sg-layer");

  /* ---------- the one card ---------- */
  const S = { a: null, open: false, by: "", timer: 0, grace: 0, x: -1, y: -1, moved: -1e9, armed: false, mute: null, anim: null, shut: -1e9, wired: null, here: undefined, html: "" };
  const LIVE = 120;   /* ms since the pointer last moved in which it still counts as moving (a threshold, not motion) */
  let el = null, host = null, watch = null;
  const ms = (name, fallback) => { const v = ui.motion ? ui.motion(name) : NaN; return typeof v === "number" && isFinite(v) ? v : fallback; };
  const px = (name, fallback) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--" + name)); return isFinite(v) ? v : fallback; };
  const mount = () => {
    if (el && el.isConnected) return el;
    host = shell() || document.body;
    el = document.createElement("div");
    el.id = "pk"; el.className = "pk"; el.hidden = true;
    el.setAttribute("role", "tooltip");
    host.appendChild(el);
    if (watch) watch.disconnect();
    /* a real layer opened (a menu, a sheet, the palette): the card goes at once */
    if (window.MutationObserver) { watch = new MutationObserver(() => { if (S.open && layerUp()) close(true); }); watch.observe(host, { childList: true }); }
    return el;
  };
  /* described-by only for a keyboard peek, so a screen reader hears the card once, on the link it belongs to */
  const wire = (a) => {
    const cur = (a.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    if (!cur.includes("pk")) a.setAttribute("aria-describedby", cur.concat("pk").join(" "));
    S.wired = a;
  };
  const unwire = () => {
    const a = S.wired; S.wired = null;
    if (!a) return;
    const rest = (a.getAttribute("aria-describedby") || "").split(/\s+/).filter((x) => x && x !== "pk");
    if (rest.length) a.setAttribute("aria-describedby", rest.join(" ")); else a.removeAttribute("aria-describedby");
  };
  const stopAnim = () => { const an = S.anim; S.anim = null; if (an) { try { an.cancel(); } catch (e) { /* already gone */ } } };
  const seen = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };

  /* above or below the link by the room there is, inside the reading area: right of the sidebar, under the top bar.
     A short link holds the card by its left edge; a full-width row holds it near the pointer. */
  const place = (a, by) => {
    const hr = host.getBoundingClientRect(), r = a.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const inset = px("peek-inset", 12), gap = px("peek-gap", 8), pad = px("peek-pad", 16);
    const q = (sel) => seen(document.querySelector(`.sg-shell[data-shell] ${sel}`));
    const sr = q(".sg-side"), tr = q(".sg-top");
    let x0 = Math.max(hr.left, sr ? sr.right : hr.left) + inset, x1 = Math.min(hr.right, window.innerWidth) - inset;
    /* the page's own text edges, when the card fits between them: it lines up with the column it describes */
    const frame = a.closest(".sg-frame");
    if (frame) {
      const fr = frame.getBoundingClientRect(), cs = getComputedStyle(frame);
      const f0 = Math.max(x0, fr.left + (parseFloat(cs.paddingLeft) || 0)), f1 = Math.min(x1, fr.right - (parseFloat(cs.paddingRight) || 0));
      if (f1 - f0 >= w) { x0 = f0; x1 = f1; }
    }
    const wide = r.width > w + pad * 2;
    const atPointer = wide && by === "pointer" && S.x >= r.left && S.x <= r.right;
    let x = atPointer ? S.x - pad * 2 : r.left;
    if (wide) x = Math.max(r.left, Math.min(x, r.right - w));
    x = Math.max(x0, Math.min(x, x1 - w));
    const y0 = Math.max(hr.top, tr ? tr.bottom : hr.top) + gap;
    let y1 = Math.min(hr.bottom, window.innerHeight) - inset;
    const fit = (lim) => (r.bottom + gap + h <= lim ? "below" : r.top - gap - h >= y0 ? "above" : "");
    /* the live dock floats at the foot of the column: the card stays clear of it when there is room to */
    const dk = q(".dk");
    const clear = dk && x < dk.right && x + w > dk.left ? dk.top - gap : y1;
    let side = clear < y1 ? fit(clear) : "";
    if (side) y1 = clear; else side = fit(y1) || (y1 - r.bottom >= r.top - y0 ? "below" : "above");
    const y = Math.max(y0, Math.min(side === "below" ? r.bottom + gap : r.top - gap - h, y1 - h));
    const ax = atPointer ? S.x : r.left + Math.min(r.width / 2, pad * 2);
    el.style.left = `${Math.round(x - hr.left)}px`;
    el.style.top = `${Math.round(y - hr.top)}px`;
    el.style.setProperty("--pk-ox", `${Math.round(Math.max(pad, Math.min(ax - x, w - pad)))}px`);
    el.dataset.side = side;
    return side;
  };

  const hereKey = () => { if (S.here === undefined) { const rec = resolve(location.hash); S.here = rec ? rec.key : null; } return S.here; };
  function close(now) {
    clearTimeout(S.timer); clearTimeout(S.grace); S.timer = S.grace = 0;
    if (!S.open) return;
    S.open = false; S.a = null; S.by = ""; S.html = ""; S.shut = performance.now();
    unwire(); stopAnim();
    const box = el;
    const done = () => { if (!S.open && box) { box.hidden = true; box.innerHTML = ""; } };
    const out = now || !ui.anim ? null : ui.anim(box, [{ opacity: 1 }, { opacity: 0 }], { dur: "dur-1", ease: "ease-out" });
    if (!out) return done();
    S.anim = out;
    out.onfinish = () => { done(); if (S.anim === out) stopAnim(); };
  }
  function show(a, by, o = {}) {
    clearTimeout(S.timer); clearTimeout(S.grace); S.timer = S.grace = 0;
    if (!a || !a.isConnected || !fine() || layerUp()) { close(true); return false; }
    const rec = resolve(hrefOf(a));
    const html = rec && rec.key !== hereKey() ? render(rec) : "";
    if (!html) { close(true); return false; }
    const wasOpen = S.open;
    mount();
    /* the newest floating thing sits on top of the others of its rank (the dock mounts after the first card) */
    if (host.lastElementChild !== el) host.appendChild(el);
    unwire(); stopAnim();
    el.innerHTML = html;
    el.dataset.kind = rec.kind;
    el.hidden = false;
    fitCms(el);
    S.open = true; S.a = a; S.by = by; S.html = html;
    const side = place(a, by);
    if (by === "key") wire(a);
    /* from one peeked link to the next the card is simply there; a first open grows a little out of the link's side */
    if (o.animate !== false && (!wasOpen || o.animate) && ui.anim) {
      const lift = px("s-1", 4) * (side === "below" ? -1 : 1), scale = px("peek-scale", 0.97);
      S.anim = ui.anim(el, [{ opacity: 0, transform: `translateY(${lift}px) scale(${scale})` }, { opacity: 1, transform: "none" }], { dur: "dur-1", ease: "ease-out" });
    }
    return true;
  }

  /* ---------- intent ---------- */
  const want = (a, by) => {
    clearTimeout(S.grace); S.grace = 0;
    if (S.open && S.a === a) return;
    clearTimeout(S.timer);
    /* a card is showing, or just was: the next link answers at once */
    const warm = S.open || performance.now() - S.shut < ms("peek-grace", 140) * 2;
    if (warm) show(a, by); else S.timer = setTimeout(() => show(a, by), ms("peek-delay", 350));
  };
  const leave = (by) => {
    clearTimeout(S.timer); S.timer = 0;
    if (!S.open || S.grace || (by && S.by !== by)) return;
    S.grace = setTimeout(() => close(false), ms("peek-grace", 140));
  };
  const over = (t) => {
    /* the pointer on the card itself keeps it open, so a reader can move onto it to read it (WCAG 1.4.13) */
    if (S.open && el && t && el.contains(t)) { clearTimeout(S.grace); S.grace = 0; return; }
    /* after Escape nothing reopens until the pointer moves: the link under a closed card is not a new request */
    if (S.esc && S.esc[0] === S.x && S.esc[1] === S.y) return;
    S.esc = null;
    const a = fine() ? linkOf(t) : null;
    if (S.mute) { if (a === S.mute) return; S.mute = null; }
    if (a) want(a, "pointer"); else leave("pointer");
  };

  /* The pointer has to really move before a card opens: after a route change, a scroll or a page load the browser
     reports the link that slid under a resting pointer, and that is not intent. */
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const moved = e.clientX !== S.x || e.clientY !== S.y;
    S.x = e.clientX; S.y = e.clientY;
    if (moved) S.moved = performance.now();
    if (moved && !S.armed) { S.armed = true; over(e.target); }
  }, { capture: true, passive: true });
  document.addEventListener("pointerover", (e) => { if (e.pointerType !== "touch" && S.armed) over(e.target); }, true);
  document.documentElement.addEventListener("pointerleave", () => leave("pointer"));
  /* a press is the link's own action: the card goes, and stays shut until the pointer leaves that link */
  document.addEventListener("pointerdown", (e) => { S.mute = linkOf(e.target); close(true); }, true);
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !S.open) return;
    /* Escape closes the card and nothing else (the lightest thing on screen goes first) */
    e.stopPropagation();
    if (S.by === "pointer") { S.mute = S.a; S.esc = [S.x, S.y]; }
    close(true);
  }, true);
  /* Only a scroll that moves what is under the pointer counts: the page, or a scroller the pointer is inside. A
     transcript that follows the room in another column scrolls all day and is not the reader's doing. */
  document.addEventListener("scroll", (e) => {
    const t = e.target;
    const page = t === document || t === document.documentElement || t === document.body;
    let under = page;
    if (!under && t && t.getBoundingClientRect) { const r = t.getBoundingClientRect(); under = S.x >= r.left && S.x <= r.right && S.y >= r.top && S.y <= r.bottom; }
    if (S.open && (page || (t && t.contains && t.contains(S.a)))) close(true);
    if (!under) return;
    clearTimeout(S.timer); S.timer = 0;
    /* a pointer that is moving right now is still pointing: ask again for what it is on. A resting one waits for a move. */
    if (performance.now() - S.moved < LIVE) over(document.elementFromPoint(S.x, S.y)); else S.armed = false;
  }, { capture: true, passive: true });
  /* the keyboard: the same card after the same wait when a link takes visible focus, gone on blur */
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t || !t.matches || !db(() => t.matches(":focus-visible"), false) || !fine()) return;
    const a = linkOf(t);
    if (a && a === t) want(a, "key");
  });
  document.addEventListener("focusout", () => { if (S.by !== "pointer") { clearTimeout(S.timer); S.timer = 0; } if (S.open && S.by === "key") close(true); });
  window.addEventListener("blur", () => close(true));
  window.addEventListener("resize", () => close(true));
  if (SG.on) {
    SG.on("route", () => { S.here = undefined; S.armed = false; S.mute = null; close(true); });
    /* the clock moved: the link may be gone, or its record may read differently now */
    SG.on("tick", () => {
      if (!S.open) return;
      if (!S.a || !S.a.isConnected || layerUp()) { close(true); return; }
      const rec = resolve(hrefOf(S.a)), html = rec ? render(rec) : "";
      if (!html) { close(true); return; }
      if (html !== S.html) { el.innerHTML = html; S.html = html; fitCms(el); place(S.a, S.by); }
    });
    SG.on("follows", () => { if (S.open && S.a && S.a.isConnected) show(S.a, S.by); });
  }

  /* ---------- for QA frames and motion strips ---------- */
  L.open = (target, o = {}) => {
    const t = typeof target === "string" ? document.querySelector(target) : target;
    const a = t ? linkOf(t) : null;
    if (!a) { close(true); return false; }
    const r = a.getBoundingClientRect();
    if (o.by !== "key") { S.x = typeof o.x === "number" ? r.left + o.x : r.left + Math.min(r.width / 2, 160); S.y = r.top + r.height / 2; }
    S.mute = null;
    return show(a, o.by === "key" ? "key" : "pointer", { animate: o.animate !== false });   /* a strip wants the opening every time */
  };
  L.close = () => close(true);
  L.isOpen = () => S.open;
  L.anchor = () => S.a;
  L.accepts = (t) => (fine() ? linkOf(typeof t === "string" ? document.querySelector(t) : t) : null);
})();
