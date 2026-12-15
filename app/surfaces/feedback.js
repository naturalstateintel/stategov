/* Expert feedback pages (components/feedback.js holds the lane and the blocks):
     #/feedback                          every request for expert feedback: who was asked, who answered, who is overdue,
                                         a nudge for each person still out, and the position written from the answers
     #/feedback/answer/<request>/<person> the sample account's expert view: what one person sees from their link. No
                                         login, one bill, one question, and only their own answer. Signed in, the real
                                         expert page is review.html (core/review-page.js) */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const esc = (s) => SG.esc(s);
  const F = () => SG.lane && SG.lane.feedback;
  const C = () => SG.lane && SG.lane.college;
  const ids = (...xs) => ui.ids(...xs);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const dot = `<span class="fb-dot" aria-hidden="true">·</span>`;
  const n = (x, one, many) => `${Number(x).toLocaleString("en-US")} ${x === 1 ? one : many || one + "s"}`;
  const keepFocus = (root, fn) => {
    const a = document.activeElement;
    const attr = a && root.contains(a) ? [...a.attributes].find((x) => /^data-fb/.test(x.name)) : null;
    const extra = attr ? ["data-val", "data-req", "data-p", "href"].filter((key) => a.hasAttribute(key))
      .map((key) => `[${key}="${CSS.escape(a.getAttribute(key))}"]`).join("") : "";
    fn();
    if (attr) { const b = root.querySelector(`[${attr.name}="${CSS.escape(attr.value)}"]${extra}`); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* gone */ } } }
  };

  /* ================= #/feedback ================= */
  let filter = "all";
  const day = (ms) => (ms ? SG.time.date(ms) : "");
  const when = (ms) => (ms ? `${SG.time.date(ms)}, ${SG.time.clock(ms)}` : "");
  /* initials from the name, else the email's local part only (components/feedback.js, F.initials) */
  const av = (p) => `<span class="fb-av" aria-hidden="true">${esc(F().initials(p.name, p.email))}</span>`;
  const billRef = (r) => (C() ? C().ref(r.key) : F().src(r));
  const route = (r) => { try { return C().route(r.key); } catch (e) { return "#/bills"; } };
  const first = (t) => { const m = /^[^.!?]*[.!?]/.exec(String(t || "").trim()); return (m ? m[0] : String(t || "")).trim(); };
  const who = (p) => F().nameOf(p.name) || p.email || "Someone";
  /* a state as a 6px dot and plain words (sg-status-dot), never a boxed pill */
  const DOT = { supports: "yea", amended: "yea", opposes: "nay", late: "nay", concerns: "warn", new: "muted", open: "open" };
  const stDot = (tone) => `sg-status-dot${DOT[tone] ? ` sg-status-dot--${DOT[tone]}` : ""}`;
  const reqId = (r) => `fb-r-${String(r.id).replace(/[^A-Za-z0-9_-]/g, "")}`;
  /* the bill's title as sent, else as the record has it now: a request never shows a bare number when the title is known */
  const titleOf = (r) => (r.bill && r.bill.title) || (() => { try { return C().title(r.key) || SG.lane.bills.title(F().bill(r.key)) || ""; } catch (e) { return ""; } })();

  /* one person on a request: who, their state and when, their answer, and what you can do */
  const personRow = (r, p) => {
    const f = F(), s = f.state(r, p), src = f.src(r), pSrc = p.demo ? "demo:college-reviewers" : src;
    const btn = (label, icon, attrs, o = {}) => ui.button(label, { kind: "quiet", size: "s", icon, attrs, ...o });
    /* the one next step keeps its word; logging an answer and the expert's link sit beside it as icons with their name */
    const logBtn = (label, o = {}) => btn(label, "check", `data-fb="log" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog" title="${esc(label)}"`, { aria: `${label} for ${who(p)}`, ...o });
    /* Remind keeps its word; Log a phone or email answer sits beside it as an icon that carries its name; then the
       person's own review link, to copy or to preview as they will see it (on the sample account, their expert view) */
    const canW = SG.canWrite(), link = p.added || s.closed ? "" : f.link(r, p);
    const tools = p.added ? "" : f.linkButtons(r, link, who(p));
    const acts = !canW ? tools : !s.answered && !r.closed && !s.closed
      ? (p.added ? "" : btn("Remind", "bell", `data-fb="nudge" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog"`, { aria: `Remind ${who(p)}` })) +
        logBtn("Log a phone or email answer", { iconOnly: !p.added }) + tools
      : s.answered && s.a.logged && !r.closed ? logBtn("Edit logged answer") + tools : tools;
    const w = s.answered && s.a.logged ? `<span class="fb-pr-w fb-p-lg"${tag(src)}>Logged by you${s.a.how ? `, ${esc(f.howSaid(s.a.how))}` : ""}${s.a.on ? `, ${esc(f.dueText(s.a.on))}` : ""}</span>`
      : s.answered ? `<span class="fb-pr-w"${tag(s.a.src || src)}>Answered ${esc(when(s.a.at))}${s.a.changed ? ", changed" : ""}</span>`
      : p.nudged ? `<span class="fb-pr-w"${tag(src)}>${p.nudgeSent ? "Reminded" : "Nudge drafted"} ${esc(day(p.nudged))}</span>`
      : s.opened ? `<span class="fb-pr-w"${tag(src)}>Opened ${esc(when(s.opened))}</span>`
      : p.added ? `<span class="fb-pr-w"${tag(src)}>No link sent</span>` : `<span class="fb-pr-w"${tag(src)}>Sent ${esc(day(r.at))}</span>`;
    /* a sample expert's Demo mark sits once in the request head (the article is the mark scope), not on every row */
    return `<li class="fb-pr fb-pr--${esc(s.tone)}">${av(p)}` +
      `<span class="fb-pr-n"><b${tag(pSrc)}>${esc(who(p))}</b>${p.role ? `<span class="fb-pr-r"${tag(pSrc)}>${esc(p.role)}</span>` : ""}</span>` +
      `<span class="fb-pr-s"><span class="${stDot(s.tone)} fb-pr-st"${tag(s.a && s.a.src ? s.a.src : src)}>${esc(s.text)}</span>${w}</span>` +
      `<span class="fb-pr-a">${acts}</span>` +
      (s.answered && s.a.comment ? ui.feedbackWhole(r.key, s.a.src || src) + `<p class="fb-pr-c"${tag(s.a.src || src)}>${esc(s.a.comment)}</p>` : "") + ui.feedbackNotes(r, s) + `</li>`;
  };

  /* the position under a request: what you wrote, or the form to write it once answers are in */
  const position = (r, c) => {
    const f = F(), syn = f.synthesis(r.key), sSrc = f.synSrc(r.key);
    if (syn && syn.position) {
      if (!SG.canWrite()) return `<p class="fb-posl-n"><span class="fb-lbl" data-ui>Position</span> <b${tag(sSrc)}>${esc(syn.position)}</b>${syn.note ? ` <span${tag(sSrc)}>${esc(syn.note)}</span>` : ""}</p>`;
      return `<details class="fb-posl"><summary><span class="fb-lbl" data-ui>Position</span><b${tag(sSrc)}>${esc(syn.position)}</b>` +
        (syn.at ? `<span class="fb-pr-w"${tag(sSrc)}>${esc(day(syn.at))}</span>` : "") + `<span class="fb-posl-c" data-ui>Change</span></summary>` +
        (syn.note ? `<p class="fb-posl-n"${tag(sSrc)}>${esc(syn.note)}</p>` : "") + `<div class="fb-posf">${ui.feedbackPositionForm(r.key)}</div></details>`;
    }
    if (!c.answered || !SG.canWrite()) return "";
    return `<div class="fb-posf">${ui.feedbackPositionForm(r.key)}</div>`;
  };

  /* one request: the bill, when it was asked and is due, each person, the position */
  const request = (r) => {
    const f = F(), c = f.counts(r), src = f.src(r), b = r.bill || {};
    const state = r.closed || c.answered >= c.asked ? "done" : c.late ? "late" : "wait";
    return `<article class="fb-req" id="${reqId(r)}" data-state="${state}" data-mark-scope>` +
      `<header class="fb-req-h">${allow(route(r)) ? `<a class="fb-req-no" href="${esc(route(r))}"${tag(billRef(r))}>${esc(b.id || r.key)}</a>` : `<b class="fb-req-no"${tag(billRef(r))}>${esc(b.id || r.key)}</b>`}` +
      (b.stage ? `<span class="${/\bnow\b/i.test(b.stage) ? "sg-status-dot sg-status-dot--live" : "sg-status-dot"} fb-req-st"${tag(billRef(r))}>${esc(b.stage)}</span>` : "") +
      (r.people.some((p) => p.demo) ? `<span class="fb-req-flag">${ui.flag("demo")}</span>` : "") +
      (titleOf(r) ? `<span class="fb-req-t"${tag(billRef(r))}>${esc(titleOf(r))}</span>` : "") +
      `<span class="fb-req-m"><span${tag(src)}>Asked ${esc(day(r.at))}</span>${dot}<span${tag(src)}>${r.closed ? "Closed" : `Due ${esc(f.dueText(r.due))}`}</span>` +
      `${dot}<span${tag(src)}>${c.answered} of ${c.asked} answered</span>${c.late ? `${dot}<span class="fb-late"${tag(src)}>${c.late} overdue</span>` : ""}` +
      (r.focus ? `${dot}<span${tag(src)}>${esc(f.focusShort(r.focus))}</span>` : "") + `</span></header>` + f.amendedRow(r) +
      (r.note ? `<p class="fb-req-note"${tag(src)}>${esc(r.note)}</p>` : "") +
      `<ul class="fb-prs">${r.people.map((p) => personRow(r, p)).join("")}</ul>` +
      position(r, c) +
      `<p class="fb-req-acts">${ui.button("Copy summary", { kind: "quiet", size: "s", icon: "copy", aria: `Copy summary for ${b.id || r.key}`, attrs: `data-fb="copy-req" data-req="${esc(r.id)}"` })}` +
      (!SG.canWrite() ? "</p></article>" : `${r.closed ? "" : ui.button("Log an answer from someone else", { kind: "quiet", size: "s", icon: "plus", attrs: `data-fb="log" data-req="${esc(r.id)}" aria-haspopup="dialog"` })}` +
      `${ui.button(r.closed ? "Reopen" : "Close request", { kind: "quiet", size: "s", attrs: `data-fb="close" data-req="${esc(r.id)}"` })}</p></article>`);
  };

  /* one request as plain text to paste into an email or a message: the bill, the position, the tally, each answer */
  const summaryText = (r) => {
    const f = F(), c = f.counts(r), b = r.bill || {}, syn = f.synthesis(r.key), amd = f.amendedSince(r);
    const out = [[b.id || r.key, b.title].filter(Boolean).join(": ")];
    const ver = [b.version, b.stage].filter(Boolean);
    if (ver.length) out.push([...new Set(ver)].join(", "));
    if (amd) out.push(`Amended since review: ${amd.label}`);
    out.push(`Asked ${day(r.at)}. ${r.closed ? "Closed." : `Due ${f.dueText(r.due)}.`}`);
    if (r.focus) out.push(`Look at ${f.focusShort(r.focus)}`);
    out.push("");
    if (syn && syn.position) { out.push(`Team position: ${syn.position}`); if (syn.note) out.push(`Note: ${syn.note}`); }
    else out.push("Team position: not written yet");
    out.push("");
    const st = f.STANCES.filter((x) => c.stances[x.value]).map((x) => `${x.label} ${c.stances[x.value]}`);
    out.push(`${c.answered} of ${c.asked} answered${st.length ? `: ${st.join(", ")}` : ""}`);
    if (c.late || c.waiting) out.push([c.waiting ? `Waiting ${c.waiting}` : "", c.late ? `Overdue ${c.late}` : ""].filter(Boolean).join(", "));
    out.push("");
    r.people.forEach((p) => {
      const s = f.state(r, p), name = `${who(p)}${p.role ? ` (${p.role})` : ""}`;
      if (s.answered) {
        const how = s.a.logged ? ` Logged by you${s.a.how ? `, ${f.howSaid(s.a.how)}` : ""}.` : "";
        out.push(`${name}: ${s.a.stance ? f.stanceLabel(s.a.stance) : "Answered"}.${how}${s.a.comment ? ` "${String(s.a.comment).trim()}"` : ""}`, ...f.notesText(s));
      } else out.push(`${name}: ${s.closed ? "Link revoked" : s.late ? "Overdue" : "Waiting"}`);
    });
    /* pasted text keeps plain punctuation: no long dashes */
    return out.join("\n").replace(/[\u2013\u2014]/g, ", ").replace(/\n{3,}/g, "\n\n").trim();
  };
  const copyText = (text) => {
    const fallback = () => {
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; ta.style.top = "0"; ta.style.left = "0";
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove(); return ok;
    };
    try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => fallback()); } catch (e) { /* none */ }
    return Promise.resolve(fallback());
  };

  /* a Needs you line's lead: who and what, then the bill's number and its title, so the bill is never a bare number */
  const billHead = (r, lead) => {
    const b = r.bill || {}, no = esc(b.id || r.key), ref = billRef(r), title = titleOf(r);
    return `<p class="fb-pt-h">${lead} ${allow(route(r)) ? `<a class="fb-pt-no" href="${esc(route(r))}"${tag(ref)}>${no}</a>` : `<b class="fb-pt-no"${tag(ref)}>${no}</b>`}` +
      (title ? `<span class="fb-pt-t"${tag(ref)}>${esc(title)}</span>` : "") + `</p>`;
  };
  /* what needs you: answers waiting on a position, people overdue, people who have not opened their link */
  const RANK = ["opposes", "concerns", "amended", "supports", "none"];
  /* a comment with no stance ranks after every stance */
  const rankOf = (v) => (RANK.indexOf(v) < 0 ? RANK.length : RANK.indexOf(v));
  const needs = (st) => {
    const f = F(), out = [];
    st.filter((x) => !x.r.closed).forEach(({ r, c }) => {
      const syn = f.synthesis(r.key);
      if (c.answered && !(syn && syn.position)) {
        const ans = r.people.map((p) => ({ p, s: f.state(r, p) })).filter((x) => x.s.answered)
          .sort((x, y) => rankOf(x.s.a.stance) - rankOf(y.s.a.stance));
        /* the lead answer is the strongest stance; among equals, the one that points at the bill's own words */
        const hit = ans.find((x) => x.s.a.stance === ans[0].s.a.stance && x.s.notes.length) || ans[0];
        const verb = { opposes: "opposes", concerns: "has concerns on", amended: "wants amendments to", supports: "supports", none: "sees no impact on" }[hit.s.a.stance] || "answered on";
        const aSrc = hit.s.a.src || f.src(r), note = hit.s.notes[0];
        /* the other answers and comments count apart from the lead, and trace to their own sources */
        const others = c.answered - 1, notesLeft = hit.s.notes.length - 1;
        const more = others > 0 || notesLeft > 0 ? `<p class="fb-pt-more"><span${tag([f.src(r), ...ans.filter((x) => x !== hit).map((x) => x.s.a.src || f.src(r))])}>` +
          [notesLeft > 0 ? `${n(notesLeft, "more comment")} on the text` : "", others > 0 ? n(others, "more answer", "more answers") : ""].filter(Boolean).join(", ") +
          `</span> <a class="fb-link fb-xc-l" href="#${reqId(r)}" data-fb-jump="1" data-ui>See all</a></p>` : "";
        out.push({ k: hit.s.a.stance === "opposes" || hit.s.a.stance === "concerns" ? "warn" : "", rank: 0,
          html: billHead(r, `<b${tag(f.src(r))}>${esc(who(hit.p))}</b> <span data-ui>${verb}</span>`) +
            (hit.s.a.comment ? `<p class="fb-pt-c">${hit.s.a.logged ? "" : `<span class="fb-on-bill"${tag(aSrc)}>On the whole bill</span>`}<span class="fb-pt-cq"${tag(aSrc)}>${esc(first(hit.s.a.comment))}</span></p>` : "") +
            (note ? ui.feedbackExcerpt(r.key, note, { tag: "div", cls: "fb-pt-x", attrs: " data-fb-excerpt" })
              : f.readHref(r.key) ? `<p class="fb-pt-gen"><a class="fb-link fb-xc-l" href="${esc(f.readHref(r.key))}" data-ui>Read bill text</a></p>` : "") + more,
          act: ui.button("Write the position", { kind: "secondary", size: "s", href: `#${reqId(r)}`, attrs: 'data-fb-jump="1"' }) });
      }
      r.people.forEach((p) => {
        const s = f.state(r, p);
        if (s.answered || s.closed || p.added) return;
        if (s.late) out.push({ k: "late", rank: 1, html: billHead(r, `<b${tag(f.src(r))}>${esc(who(p))}</b> <span data-ui>is overdue on</span>`) + `<p class="fb-pt-s"${tag(f.src(r))}>${s.opened ? `Opened ${esc(day(s.opened))}, no answer.` : "Not opened."}</p>`,
          act: ui.button("Nudge", { kind: "secondary", size: "s", icon: "bell", attrs: `data-fb="nudge" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog"` }) });
        else if (!s.opened && !s.pending) out.push({ k: "", rank: 2, html: billHead(r, `<b${tag(f.src(r))}>${esc(who(p))}</b> <span data-ui>has not opened</span>`) + `<p class="fb-pt-s"${tag(f.src(r))}>Due ${esc(f.dueText(r.due))}.</p>`,
          act: ui.button("Remind", { kind: "secondary", size: "s", icon: "bell", attrs: `data-fb="nudge" data-req="${esc(r.id)}" data-p="${esc(p.id)}" aria-haspopup="dialog"` }) });
      });
    });
    return out.sort((a, b) => a.rank - b.rank);
  };

  /* the rail: what is due next, the tally, the stances, positions written, and each expert */
  const rail = (st) => {
    const f = F(), open = st.filter((x) => !x.r.closed);
    const tally = { asked: 0, answered: 0, late: 0, unopened: 0, stances: {} };
    const experts = new Map();
    st.forEach(({ r, c }) => {
      tally.asked += c.asked; tally.answered += c.answered; if (!r.closed) tally.late += c.late;
      Object.entries(c.stances).forEach(([k, v]) => { tally.stances[k] = (tally.stances[k] || 0) + v; });
      r.people.forEach((p) => {
        const s = f.state(r, p), id = (p.email || p.name || p.id).toLowerCase();
        if (!s.answered && !s.opened && !s.closed && !r.closed && !p.added) tally.unopened++;
        const e = experts.get(id) || { p, open: 0, late: 0, answered: 0, src: p.demo ? "demo:college-reviewers" : f.src(r) };
        if (s.answered) e.answered++; else if (!r.closed && !s.closed) { if (s.late) e.late++; else e.open++; }
        experts.set(id, e);
      });
    });
    /* the next due day with answers still out */
    const due = {};
    open.forEach(({ r }) => r.people.forEach((p) => { const s = f.state(r, p); if (!s.answered && !s.closed && !s.late && !p.added) (due[r.due] = due[r.due] || []).push({ r, p }); }));
    const nd = Object.keys(due).sort()[0];
    const next = nd ? `<div class="fb-now"><span class="fb-now-l" data-ui>Next</span><span class="fb-now-t"${tag(due[nd].map((x) => f.src(x.r)))}>${n(due[nd].length, "answer")} due ${esc(f.dueText(nd))}</span>` +
      `<span class="fb-now-s"${tag(due[nd].map((x) => f.src(x.r)))}>${esc(due[nd].slice(0, 4).map((x) => `${String(who(x.p)).split(/\s+/)[0]} on ${x.r.bill.id}`).join(", "))}</span></div>` : "";
    const keys = [...new Set(st.map((x) => x.r.key))];
    const written = keys.filter((k) => { const s = f.synthesis(k); return s && s.position; }).length;
    const src = st.map((x) => f.src(x.r));
    /* flat key and value rows between hairlines (sg-prop-list), as the bill page's side panel reads */
    /* dot: a stance or state row carries its 6px dot beside the key; late: the count reads in the nay ink */
    const prop = (k, v, o = {}) => `<li class="sg-prop-row fb-prop"><span class="sg-prop-k" data-ui>${o.dot ? `<span class="${o.dot}">${esc(k)}</span>` : esc(k)}</span>` +
      `<span class="sg-prop-v fb-prop-v"${tag(src)}>${o.late ? `<span class="fb-late">${v}</span>` : v}</span></li>`;
    const facts = prop("Asked", tally.asked) + prop("Answered", tally.answered) + prop("Late", tally.late, { late: tally.late > 0 }) +
      f.STANCES.filter((s) => tally.stances[s.value]).map((s) => prop(s.label, tally.stances[s.value], { dot: stDot(s.value) })).join("") +
      (tally.unopened ? prop("Not opened", tally.unopened, { dot: "sg-status-dot sg-status-dot--muted" }) : "") +
      prop("Positions written", `${written} of ${keys.length}`);
    const ex = [...experts.values()].map((e) => `<li class="sg-prop-row fb-exp-i">${av(e.p)}<span class="fb-exp-n"><b${tag(e.src)}>${esc(who(e.p))}</b>${e.p.role ? `<span${tag(e.src)}>${esc(e.p.role)}</span>` : ""}</span>` +
      `<span class="sg-status-dot${e.late ? " sg-status-dot--nay" : e.open ? "" : " sg-status-dot--yea"} fb-exp-c"${tag(e.src)}>${e.late ? `${e.late} late` : e.open ? `${e.open} open` : "All answered"}</span></li>`).join("");
    const exDemo = [...experts.values()].some((e) => e.p.demo);
    return `<aside class="fb-rail" id="fb-stands" aria-label="Where it stands">` +
      `<section class="fb-card" aria-labelledby="fb-stands-h"><h2 class="fb-card-h" id="fb-stands-h" data-ui>Where it stands</h2>${next}` +
      `<ul class="sg-prop-list fb-props">${facts}</ul></section>` +
      (ex ? `<section class="fb-card"${exDemo ? " data-mark-scope" : ""} aria-labelledby="fb-exp-h"><div class="fb-card-hd"><h2 class="fb-card-h" id="fb-exp-h" data-ui>Your experts</h2>${exDemo ? ui.flag("demo") : ""}</div><ul class="sg-prop-list fb-exp">${ex}</ul></section>` : "") + `</aside>`;
  };

  const draftReleases = () => {
    return "";
    const rows = rel.map((x) => `<li class="dr-fbrel-i" data-mark-scope><p class="dr-fbrel-t">` +
      `<b${tag(x.src)}>${esc(x.billId || x.title)}</b>${x.demo ? ui.flag("demo") : ""}${dot}` +
      `<span${tag(x.releaseSrc)}>${esc(x.name)}, Rev ${esc(x.rev)}</span>${dot}` +
      `<span${tag(x.recipientSrc)}>${esc(x.recipient)}</span>${x.recipientDemo ? ui.flag("demo") : ""}${dot}` +
      `<span${tag(x.releaseSrc)}>Print lock ${x.lock ? "on" : "off"}</span></p>` +
      (x.billId && x.title ? `<p class="dr-fbrel-s"${tag(x.src)}>${esc(x.title)}</p>` : "") +
      (x.ahead ? `<p class="dr-fbrel-new"${tag(x.releaseSrc)}>Sponsor draft updated (Rev ${esc(x.current)})</p>` : "") +
      (allow(x.route) ? ui.button("Open draft", { kind: "quiet", size: "s", icon: "doc", href: x.route, aria: `Open draft ${x.billId || x.title}` }) : "") + `</li>`).join("");
    return `<section class="fb-sec dr-fbrel" id="fb-drafts" aria-labelledby="fb-drafts-h"><h2 class="fb-sec-h" id="fb-drafts-h" data-ui>Draft room releases</h2>` +
      `<ul class="dr-fbrel-l">${rows}</ul></section>`;
  };

  /* the Review desk's strip: four counts that are also the filters. Waiting, Answered and Overdue count people; Needs
     position counts bills with answers in and no team position yet. A second press shows everything again */
  const FILTERS = {
    waiting: (x) => !x.r.closed && x.c.waiting > 0,
    answered: (x) => x.c.answered > 0,
    overdue: (x) => !x.r.closed && x.c.late > 0,
    position: (x) => !x.r.closed && x.c.answered > 0 && !((F().synthesis(x.r.key) || {}).position),
  };
  const strip = (st, src) => {
    const open = st.filter((x) => !x.r.closed);
    const count = {
      waiting: open.reduce((a, x) => a + x.c.waiting, 0),
      answered: st.reduce((a, x) => a + x.c.answered, 0),
      overdue: open.reduce((a, x) => a + x.c.late, 0),
      position: new Set(st.filter(FILTERS.position).map((x) => x.r.key)).size,
    };
    const items = [["waiting", "Waiting", ""], ["answered", "Answered", "yea"], ["overdue", "Overdue", "nay"], ["position", "Needs position", "warn"]];
    return `<div class="fb-sum" role="group" aria-label="Filter requests">${items.map(([k, label, tone]) =>
      `<button type="button" class="fb-sum-i${tone ? ` fb-sum-i--${tone}` : ""}" data-fb-f="1" data-val="${k}" aria-pressed="${filter === k}">` +
      `<span class="fb-sum-n"${tag(src)}>${count[k]}</span><span class="fb-sum-l" data-ui>${esc(label)}</span></button>`).join("")}</div>`;
  };

  const billsInner = (st) => {
    const list = filter === "all" ? st : st.filter(FILTERS[filter]);
    const sync = SG.feedbackStore.status();
    const foot = !SG.account ? "" : sync.state === "offline" ? "No connection." : sync.state === "error" || sync.state === "full" ? "Your requests did not save to your account." : "";
    const showAll = filter !== "all" ? ui.button("Show all", { kind: "quiet", size: "s", attrs: 'data-fb-f="1" data-val="all"' }) : "";
    return `<div class="fb-sec-hd"><h2 class="fb-sec-h" id="fb-bills-h" data-ui>By bill</h2>${showAll}</div>` +
      (list.length ? list.map((x) => request(x.r)).join("") : `<p class="fb-none" data-ui>None here.</p>`) +
      (foot ? `<p class="cd-foot" data-ui>${esc(foot)}</p>` : "");
  };

  const page = () => {
    const f = F(), all = f.requests();
    const st = all.map((r) => ({ r, c: f.counts(r) }));
    if (filter !== "all" && !FILTERS[filter]) filter = "all";
    const src = all.map(f.src);
    const bills = new Set(all.map((r) => r.key)).size;
    const kicker = all.length ? `<span class="pg-kick-n"${tag(src)}>${n(bills, "bill")} out for review</span>` : "";
    const w = SG.canWrite();
    const send = !SG.sectionDelivery?.() && can("feedback") && w ? ui.button("Send bill for review", { kind: "fill", icon: "plus", attrs: 'data-fb="pick-open" aria-haspopup="dialog"' }) : "";
    const actions = send + (can("watch_lists") ? ui.button("Watch lists", { kind: "secondary", icon: "list", href: "#/lists" }) : "");
    /* W106K-A (ASU #17): the page carries the nav's own name, Reviews */
    const frame = (body) => ui.page({ title: "Reviews", titleAttrs: "data-nav-title", kicker, actions, cls: "bl fb-page", attrs: "data-mark-scope", body });
    if (!all.length) {
      return frame(ui.empty({ icon: "person", title: "No bills out for review", body: SG.sectionDelivery?.() ? "" : "Send a bill to your reviewers and their answers gather here.", action: send ? { label: "Send bill for review", icon: "plus", attrs: 'data-fb="pick-open" aria-haspopup="dialog"' } : null }) + draftReleases());
    }
    const pts = needs(st);
    const rel = draftReleases();
    const jump = `<nav class="fb-jump" aria-label="On this page" data-fb-jumpbar><a href="#fb-needs" data-fb-jump="1" aria-current="true">Needs you</a><a href="#fb-stands" data-fb-jump="1">Where it stands</a><a href="#fb-bills" data-fb-jump="1">By bill</a>` +
      (rel ? `<a href="#fb-drafts" data-fb-jump="1">Draft releases</a>` : "") + `</nav>`;
    const needsSec = `<section class="fb-sec fb-needs" id="fb-needs" aria-labelledby="fb-needs-h"><h2 class="fb-sec-h" id="fb-needs-h" data-ui>Needs you</h2>` +
      (pts.length ? `<ul class="fb-points">${pts.slice(0, 6).map((x) => `<li><span class="fb-pt-k${x.k ? ` fb-pt-k--${x.k}` : ""}" aria-hidden="true"></span><div class="fb-pt-b">${x.html}</div>${w ? x.act : ""}</li>`).join("")}</ul>`
        : `<p class="fb-none" data-ui>Nothing needs you.</p>`) + `</section>`;
    const billsSec = `<section class="fb-sec fb-bills" id="fb-bills" aria-labelledby="fb-bills-h">${billsInner(st)}</section>`;
    return frame(strip(st, src) + jump + `<div class="fb-grid">${needsSec}${rail(st)}${billsSec}${rel}</div>`);
  };
  SG.surface("feedback", {
    routes: ["/feedback"],
    render(route, root) {
      if (!F() || !SG.feedbackStore) { root.innerHTML = `<div class="bl">${ui.empty({ icon: "person", title: "Reviews", body: "This page did not load." })}</div>`; return { title: "Reviews", tab: "feedback" }; }
      if (SG.shell && SG.shell.back) SG.shell.back("#/bills");
      if (F().live()) C().loadReviews(true);
      const paint = () => keepFocus(root, () => { root.innerHTML = page(); ui.wire && ui.wire(root); });
      const paintFilter = () => {
        const sec = root.querySelector("#fb-bills");
        if (!sec) { paint(); return; }
        const f = F(), st = f.requests().map((r) => ({ r, c: f.counts(r) }));
        root.querySelectorAll(".fb-sum [data-fb-f]").forEach((b) => {
          const on = String(b.getAttribute("data-val") === filter);
          if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
        });
        sec.innerHTML = billsInner(st);
        ui.wire && ui.wire(sec);
      };
      paint();
      const onClick = (e) => {
        const j = e.target && e.target.closest ? e.target.closest("[data-fb-jump]") : null;
        if (j && root.contains(j)) {
          /* in-page links: scroll, never a route change */
          e.preventDefault();
          let to = root.querySelector(j.getAttribute("href"));
          /* a request the By bill filter hides comes back under All first */
          if (!to && filter !== "all") { filter = "all"; paintFilter(); to = root.querySelector(j.getAttribute("href")); }
          if (to) {
            const heading = to.querySelector("h2,h3") || to;
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            to.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
          }
          const bar = root.querySelector("[data-fb-jumpbar]");
          if (bar && bar.contains(j)) bar.querySelectorAll("a").forEach((a) => {
            if (a === j) { if (a.getAttribute("aria-current") !== "true") a.setAttribute("aria-current", "true"); }
            else if (a.hasAttribute("aria-current")) a.removeAttribute("aria-current");
          });
          return;
        }
        const cp = e.target && e.target.closest ? e.target.closest('[data-fb="copy-req"]') : null;
        if (cp && root.contains(cp)) {
          const r = F().request(cp.getAttribute("data-req"));
          if (!r) return;
          copyText(summaryText(r)).then((ok) => { if (cp.isConnected && ui.toast) ui.toast(ok ? "Feedback summary copied" : "Copy is blocked here", { from: cp, icon: ok ? "check" : undefined }); });
          return;
        }
        const t = e.target && e.target.closest ? e.target.closest("[data-fb-f]") : null;
        if (!t || !root.contains(t)) return;
        const v = t.getAttribute("data-val");
        filter = v === filter ? "all" : v;
        paintFilter();
        /* a filter from the strip brings the list it filters into view */
        if (t.closest(".fb-sum")) { const b = root.querySelector("#fb-bills"); if (b && b.getBoundingClientRect().top > innerHeight) b.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" }); }
      };
      root.addEventListener("click", onClick);
      const offs = [SG.on("feedback", paint), SG.on("college", (p) => { if (p && p.what === "reviews") paint(); })];
      return { title: "Reviews", tab: "feedback", cleanup() { root.removeEventListener("click", onClick); offs.forEach((o) => o()); } };
    },
  });

  /* ================= #/feedback/answer/<request>/<person>: what one expert sees ================= */
  const expertPage = (r, p) => {
    const f = F(), b = r.bill || {}, src = f.src(r), a = SG.feedbackStore.answer(p.id) || {};
    const from = SG.account ? SG.account.name : ((SG.db.team && SG.db.team.me) || {}).name || "Your government relations office";
    const org = ((window.__COLLEGE__ || {}).org || {});
    const pSrc = p.demo ? "demo:college-reviewers" : src;
    const first = String(from).split(/\s+/)[0];
    const sent = !!(a.stance || (a.comment && a.at));
    const stances = f.stanceButtons(a.stance, 'data-fbx="stance"');
    const bill = C() ? C().ref(r.key) : src;
    return `<div class="fb-x">` +
      `<div class="cd-gs-demo" data-mark-scope>${ui.flag("demo")}<p class="cd-gs-demo-t" data-ui>Expert view</p>` +
      ui.button("Back", { kind: "quiet", size: "s", icon: "back", href: "#/feedback" }) + `</div>` +
      `<article class="fb-x-card" data-mark-scope>` +
      `<header class="fb-x-h"><p class="fb-x-org">${org.name && !SG.account ? `<span${tag(org.src)}>${esc(org.name)}</span>${ui.flag("demo")}` : `<span${tag(src)}>${esc(from)}</span>`}</p>` +
      `<p class="fb-x-ask"><b${tag(src)}>${esc(from)}</b> <span data-ui>asks:</span></p>` +
      /* the sender's own note is the headline; the stock question only when they wrote nothing */
      (r.note ? `<h1 class="fb-x-q fb-x-q--note"${tag(src)}>${esc(r.note)}</h1>` : `<h1 class="fb-x-q" data-ui>${esc(f.QUESTION)}</h1>`) +
      `<p class="fb-x-due"><span data-ui>Please answer by</span> <b${tag(src)}>${esc(f.dueText(r.due))}</b></p>` +
      (r.focus ? `<p class="fb-x-due fb-x-focus"><span data-ui>Look at</span> <b${tag(src)}>${esc(f.focusShort(r.focus))}</b></p>` : "") + `</header>` +
      `<section class="fb-x-bill" aria-labelledby="fb-x-no"><p class="fb-x-no" id="fb-x-no"${tag(bill)}>${esc(b.id)}${b.session ? `${dot}<span class="fb-x-sess">${esc(b.session)}</span>` : ""}</p>` +
      (b.title ? `<p class="fb-x-t"${tag(bill)}>${esc(b.title)}</p>` : "") +
      (b.version || b.stage ? `<p class="fb-x-m"${tag(bill)}>${esc([...new Set([b.version, b.stage].filter(Boolean))].join(" · "))}</p>` : "") +
      (b.summary ? `<p class="fb-x-sum"><span class="fb-k" data-ui>What it does</span> <span data-mark="generated"${tag(bill)}>${esc(b.summary)}</span> ${ui.genMark()}</p>` : `<p class="fb-x-sum fb-x-sum--none" data-ui>No summary of this bill yet.</p>`) +
      (b.pdf ? `<p class="fb-x-pdf"><a class="fb-link" href="${esc(b.pdf)}" target="_blank" rel="noopener noreferrer"${tag(bill)}>Read the official text (PDF)</a></p>` : "") + `</section>` +
      `<form class="fb-x-f" data-fbx-form novalidate><fieldset class="fb-x-fs"><legend class="fb-x-l" data-ui>How does it affect your area? <span class="fb-x-opt">(optional)</span></legend>` +
      `<div class="fb-x-ss" role="radiogroup" aria-label="How it affects your area">${stances}</div></fieldset>` +
      `<label class="fb-x-l" for="fb-x-c" data-ui>Comment</label><textarea class="sg-textarea fb-x-c" id="fb-x-c" rows="4" maxlength="4000" data-fbx-c placeholder="What it would change for you, and what you would ask for">${esc(a.comment || "")}</textarea>` +
      `<p class="fb-x-err" role="alert" data-fbx-err hidden></p>` +
      `<div class="fb-x-acts">${ui.button(sent ? "Update my answer" : "Send my answer", { kind: "fill", type: "submit", icon: "check" })}</div></form>` +
      (sent ? `<p class="fb-x-ok" role="status"${tag(pSrc)}>${ui.icon("check")}<span>Sent to ${esc(first)}, ${esc(SG.time.date(a.at))}, ${esc(SG.time.clock(a.at))}</span></p>` : `<p class="fb-x-ok" role="status" hidden></p>`) +
      `</article></div>`;
  };
  SG.surface("feedback-answer", {
    routes: ["/feedback/answer/:req/:pid"],
    render(route, root) {
      const f = F(), r = f && f.request(route.params.req), p = r && r.people.find((x) => x.id === route.params.pid);
      if (!r || !p || r.review_id || p.revoked) {
        root.innerHTML = `<div class="cd-gs">${ui.empty({ icon: "link", title: "This feedback link is not open", body: "It may have been removed. Check Reviews.", action: { label: "Reviews", href: "#/feedback", icon: "person" } })}</div>`;
        return { title: "Expert view", tab: "feedback", chrome: "none" };
      }
      const a0 = SG.feedbackStore.answer(p.id);
      if (!a0 || !a0.opened) SG.feedbackStore.saveAnswer(p.id, { opened: f.now() });
      let pick = (a0 && a0.stance) || null;
      const paint = () => { root.innerHTML = expertPage(r, p); ui.wire && ui.wire(root); };
      paint();
      const onClick = (e) => {
        const t = e.target && e.target.closest ? e.target.closest('[data-fbx="stance"]') : null;
        if (!t || !root.contains(t)) return;
        pick = f.toggleStance(t);
      };
      const onSubmit = (e) => {
        const form = e.target && e.target.closest ? e.target.closest("[data-fbx-form]") : null;
        if (!form) return;
        e.preventDefault();
        const err = form.querySelector("[data-fbx-err]");
        const now = f.request(r.id), pn = now && now.people.find((x) => x.id === p.id);
        if (!pn || pn.revoked) { err.textContent = "This feedback link was revoked."; err.hidden = false; return; }
        /* a stance is optional; a comment alone is a whole-bill answer */
        const comment = form.querySelector("[data-fbx-c]").value.trim();
        if (!pick && !comment) { err.textContent = "Pick how it affects your area or write a comment."; err.hidden = false; const c = form.querySelector("[data-fbx-c]"); if (c) c.focus(); return; }
        const was = SG.feedbackStore.answer(p.id) || {};
        SG.feedbackStore.saveAnswer(p.id, { stance: pick || null, comment, at: f.now(), changed: !!was.stance && (was.stance !== pick) });
        paint();
        const ok = root.querySelector(".fb-x-ok");
        if (ok) { try { ok.scrollIntoView({ block: "nearest" }); } catch (x) { /* gone */ } }
      };
      root.addEventListener("click", onClick);
      root.addEventListener("submit", onSubmit);
      return { title: "Expert view", tab: "feedback", chrome: "none", cleanup() { root.removeEventListener("click", onClick); root.removeEventListener("submit", onSubmit); } };
    },
  });
})();
