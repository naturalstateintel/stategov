/* Local: local government inside StateGov (once a separate app), as one level of the app.
     #/local                the place, this week, decided first, then upcoming, then the archive
     #/local?body=<slug>    the same page narrowed to one board (the chips)
     #/local/item/:id       one item: plain words, outcome, roll call, amounts, history, source
     #/local/meeting/:id    one meeting: when, where, every item, how to take part, source
     #/local/member/:id     one local member and every vote the record names
     #/local/:id            one board: schedule, what it publishes, members, archive, follow
   Data shaping and blocks live in components/local.js (SG.lane.local, SG.ui.local*). This file
   lays them out, wires the controls and repaints on the clock without losing the place. */
(function () {
  "use strict";
  const upper = (t) => (t ? String(t).charAt(0).toUpperCase() + String(t).slice(1) : t);
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const L = () => SG.lane.local;
  const O = () => (SG.lane && SG.lane.onboarding) || null;
  const ids = (...xs) => ui.ids(...xs);
  const at = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const noon = (d) => `${d}T12:00:00-05:00`;
  const CLOCK = "derived:clock-calibration";
  const P = () => window.__PROV__ || {};
  const isGen = (...xs) => ids(...xs).some((i) => (P()[i] || {}).kind === "generated");
  const rec = (...xs) => ids(...xs).filter((i) => (P()[i] || {}).kind !== "generated");
  const fl = (it, k) => !!(it && it.flags && it.flags[k]);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
  const haptic = (k) => { try { if (SG.native && SG.native.available) SG.native.haptic(k); } catch (e) { /* web: no haptics */ } };
  const place = () => { const o = O(); try { return o ? o.current().place : SG.db.local.place; } catch (e) { return SG.db.local.place || null; } };
  const yr = (d) => String(d || "").slice(0, 4);
  const dayLong = (d) => SG.time.long(noon(d));
  const shortDate = (d) => SG.time.date(noon(d));

  /* per-session view state: which long lists are open */
  const open = { decided: false, archive: false, routine: false };

  /* ---------- small blocks ---------- */
  const sec = (id, title, body, o = {}) => body ? `<section class="local-sec${o.cls ? " " + o.cls : ""}" aria-labelledby="${id}"><header class="local-sec-h"><h2 class="sg-sec local-h2" id="${id}"${o.src ? at(o.src) : " data-ui"}>${esc(title)}</h2>${o.aside || ""}</header>${body}</section>` : "";
  const moreBtn = (key, label, src) => ui.button(label, { kind: "quiet", size: "s", icon: open[key] ? "arrow-up" : "chev", act: "local-more", attrs: `data-val="${key}" aria-expanded="${open[key]}"`, src: open[key] ? null : src });
  const feed = (rows) => `<div class="sg-feed local-feed" data-mark-scope>${rows}</div>`;

  /* "Ties to the state": local items that name state money or the Legislature, from the bridge */
  /* narrowed to one board (bid), only that board's ties */
  const bridge = (bid) => {
    let br = null;
    try { br = SG.db.local.bridge(); } catch (e) { br = null; }
    /* a tie names its board as written; its item or meeting carries the board's id */
    const boardOf = (x) => {
      const it = L().item(x.item), m = (it && it._m) || (x.meeting ? L().meeting(x.meeting) : null);
      return L().body((m && m.body_id) || x.body) || (L().index().bodies || []).find((y) => y.name === x.body) || null;
    };
    /* newest first, the same order as Decided */
    const items = ((br && br.items) || []).filter((x) => { if (!bid) return true; const xb = boardOf(x); return !!xb && xb.id === bid; })
      .slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const rows = items.map((x) => {
      const it = L().item(x.item);
      const href = it ? `#/local/item/${x.item}` : (x.meeting ? `#/local/meeting/${x.meeting}` : null);
      const b = boardOf(x);
      return `<li class="local-br"><a class="local-br-a" href="${esc(href || "#/local")}"${at(x.src)}>${ui.localGlyph(b ? b.kind : "city")}` +
        `<span class="local-br-t"><span class="local-br-n"${x.title_src ? at(x.title_src) : ""}>${esc(L().keepLast(L().said(x.title)))}${x.title_ai ? ui.genMark() : ""}</span><span class="local-br-s">${esc(`${L().short(b || { name: x.body })}, ${L().md(noon(x.date))}`)}${x.future ? " · Upcoming" : L().said(x.outcome || "") ? ` · ${esc(L().said(x.outcome))}` : ""}</span>` +
        `<span class="local-br-k">${esc(x.names_as_written || x.link || "")}</span></span></a></li>`;
    }).join("");
    if (!rows) return "";
    return `<div class="local-bridge"${at(br && br.src)}><ul class="local-brs">${rows}</ul></div>`;
  };

  /* ---------- the place switcher (S1, S2) ---------- */
  function openPlace(from) {
    /* kit-ui request (r4): on desktop the list drops from its chip as a popover anchored to the trigger, the way Bill's
       Follow menu does; the phone keeps the sheet. local--pop carries the popover's own 20 px inset (OWN-O48) */
    const desk = SG.shell && SG.shell.isDesk ? SG.shell.isDesk(from) : false;
    if (desk && ui.popover) ui.popover(from, `<div class="local local--layer local--pop">${ui.localPlace()}</div>`, { label: "Your place", align: "start" });
    else ui.sheet(`<div class="local local--layer">${ui.localPlace()}</div>`, { title: "Your place", from, label: "Your place" });
  }
  function setPlace(on) {
    const o = O();
    if (!o) return;
    const town = o.town();
    o.apply({ place: on ? town : null });
    ui.closeLayers();
    haptic(on ? "success" : "light");
    /* rule 50: the toast confirms the place pill, so it keeps clear of it (the kit finds the repainted pill by its class) */
    const pill = document.querySelector("#view [data-act=\"local-place\"]");
    ui.toast(on ? `${town ? town.name : "Place"} added` : `${town ? town.name : "Place"} removed`, { icon: on ? "check" : "x", near: pill || undefined });
  }

  /* ---------- #/local ---------- */
  function homeHTML(route) {
    const slug = route.query && route.query.body;
    const b = slug ? L().body(slug) : null;
    const pl = place();
    if (!pl) {
      const town = O() ? O().town() : null;
      return {
        title: "Local",
        html: `<div class="local local--home local--empty">` + ui.empty({ icon: "rooms", title: "No place yet", body: town ? "" : "Add a town to see its meetings." }) +
          (town ? `<div class="local-empty-act">${ui.button(`Add ${town.name}`, { kind: "primary", icon: "plus", act: "local-place-on", src: town.src })}</div>` : "") + `</div>`,
        rail: null,
      };
    }
    const bid = b && b.id;
    const v = L().lead({ body: bid });
    const since = L().since();
    /* each board's own All/Major/Off setting filters the page; narrowed to one board, it shows that board */
    const offIds = new Set(b ? [] : (L().index().bodies || []).filter((x) => safe(() => SG.db.followLevel(L().bodyRef(L().body(x.id) || x)), null) === "Off").map((x) => x.id));
    const keep = (mid) => !offIds.has(mid);
    const dec = L().decided({ body: bid }).filter((it) => keep(it._m && it._m.body_id));
    const pend = L().pending({ body: bid }).filter((x) => keep(x.m.body_id));
    const up = L().upcoming({ body: bid }).filter((m) => keep(m.body_id));
    const shown = new Set(v.rows.map((m) => m.id));
    const later = up.filter((m) => !shown.has(m.id));
    const past = L().past({ body: bid }).filter((m) => keep(m.body_id));

    /* narrowed to one board, the head names it ("Decided by the school board"), so a row carries no kicker: never the
       board again, nor an agenda section that repeats it ("School Board Organization") */
    const decRows = (open.decided ? dec : dec.slice(0, 6)).map((it) => ui.localItemRow(it, { isNew: since.refs.has(it.ref || `sq-item:${it.id}`), kick: b ? false : undefined })).join("");
    const decided = dec.length ? feed(decRows) + (dec.length > 6 ? `<div class="local-more">${moreBtn("decided", open.decided ? "Show fewer" : `Show all ${dec.length}`, rec(dec.map((it) => it.src)))}</div>` : "") : `<p class="local-quiet" data-ui>${b ? `No decided ${esc(L().short(b, true))} item in the record yet.` : "No decided item in the record yet."}</p>`;

    const pending = pend.length ? `<ul class="local-pend">${pend.map((x) => `<li><a class="local-pend-a" href="#/local/meeting/${esc(x.m.id)}"${at(x.m.src)}>${ui.localGlyph(L().kindOf(x.m))}<span class="local-pend-t">${esc(L().short(x.m))}<span>${esc(shortDate(x.m.date))}</span></span><span class="local-pend-n">${esc(plural(x.items.length, "item"))}</span>${ui.icon("chev-r")}</a></li>`).join("")}</ul>` : "";

    /* upcoming: the next agendas' lead items, then every later meeting */
    const nextM = up.filter((m) => m.items && m.items.length && m.items_from !== "journal" && m.detail !== false).slice(0, 2);
    const agenda = nextM.flatMap((m) => L().top(m, 2)).map((it) => ui.localItemRow(it)).join("");
    const laterRows = later.map((m) => ui.localMeetRow(m, { name: true, directions: false })).join("");

    const archList = open.archive ? past : past.slice(0, 6);
    let month = "";
    const arch = archList.map((m) => {
      const mo = L().monthOf(noon(m.date));
      const head = mo !== month ? `<p class="local-month"${at(m.src)}>${esc(mo)}</p>` : "";
      month = mo;
      return head + ui.localMeetRow(m, { name: true, directions: false });
    }).join("");

    const html = `<div class="local local--home" data-view="home">` +
      ui.localLead(v) +
            `<div class="local-bar">${ui.localSince(since)}${b ? ui.button("All boards", { kind: "quiet", size: "s", icon: "back", href: "#/local", cls: "local-allb" }) : ""}</div>` +
      sec("local-dec-h", b ? `Decided by the ${L().short(b, true)}` : "Decided", decided, { aside: dec.length ? `<span class="local-sec-n"${at(rec(dec.map((it) => it.src)))}>${esc(plural(dec.length, "item"))}</span>` : "" }) +
      sec("local-pend-h", "Outcome not posted\u00a0yet", pending) +
      sec("local-agenda-h", "On the next agendas", agenda ? feed(agenda) : "") +
      sec("local-later-h", "Later", laterRows ? `<div class="local-mrows">${laterRows}</div>` : "") +
      sec("local-arch-h", "Archive", arch ? `<div class="local-mrows">${arch}</div>` + (past.length > 6 ? `<div class="local-more">${moreBtn("archive", open.archive ? "Show fewer" : `All ${past.length} meetings`, rec(past.map((m) => m.src)))}</div>` : "") : "") +
      `<div class="local-phone">` + sec("local-reps-h", "Ties to the state", bridge(bid)) + `</div>` +
      sec("local-boards-h", "Boards", ui.localBoards()) +
      `</div>`;
    const ties = bridge(bid);
    const rail = ties ? ui.panel({ title: "Ties to the state", body: ties, cls: "local-panel" }) : null;
    return { title: b ? L().short(b) : "Local", html, rail, src: b && b.src };
  }

  /* ---------- #/local/item/:id ---------- */
  function itemHTML(route) {
    const id = route.params.id;
    const it = L().item(id);
    if (!it) return missing("This item is not in the record.");
    const m = it._m || {}, b = L().body(m.body_id), st = L().state(it);
    /* the headline is the agenda's own title when it is short enough to read, else the plain rewrite;
       never the past-tense "Voted to..." (the verdict below states the result once) */
    const asPosted = String(it.title_as_posted || "").trim().replace(/\.$/, "");
    const postedHead = !!asPosted && asPosted.split(/\s+/).length <= 12;
    /* rule 33: a decision the minutes word (London Walkway: "Voted to approve Baldwin Shell as construction manager
       for the London Walkway Project", sq-item) is the headline; the agenda wording as posted sits under it */
    const recDecided = ({ passed: 1, failed: 1, tabled: 1 })[st] && it.decided_title && !isGen(it.decided_title_src);
    const t = recDecided ? { text: L().said(String(it.decided_title).replace(/\s*\?+\s*$/, "")), src: ids(rec(it.src), it.decided_title_src) }
      : postedHead ? { text: L().said(asPosted), src: rec(it.src) }
      : it.title ? { text: L().said(String(it.title).replace(/\s*\?+\s*$/, "")), src: ids(it.src, it.title_src) } : L().title(it);
    const on = L().itemFollowed(id);
    const gen = !postedHead && isGen(t.src);
    const head = `<header class="local-ihead"${gen ? " data-mark-scope" : ""}>` +
      `<p class="local-ikick"${at(rec(it.src))}>${esc([it.section, it.number ? `Item ${it.number}` : null].filter(Boolean).join(" · ") || "Agenda item")}</p>` +
      /* OWN-O45: the Generated mark sits by the generated title it marks, not on the meeting line */
      `<h1 class="local-ih1" data-nav-title${at(t.src)}>${esc(L().keep(t.text))}${gen ? `<span class="local-ih1-g">${ui.genMark()}</span>` : ""}</h1>` +
      /* rule 57: the item's one date. The head names the meeting and its day (an upcoming one with its time); the
         verdict and the This meeting panel do not say it again */
      `<p class="local-imeta"><a href="#/local/meeting/${esc(m.id)}"${at(m.src, m.time_src)}>${ui.localGlyph(L().kindOf(m))}<span>${esc(`${L().meetingName(m)}, ${(st === "upcoming" && m.starts_at ? SG.time.dateTime(m.starts_at) : shortDate(m.date)).replace(/ /g, "\u00a0")}`)}</span></a></p>` +
      /* rule 49: the decision is said once, in the h1; the agenda's wording waits one tap away (Agenda wording) */
      posted(it, { skipTitle: postedHead }) +
      `<div class="local-acts">` +
      ui.button(on ? "Following" : "Follow", { kind: "secondary", icon: on ? "check" : "plus", act: "local-follow-item", attrs: `data-id="${esc(id)}" aria-pressed="${on}"` }) +
      (st === "upcoming" ? ui.button("Add to calendar", { kind: "secondary", icon: "calendar", act: "local-ics", attrs: `data-id="${esc(m.id)}"` }) : "") +
      /* OWN-O40: beside Follow and Add to calendar, Share is an icon so the row stays one line at 390 */
      ui.button("Share", { kind: "quiet", icon: "share", iconOnly: st === "upcoming", aria: "Share this agenda item", act: "local-share", attrs: `data-kind="item" data-id="${esc(id)}"` }) +
      `</div></header>`;
    const th = (safe(() => SG.db.local.threads(), []) || []).find((x) => (x.steps || []).some((s) => s.item === id));
    const hist = th ? ui.localThread(th, { item: id }) : history(it);
    const html = `<div class="local local--item" data-view="item" data-state="${esc(st)}">` +
      head + ui.localVerdict(it, { motion: !recDecided, date: false }) +
            ui.localRoll(it) + ui.localMoney(it) +
      sec("local-hist-h", "Same matter", hist) +
      ui.localTakePart(it) +
      ui.localSources(it) +
      `<div class="local-phone">${sec("local-mtg-h", "This meeting", meetingPanelBody(m, id))}</div>` +
      `</div>`;
    const rail = ui.panel({ title: "This meeting", body: meetingPanelBody(m, id), cls: "local-panel", link: { label: "Open the meeting", href: `#/local/meeting/${m.id}` } }) +
      (b ? ui.panel({ title: "Board", body: boardPanelBody(b, { follow: false, drop: m.id }), cls: "local-panel" }) : "");
    /* OWN-O66: the kicker already says "Item 9.1", so the nav title names the board ("School board", "City
       Corporation"); with rule 56 it shows only once the headline scrolls under the bar */
    const navT = b ? L().short(b) || b.name : "Agenda item";
    return { title: navT, html, rail, src: b ? b.src : rec(it.src), back: b ? { href: b.route || `#/local/${b.slug}`, label: L().short(b) } : null };
  }

  /* the posted wording, one tap away (S9) */
  function posted(it, o = {}) {
    const r = rec(it.src);
    const t = o.skipTitle ? null : it.title_as_posted, x = it.text_as_posted;
    const facts = [];
    if (it.sponsor_as_written) facts.push(`<div><dt data-ui>Sponsor</dt><dd${at(r)}>${esc(it.sponsor_as_written)}</dd></div>`);
    if (it.case_numbers && it.case_numbers.length) facts.push(`<div><dt data-ui>Case</dt><dd${at(r)}>${esc(it.case_numbers.join(", "))}</dd></div>`);
    if (!t && !x && !facts.length) return "";
    return `<details class="local-posted"><summary data-ui>${ui.icon("doc")}<span>${t ? "Agenda wording" : "As posted on the agenda"}</span>${ui.icon("chev", "local-chev-d")}</summary>` +
      (t ? `<p class="local-posted-t"${at(r)}>${esc(t)}</p>` : "") +
      (x && x !== it.title_as_posted ? `<p class="local-posted-x"${at(r)}>${esc(x)}</p>` : "") +
      (facts.length ? `<dl class="local-posted-f">${facts.join("")}</dl>` : "") +
      (it.withheld && it.withheld.length && it.withheld_note ? `<p class="local-quiet">${ui.unknown(it.withheld_note, { src: r })}</p>` : "") + `</details>`;
  }
  function history(it) {
    const h = Array.isArray(it.history) ? it.history : [];
    if (!h.length) return "";
    return `<ol class="local-steps">` + h.map((x) => {
      const s = ids(x.item_id ? `sq-item:${x.item_id}` : null, it.src);
      const href = x.item_id && L().item(x.item_id) ? `#/local/item/${x.item_id}` : null;
      return `<li class="local-step"${at(s)}><span class="local-step-d">${esc(L().date(x.date))}</span>` +
        (href ? `<a class="local-step-t" href="${esc(href)}">${esc(L().said(x.title))}</a>` : `<span class="local-step-t">${esc(L().said(x.title))}</span>`) +
        (x.outcome ? `<span class="local-step-o">${esc(L().said(x.outcome))}</span>` : "") + `</li>`;
    }).join("") + `</ol>`;
  }
  function meetingPanelBody(m, skip) {
    const others = L().top(m, 5).filter((x) => x.id !== skip && !L().namesPerson(x)).slice(0, 3);
    /* the item's head already names this meeting and its day, so the panel keeps the place and the count;
       when Take part shows (upcoming meeting with a place) it already gives the place and Directions, so the panel keeps the count (rule 56) */
    const took = !!(m.location && m.future !== false && L().upcoming({}).some((x) => x.id === m.id));
    return ui.localMeetRow(m, took ? { facts: true, place: false, directions: false } : { facts: true }) +
      (others.length ? `<ul class="local-also">${others.map((x) => {
        const t = L().title(x), g = SG.kindOf(ids(t.src).join(" ")) === "generated" ? ui.genMark() : "";
        const none = !x.future && !x.outcome && m.minutes_url ? ` <span class="local-also-k"${at(rec(x.src), m.src)}>No vote recorded</span>` : "";
        /* rule 58 (r5w2): the last word keeps the one before it ("Cove Rd", "Main Street"), never alone beside the mark */
        return `<li><a href="#/local/item/${esc(x.id)}"${at(t.src)}>${esc(L().keepLast(t.text))}${g}</a>${none}</li>`;
      }).join("")}</ul>` : "");
  }
  function boardPanelBody(b, o = {}) {
    const on = L().following(b);
    /* rule 57: on a meeting's own page the hero already says its day, so the Board panel's Next row skips it */
    const nx0 = L().upcoming({ body: b.id }).filter((x) => !o.here || x.id !== o.here)[0];
    /* rule 66 (r6, OWN-O9): on an item's page the head already says its meeting's day and time; when that meeting is
       the board's next one, the Board panel drops its Next line rather than say it again */
    const nx = nx0 && o.drop && nx0.id === o.drop ? null : nx0;
    return `<div class="local-bp"><a class="local-bp-a" href="${esc(b.route || `#/local/${b.slug}`)}"${at(b.src)}>${ui.localGlyph(b.kind)}<span>${esc(L().keepLast(b.name))}</span></a>` +
      (nx ? `<p class="local-bp-s">${L().nextHtml(nx)}</p>` : "") +
      (o.follow === false ? "" : `<div data-ref="${esc(L().bodyRef(b))}">${ui.button(on ? "Following" : "Follow", { kind: "secondary", size: "s", icon: on ? "check" : "plus", attrs: `data-act="follow" data-val="${on ? "Off" : "All"}" aria-pressed="${on}"` })}</div>`) + `</div>`;
  }

  /* ---------- #/local/meeting/:id ---------- */
  function meetingHTML(route) {
    const m = L().meeting(route.params.id);
    if (!m) return missing("This meeting is not in the record.");
    const b = L().body(m.body_id);
    const nowMs = SG.clock.now();
    const ahead = m.starts_at ? SG.time.ms(m.starts_at) > nowMs : m.date >= SG.time.ymd(nowMs);
    const noAgenda = ahead && (m.items_from === "journal" || m.detail === false);
    const items = noAgenda ? [] : m.items || [];
    const main = items.filter((x) => !fl(x, "housekeeping"));
    const routine = items.filter((x) => fl(x, "housekeeping"));
    const decidedFirst = ahead ? main.slice().sort((a, c) => (a.agenda_order || 0) - (c.agenda_order || 0)) : L().order(main);
    const when = m.starts_at ? L().clk(m.starts_at) : null;
    const pend = !ahead && items.some((x) => !x.outcome && !x.future) ? L().pendingNote(m) : null;
    /* rule 56: the h1 names the board's meeting once; the board's own link lives in the Board section (phone) and
       the rail's Board panel, so the hero carries no board pill repeating the name */
    const hero = `<section class="local-mhead sg-field sg-field--walnut" aria-label="${esc(L().meetingName(m))}">` +
      `<p class="local-kick"${at(m.src, CLOCK)}>${esc(ahead ? (m.date === SG.time.ymd(nowMs) ? "Tonight" : "Upcoming meeting") : "Past meeting")}</p>` +
      `<h1 class="local-h1" data-nav-title${at(m.src)}>${esc(L().keep(L().meetingName(m)))}</h1>` +
      `<p class="local-say"${at(m.src, m.time_src)}>${m.starts_at && SG.say && SG.say.of ? SG.say("date", m.starts_at, { time: true, src: ids(m.src, m.time_src) }) : esc(m.starts_at ? L().when(m) : L().date(m.date))}</p>` +
      (when || !(m.time_note || m.time_text) ? "" : `<p class="local-say">${ui.unknown(m.time_note || m.time_text, { src: m.src })}</p>`) +
      `<div class="local-next">${ui.localMeetRow(m, { glass: true, facts: true, count: !items.length })}</div>` +
      `<div class="local-acts local-acts--field">` +
      (ahead ? ui.button("Add to calendar", { kind: "primary", icon: "calendar", act: "local-ics", attrs: `data-id="${esc(m.id)}"`, cls: "local-btn-field" }) : "") +
      ui.button("Share", { kind: "secondary", icon: "share", act: "local-share", attrs: `data-kind="meeting" data-id="${esc(m.id)}"`, cls: "local-btn-field" }) + `</div>` +
      `</section>`;
    const list = decidedFirst.length ? feed(decidedFirst.map((x) => ui.localItemRow(x, { numbered: true, kick: x.section || (x.number ? `Item ${x.number}` : null) })).join("")) :
      (noAgenda ? "" : m.detail === false || !m.items || !m.items.length ? `<p class="local-quiet">${ui.unknown(ahead ? "The record has no agenda for this meeting yet." : "The record has no items for this meeting.", { src: m.src })}</p>` : "");
    const routineList = routine.length ? `<details class="local-routine"${open.routine ? " open" : ""}><summary${at(rec(routine.map((x) => x.src)))}><span>${esc(`${plural(routine.length, "routine item")}`)}</span>${ui.icon("chev", "local-chev-d")}</summary>${feed(routine.map((x) => ui.localItemRow(x, { numbered: true, kick: x.section || (x.number ? `Item ${x.number}` : null) })).join(""))}</details>` : "";
    const html = `<div class="local local--meeting" data-view="meeting">` +
      hero +
      (pend ? `<p class="local-pnote"${at(pend.src)}>${ui.icon("clock")}<span>${esc(`Outcome not posted\u00a0yet.${pend.text ? ` ${pend.text}` : ""}`)}</span></p>` : "") +
      sec("local-items-h", ahead ? "On the agenda" : "Items", list + routineList, { aside: items.length ? `<span class="local-sec-n"${at(ahead ? L().postSrc(m) : m.src)}>${esc(ahead ? plural(items.length, "item") : `${plural(items.length, "item")} · Votes first`)}</span>` : "" }) +
      ui.localTakePart(m, { place: false }) +
      ui.localSources(m) +
      `<div class="local-phone">${b ? sec("local-board-h", "Board", boardPanelBody(b, { here: m.id })) : ""}</div>` +
      `</div>`;
    const rail = b ? ui.panel({ title: "Board", body: boardPanelBody(b, { here: m.id }), cls: "local-panel" }) : null;
    return { title: L().meetingName(m) || L().short(m) || "Meeting", html, rail, src: m.src, back: b ? { href: b.route || `#/local/${b.slug}`, label: L().short(b) } : null };
  }

  /* ---------- #/local/:id (a board) ---------- */
  function bodyHTML(route) {
    const b = L().body(route.params.id);
    if (!b) return missing("This board is not in the record.");
    const on = L().following(b);
    const nx = L().upcoming({ body: b.id })[0];
    /* a publication counts only when a meeting held before the clock backs it (FC-27) */
    const held = L().past({ body: b.id });
    const URLK = { agendas: "agenda_url", minutes: "minutes_url", video: "video_url" };
    const has = Object.fromEntries(Object.entries(b.has || {}).map(([k, v]) => [k, v === true && (!URLK[k] || held.some((m) => m[URLK[k]]))]));
    const pubs = [["agendas", "Agendas"], ["minutes", "Minutes"], ["named_votes", "Roll-call votes"], ["video", "Video"]]
      .map(([k, label]) => `<li class="local-pub" data-on="${has[k] === true}"${at(b.src)}${has[k] === true ? "" : ` aria-label="${esc(`No ${label.toLowerCase()}`)}"`}>${ui.icon(has[k] === true ? "check" : "x")}<span>${esc(label)}</span></li>`).join("");
    /* numbered seats sort by number (District 1, 2, 3 to 13), never as text; others keep the record's order */
    const seatNo = (r) => { const k = String(r.seat || "").match(/^District\s+(\d+)/i); return k ? Number(k[1]) : 1e9; };
    const roster = (b.roster || []).slice().sort((x, y) => seatNo(x) - seatNo(y));
    /* rule 57: the board's roll-call count is said once, beside the roster count ("13 justices · 20 roll-call votes"); a
       member's row carries a count only where it differs ("Voted in 3 roll calls"). The data layer's count over every named
       roll call before the clock wins; else count the votes cast here. */
    const tallies = roster.map((r) => {
      const p = L().member(r.name, b);
      const rv = r.votes && r.votes.label ? r.votes : null;
      const cast = p ? p.votes.filter((x) => x.position === "yes" || x.position === "no") : [];
      const n = rv ? Number(rv.count || 0) : cast.length;
      /* a member's row says its own count only where it differs from the head's, in the head's words ("Voted in 3 roll calls") */
      return { r, p, n, of: rv ? Number(rv.named || 0) : n, text: n ? `Voted in ${plural(n, "roll call")}` : "",
        src: rv ? ids(rv.src) : rec(cast.map((x) => x.item.outcome && x.item.outcome.src), cast.map((x) => x.item.src)) };
    });
    const named = tallies.reduce((mx, t) => Math.max(mx, t.of), 0);
    /* rule 58 (r5w2): the dot keeps the word before it and the seat after it ("Peace · District 12" wraps as one piece),
       and a hyphened word never splits ("Co-Chairman") */
    /* r6: a title of office stays whole ("Justice of the / Peace · District 12" at 1440): the line breaks at the dot */
    const roleLine = (t) => esc(SG.say && SG.say.nb ? SG.say.nb(t) : t).replace(/(\S+-\S+)/g, '<span class="local-nw">$1</span>').replace(/Justice of the Peace/g, "Justice\u00a0of\u00a0the\u00a0Peace");
    /* rule 67 (r6): the roster in the body's own member word and its roll calls by name, from data's phrasebook
       ("13 justices · 20 roll-call votes"; "Mayor and 8 council members" where the record keeps counts or voice votes only).
       The hero does not say the seat count again when this head does (rule 66) */
    const memW = SG.say("members", b), rcW = SG.say("rollcalls", b);
    const rosterHead = memW ? memW + (rcW ? `<span class="local-sec-sep" aria-hidden="true"> · </span>${rcW}` : "") : "";
    const members = roster.length ? `<ul class="local-people">${tallies.map((t) => {
      const r = t.r, vText = t.text && t.n !== named ? t.text : "";
      return `<li><a class="local-person" href="#/local/member/${esc(L().memberId(r.name, b))}"${at(b.roster_src, b.src)}><span class="local-ini" aria-hidden="true">${esc(L().initials(r.name))}</span>` +
        `<span class="local-person-t"><span class="local-person-n">${esc(r.name)}</span><span class="local-person-s">${roleLine(upper([...new Set([r.role, r.seat].filter(Boolean))].join(" · ") || L().noun(b)))}</span>` +
        (vText ? `<span class="local-person-v"${at(t.src)}>${esc(vText)}</span>` : "") + `</span></a></li>`;
    }).join("")}</ul>` + (rosterAsOf(b.roster_note) ? `<p class="local-quiet"${at(b.roster_src || b.src)}>${esc(rosterAsOf(b.roster_note))}</p>` : "") : `<p class="local-quiet">${ui.unknown("No roster in the record.", { src: b.src })}</p>`;
    const dec = L().decided({ body: b.id });
    const past = L().past({ body: b.id });
    const site = L().public(b.website) ? `<a class="local-site" href="${esc(b.website)}" target="_blank" rel="noopener noreferrer"${at(b.src)}>${ui.icon("link")}<span>${esc(hostOf(b.website))}</span></a>` : "";
    const mayor = (b.roster || []).some((r) => /^mayor$/i.test(String(r.role || ""))) && (b.roster || []).length === (b.seats || 0) + 1;
    const hero = `<section class="local-bhead sg-field sg-field--walnut" aria-label="${esc(b.name)}">` +
      /* the pill names the government only when the title does not already say it ("Russellville School District" over its board) */
      (String(b.name || "").toLowerCase().includes(String(b.government || L().level(b) || "").toLowerCase()) ? "" :
        `<div class="local-lead-top"><span class="local-pill local-pill--static"${at(b.src)}>${ui.localGlyph(govGlyph(b))}<span>${esc(b.government || L().level(b))}</span></span></div>`) +
      `<h1 class="local-h1" data-nav-title${at(b.src)}>${esc(L().keep(b.name))}</h1>` +
      /* OWN-E50: one sourced line on what the board runs, when the record gives one */
      (b.about ? `<p class="local-say"${at(b.about_src || b.src)}>${esc(b.about)}</p>` : "") +
      `<p class="local-say"${b.schedule ? at(b.src) : " data-ui"}>${b.schedule ? esc(schedOf(b.schedule, nx)) : ui.unknown("Regular schedule not posted", { src: b.src })}</p>` +
      (rosterHead ? "" : `<p class="local-say local-say--s"${at(b.src, mayor ? b.roster_src : null)}>${esc(b.seats ? `${plural(b.seats, L().noun(b), L().noun(b, true))}${mayor ? " and the mayor" : ""}` : "")}</p>`) +
      (nx ? `<div class="local-next"><p class="local-next-h" data-ui>Next</p>${ui.localMeetRow(nx, { glass: true, name: true })}</div>` : `<p class="local-say">${ui.unknown("No future meeting posted", { src: b.src })}</p>`) +
      `<div class="local-acts local-acts--field" data-ref="${esc(L().bodyRef(b))}">` +
      ui.button(on ? "Following" : "Follow", { kind: on ? "secondary" : "primary", icon: on ? "check" : "plus", cls: "local-btn-field", attrs: `data-act="follow" data-val="${on ? "Off" : "All"}" aria-pressed="${on}"` }) +
      `</div></section>`;
    const html = `<div class="local local--body" data-view="body">` +
      hero +       sec("local-pub-h", "What it publishes", `<ul class="local-pubs">${pubs}</ul>` + site) +
      sec("local-mem-h", `${L().noun(b, true).charAt(0).toUpperCase()}${L().noun(b, true).slice(1)}`, members, { aside: roster.length && rosterHead ? `<span class="local-sec-n">${rosterHead}</span>` : "" }) +
      sec("local-bdec-h", "Decided", dec.length ? feed(dec.slice(0, 5).map((it) => ui.localItemRow(it, { board: false })).join("")) + (dec.length > 5 ? `<div class="local-more">${ui.button(`All ${dec.length} decided`, { kind: "quiet", size: "s", icon: "chev-r", href: `#/local?body=${encodeURIComponent(b.slug)}`, src: rec(dec.map((it) => it.src)) })}</div>` : "") : `<p class="local-quiet" data-ui>No decided item in the record yet.</p>`) +
      sec("local-barch-h", "Archive", past.length ? `<div class="local-mrows">${past.map((m) => ui.localMeetRow(m, { name: true, directions: false })).join("")}</div>` : "") +
      `</div>`;
    const rail = ui.panel({ title: "Other boards", body: ui.localBoards({ except: b.id }), cls: "local-panel" });
    /* rule 45: the pushed board page's inline nav title is the board's short name ("School board", "Quorum Court") */
    return { title: L().short(b) || b.name, html, rail, src: b.src };
  }
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  /* OWN-O44, OWN-O42: "Current roster as listed Nov 3, 2026": the roster is today's, as the board listed it on the
     note's date, not the board on the day; said the same way on every board */
  const MON = { january: "Jan", february: "Feb", march: "Mar", april: "Apr", may: "May", june: "Jun", july: "Jul", august: "Aug", september: "Sep", october: "Oct", november: "Nov", december: "Dec" };
  /* facts check (r5): a roster taken from a roll call is the members at that roll call, not a current listing, so
     only an "as listed" note reads "Current roster as listed ..."; "Members at the April 2, 2026 roll call" reads
     "Members at the Apr 2, 2026 roll call" */
  const rosterAsOf = (note) => {
    const k = String(note || "").match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})/i);
    if (!k) return "";
    const d = `${MON[(Object.keys(MON).find((x) => x.startsWith(k[1].toLowerCase())) || "")] || k[1]}\u00a0${k[2]}, ${k[3]}`;
    if (/roll call/i.test(String(note))) return `Members at the ${d} roll call`;
    return /as listed/i.test(String(note)) ? `Current roster as listed ${d}` : "";
  };
  /* the schedule's clock in the app's form ("6 p.m." reads "6:00 PM"); when the next meeting's own time
     is not posted, the schedule's time reads as usual, not as promised (OWN-E48) */
  const schedOf = (t, nx) => {
    let clock = null;
    const base = String(t).replace(/,?\s*(\d{1,2})(?::(\d\d))?\s*([ap])\.?\s*m\.?/i, (all, h, mm, ap) => { clock = `${h}:${mm || "00"}\u00a0${ap.toUpperCase()}M`; return ""; }).replace(/\s*\.?\s*$/, "");
    if (!clock) return t;
    return nx && !nx.starts_at ? `${base}. Usually ${clock}.` : `${base}, ${clock}`;
  };

  /* OWN-O67: the government pill carries the government's glyph ("City of Russellville" is one city icon on every
     city board), not the board's own */
  const govGlyph = (b) => { const g = String(b.government || L().level(b) || ""); return /county/i.test(g) ? "quorum court" : /school/i.test(g) ? "school board" : /city|town/i.test(g) ? "council" : b.kind; };

  /* ---------- #/local/member/:id ---------- */
  function memberHTML(route) {
    const p = L().member(route.params.id);
    if (!p) return missing("This member is not in the record.");
    const seats = p.seats.map((s) => `<li class="local-seat"><a href="${esc(s.body.route || `#/local/${s.body.slug}`)}"${at(s.src)}>${ui.localGlyph(s.body.kind)}<span><b>${esc(L().short(s.body))}</b>${s.role || s.seat ? `<span>${esc(upper([...new Set([s.role, s.seat].filter(Boolean))].join(" · ")))}</span>` : ""}</span></a></li>`).join("");
    const yes = p.votes.filter((v) => v.position === "yes").length, no = p.votes.filter((v) => v.position === "no").length;
    const absent = p.votes.filter((v) => v.position === "absent").length, abst = p.votes.filter((v) => v.position === "abstain").length;
    /* the data layer's count over every named roll call before the clock, when the roster carries it */
    const rv = p.seats.map((st) => ((st.body && st.body.roster) || []).find((r) => L().slug(r.name) === L().slug(p.name))).map((r) => r && r.votes).find((x) => x && x.label) || null;
    const tally = rv
      ? [`Voted in ${plural(Number(rv.count || 0), "roll call")}`, `${rv.yes || 0}\u00a0yes, ${rv.no || 0}\u00a0no`, rv.absent ? `absent\u00a0for\u00a0${rv.absent}` : null, rv.abstain ? `abstained on\u00a0${rv.abstain}` : null].filter(Boolean).join("\u00a0· ")
      : [`Voted in ${plural(yes + no, "roll call")}`, `${yes}\u00a0yes, ${no}\u00a0no`, absent ? `absent\u00a0for\u00a0${absent}` : null, abst ? `abstained on\u00a0${abst}` : null].filter(Boolean).join("\u00a0· ");
    const tallySrc = rv ? ids(rv.src) : rec(p.votes.map((v) => v.item.outcome && v.item.outcome.src), p.votes.map((v) => v.item.src));
    /* a vote row says the item and its outcome; its meeting is said once, as the head of its group ("School board, Tue,
       Mar 10" over every row of that meeting, never on each row) */
    const vRow = (v) => {
      const it = v.item, t = L().title(it);
      const pos = v.position === "yes" ? "Yes" : v.position === "no" ? "No" : String(v.position || "Not recorded").replace(/_/g, " ");
      const gen = SG.kindOf(ids(t.src).join(" ")) === "generated" ? ui.genMark() : "";
      const out = it.outcome && it.outcome.label ? esc(it.outcome.label) : "";
      return `<li class="local-mv" data-pos="${esc(v.position || "none")}"${gen ? " data-mark-scope" : ""}><a class="local-mv-a" href="#/local/item/${esc(it.id)}"${at(it.outcome && it.outcome.src, it.src)}>` +
        `<span class="local-mv-p">${v.position === "yes" ? ui.icon("check") : v.position === "no" ? ui.icon("x") : ""}<span>${esc(pos.charAt(0).toUpperCase() + pos.slice(1))}</span></span>` +
        `<span class="local-mv-t"><span class="local-mv-n"${at(t.src)}>${esc(t.text)}</span>${out || gen ? `<span class="local-mv-s"${at(it.outcome && it.outcome.src, it.src)}>${out}${gen ? `${out ? " " : ""}${gen}` : ""}</span>` : ""}</span></a></li>`;
    };
    const meets = new Map();
    for (const v of p.votes) {
      const m = v.item._m || {}, k = m.id || `${L().short(m)}|${m.date}`;
      if (!meets.has(k)) meets.set(k, { m, rows: [] });
      meets.get(k).rows.push(v);
    }
    const votes = [...meets.values()].map((g) => `<li class="local-mvg"><h3 class="local-mvg-h"${at(g.m.src)}>${esc(`${L().short(g.m)}, ${shortDate(g.m.date)}`)}</h3>` +
      `<ul class="local-mvs">${g.rows.map(vRow).join("")}</ul></li>`).join("");
    /* OWN-O47: the count's other votes come from meetings older than the three this replay loads per body (local meta note), so say so and open all of them in Sources */
    const more = rv && rv.named > p.votes.length && p.votes.length ? rv.named - p.votes.length : 0;
    const allRec = more ? ids(rv.src).filter((i) => i.indexOf("sq-item:") === 0) : [];
    const moreHtml = more ? `<p class="local-mv-more"${at(rv.src)}>${esc(`The other ${more} are from older meetings.`)} ` +
      ui.button(`All ${allRec.length} records`, { kind: "quiet", size: "s", icon: "sources", attrs: `data-act="sources" data-ids="${esc(allRec.join(" "))}"` }) + `</p>` : "";
    const first = p.seats[0];
    const head = `<header class="local-phead">` +
      `<span class="local-ini local-ini--lg" aria-hidden="true">${esc(L().initials(p.name))}</span>` +
      `<div class="local-phead-t"><h1 class="local-ih1" data-nav-title${at(first && first.src, p.votes[0] && p.votes[0].item.outcome && p.votes[0].item.outcome.src)}>${esc(p.name)}</h1>` +
      (p.votes.length || rv ? `<p class="local-imeta"${at(tallySrc)}>${esc(tally)}</p>` : "") +
      `</div></header>`;
    const html = `<div class="local local--member" data-view="member">` +
      head + (seats ? `<ul class="local-seats">${seats}</ul>` : `<p class="local-quiet">${ui.unknown("Not on a roster in the record.", { src: p.votes[0] && p.votes[0].item.src })}</p>`) +
            sec("local-votes-h", "Recorded votes", votes ? `<ul class="local-mvgs">${votes}</ul>${moreHtml}` : `<p class="local-quiet">${ui.unknown(`No named roll call in the record for ${p.name}.`, { src: first && first.src })}</p>`,
        { aside: more ? `<span class="local-sec-n"${at(tallySrc)}>${esc(`${p.votes.length} of ${rv.named} shown`)}</span>` : "" }) +
      `</div>`;
    const rail = first ? ui.panel({ title: "Board", body: boardPanelBody(first.body), cls: "local-panel" }) : null;
    return { title: p.name, html, rail, src: first && first.src, back: first ? { href: first.body.route || `#/local/${first.body.slug}`, label: L().short(first.body) } : null };
  }

  function missing(text) {
    return { title: "Local", html: `<div class="local local--missing">${ui.empty({ icon: "rooms", title: "Not found", body: text })}</div>`, rail: null };
  }
  const safe = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };

  /* ---------- actions ---------- */
  function saveIcs(id, btn) {
    const m = L().meeting(id);
    if (!m) return;
    try {
      const blob = new Blob([L().ics(m)], { type: "text/calendar" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${L().slug(L().meetingName(m))}-${m.date}.ics`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
      haptic("success");
      /* rule 63 (toast-place): the toast confirms the button that made the file, so it rests clear of it */
      ui.toast("Calendar file downloaded", { icon: "calendar", from: btn, near: btn });
    } catch (e) { ui.toast("Could not make the calendar file", { icon: "x", from: btn, near: btn }); }
  }
  function share(kind, id, btn) {
    let title = "", text = "";
    if (kind === "item") { const it = L().item(id); if (!it) return; const m = it._m || {}; title = L().title(it).text; text = `${title} (${L().short(m)}, ${shortDate(m.date)})`; }
    else { const m = L().meeting(id); if (!m) return; title = L().meetingName(m); text = `${title}, ${dayLong(m.date)}${m.starts_at ? `, ${SG.time.clock(m.starts_at)}` : ""}${m.location ? `, ${m.location}` : ""}`; }
    const url = /^https?:/.test(location.href) ? location.href : "";
    haptic("light");
    Promise.resolve(SG.native && SG.native.share ? SG.native.share({ title, text, url }) : "none").then((how) => {
      if (how === "copied") ui.toast(url ? "Link copied" : "Copied", { icon: "link", from: btn, near: btn });
      /* the browser's share sheet answers "none" when the reader closes it too: say nothing then */
      else if (how === "none" && !(typeof navigator !== "undefined" && navigator.share)) ui.toast("Sharing is not available here", { icon: "share", from: btn, near: btn });
    });
  }

  /* ---------- the surface ---------- */
  const BUILD = { home: homeHTML, item: itemHTML, meeting: meetingHTML, body: bodyHTML, member: memberHTML };
  function which(route) {
    const p = route.path || "";
    if (/^\/local\/item\//.test(p)) return "item";
    if (/^\/local\/meeting\//.test(p)) return "meeting";
    if (/^\/local\/member\//.test(p)) return "member";
    if (/^\/local\/[^/]+$/.test(p)) return "body";
    return "home";
  }

  SG.surface("local", {
    routes: ["/local", "/local/item/:id", "/local/meeting/:id", "/local/member/:id", "/local/:id"],
    render(route, root) {
      const kind = which(route);
      let out = null;
      /* the reading column scrolls (.sg-col); a repaint puts the reader back where they were */
      const scroller = () => (root.closest && root.closest(".sg-col")) || document.scrollingElement || document.documentElement;
      const paint = (keep) => {
        const el = scroller(), y = keep && el ? el.scrollTop : 0;
        out = BUILD[kind](route);
        root.innerHTML = out.html;
        SG.shell.rail(out.rail || null);
        if (keep && el) el.scrollTop = y;
        /* the chosen board chip can sit past the phone's edge: bring it into the strip */
        const strip = root.querySelector && root.querySelector(".local-chips"), on = strip && strip.querySelector("[aria-current]");
        if (on && strip.scrollWidth > strip.clientWidth && on.getBoundingClientRect) {
          strip.scrollLeft += on.getBoundingClientRect().left - strip.getBoundingClientRect().left - 16;
        }
      };
      paint(false);
      if (out.src) SG.shell.title(out.title, out.src);
      /* an item, meeting, board or member page is pushed: the shell's one Back (phone circle, desktop "‹ <parent>") names
         the parent board when there is one, else Local; no breadcrumb */
      if ((kind !== "home" || (route.query && route.query.body)) && SG.shell && SG.shell.back) {
        if (out.back) SG.shell.back(out.back.href, { label: out.back.label }); else SG.shell.back("#/local");
      }

      /* repaint when the clock moves the record (a new day, a meeting passing) or follows change */
      const key = () => `${SG.time.ymd(SG.clock.now())}|${L().index().key}`;
      let k0 = key();
      const offs = [
        SG.on("tick", () => { const k = key(); if (k !== k0) { k0 = k; paint(true); } }),
        SG.on("follows", () => paint(true)),
        SG.on("local:follows", () => paint(true)),
        SG.on("seat", () => paint(true)),
      ];

      const onClick = (e) => {
        const a = e.target.closest("[data-act]");
        if (!a) { if (e.target.closest(".local-chip")) haptic("selection"); return; }
        const act = a.getAttribute("data-act");
        if (act === "follow" && a.closest(".local, .local-board")) { haptic("success"); return; }
        if (act.indexOf("local-") !== 0) return;
        e.preventDefault();
        switch (act) {
          case "local-place": openPlace(a); break;
          case "local-place-on": setPlace(true); break;
          case "local-place-off": setPlace(false); break;
          case "local-follow-all": {
            const want = (a.getAttribute("data-ids") || "").split(" ").filter(Boolean);
            const refs = L().index().bodies.filter((b) => !want.length || want.includes(b.id)).map((b) => L().bodyRef(b));
            const prev = refs.map((r) => [r, safe(() => SG.db.followLevel(r), null)]);
            refs.forEach((r) => safe(() => SG.db.follow(r, "All"), null));
            haptic("success");
            ui.toast(refs.length === 1 ? "Following 1 more board" : want.length && want.length < L().index().bodies.length ? `Following ${refs.length} more boards` : "Following every board", { icon: "check", from: a, near: (a.closest && a.closest("section")) || a, src: refs, undo: () => prev.forEach(([r, lv]) => safe(() => SG.db.follow(r, lv), null)) });
            paint(true);
            break;
          }
          case "local-follow-item": {
            const id = a.getAttribute("data-id");
            const on = L().followItem(id, !L().itemFollowed(id), { from: a });
            haptic(on ? "success" : "light");
            break;
          }
          case "local-ics": saveIcs(a.getAttribute("data-id"), a); break;
          case "local-share": share(a.getAttribute("data-kind"), a.getAttribute("data-id"), a); break;
          case "local-more": { const k = a.getAttribute("data-val"); open[k] = !open[k]; paint(true); break; }
          default: break;
        }
      };
      const onSubmit = (e) => {
        const f = e.target.closest && e.target.closest("[data-local-zip]");
        if (!f) return;
        e.preventDefault();
        const z = String((f.querySelector("input") || {}).value || "").trim();
        const outEl = f.querySelector(".local-zip-out");
        const o = O();
        const town = o ? o.zip(z) : null;
        if (!/^\d{5}$/.test(z)) { if (outEl) outEl.textContent = "Enter a five-digit ZIP code."; return; }
        if (town) {
          if (outEl) outEl.textContent = `${z} is ${town.name}.`;
          setPlace(true);
        } else if (outEl) {
          const t = o ? o.town() : null;
          outEl.textContent = t ? `${z} is outside the coverage area for ${t.name}.` : `${z} is not covered.`;
          haptic("warning");
        }
      };
      document.addEventListener("click", onClick);
      document.addEventListener("submit", onSubmit, true);

      return {
        title: out.title,
        tab: "local",
        cleanup() {
          offs.forEach((off) => { try { off(); } catch (e) { /* already gone */ } });
          document.removeEventListener("click", onClick);
          document.removeEventListener("submit", onSubmit, true);
        },
      };
    },
  });
})();
