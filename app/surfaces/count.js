/* Count: #/count/:bill?chamber=S|H, or #/count/:session:bill for a count the firm keeps on the Whip. The team's
   working count on one bill in one chamber. A team layer only: marks, holders and notes are the firm's on the Whip (the
   same count the Whip app shows, re-read every few seconds while open), the reader's own on this device, or the demo
   team's, laid over positions from the public record. Ticks repaint only what changed and keep the reader where they are; when the
   roll call lands (HB1001 in the Senate, 9:17:04 AM) the lamps light in call order. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  const L = SG.lane.count;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const db = (fn, d) => { try { const v = fn(); return v == null ? d : v; } catch (e) { return d; } };
  /* the way back when there is no bill: Team, or Today when Team is walled off */
  const teamBack = () => (can("team") ? { label: "Back to Team", href: "#/team" } : { label: "Back to Today", href: "#/today" });
  const TABS = [{ value: "committee", label: "Committee" }, { value: "floor", label: "Floor" }];
  /* W102C: Needs ask (Maybe and unmarked together) sits with the stance filters */
  const FILTERS = [{ value: "all", label: "All" }, { value: "ask", label: "Needs ask" }, { value: "maybe", label: "Maybes" }, { value: "yours", label: "Yours" }];
  const haptic = (k) => { try { if (SG.native && SG.native.available && typeof SG.native.haptic === "function") SG.native.haptic(k); } catch (e) { /* no native bridge */ } };
  /* the first count the data carries (HB1001 in the Senate on the day), for a bare #/count and the empty state */
  const firstCount = () => { try { const c = ((SG.data || {}).state || {}).count || {}; const x = Object.values(c).find((v) => v && typeof v === "object" && v.bill); return x ? { bill: x.bill, chamber: x.chamber || "S", name: x.chamber_name || (x.chamber === "H" ? "House" : "Senate") } : null; } catch (e) { return null; } };
  const billOf = (raw) => (String(raw || "").split(":").pop() || "").toUpperCase().replace(/\s+/g, "") || (firstCount() || {}).bill || "";
  const q = (s) => String(s).replace(/"/g, '\\"');
  /* "2027R:HB9001" names the session; a bare "HB1001" is the record's session, or the Whip's current one */
  const sessionOf = (raw) => { const p = String(raw || "").split(":"); return p.length > 1 ? p[p.length - 2] || null : null; };
  const whipBusy = () => !!(SG.whip && SG.whip.pending());
  /* the page waits for the Whip's first answer, then draws again */
  const waitWhip = (root, title, tab, extra) => {
    root.innerHTML = `<div class="count count-page">${ui.empty({ icon: "count", title })}</div>`;
    const off = SG.on("whip", (e) => { if (e && e.what !== "loading") SG.render(); });
    return { title: "Count", tab, cleanup() { off(); if (extra) extra(); } };
  };

  SG.surface("count", {
    routes: ["/count/:id", "/count"],
    render(route, root) {
      /* a pushed page: Back sits in the phone header, and a deep link falls back to the bill */
      const rid = route.params && route.params.id;
      const parentTab = "count";
      let backTo = can("team") ? "#/team" : "#/today", backLabel = null;
      try { const rb = rid && SG.db.bill(rid); if (rb && rb.route) { backTo = rb.route; backLabel = rb.label || null; } } catch (e) { /* unknown bill: Team */ }
      /* desktop reads "‹ HB1001": the parent is a record, so the back control names it (rule 39) */
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back(backTo, backLabel ? { label: backLabel } : undefined);
      if (SG.whip && typeof SG.whip.ensure === "function") SG.whip.ensure(true);
      else if (SG.whip && typeof SG.whip.load === "function" && SG.whip.state() === "idle") SG.whip.load();
      if (whipBusy()) return waitWhip(root, "Loading your team's counts", parentTab);
      /* a bare #/count without a team (Pro): the reader's own counts, and a bill to start one on */
      const team = can("team") && (!SG.account || !!db(() => SG.workspace.isOrg(), false));
      if (!rid && !team) {
        const draw = () => {
          root.innerHTML = `<div class="count count-page"><header class="count-head count-head--list"><div class="count-title"><h1 class="count-h" data-nav-title data-ui>Your counts</h1></div>` +
            ui.button("Start a count", { kind: "primary", size: "s", icon: "plus", act: "count-new", cls: "count-new", attrs: 'aria-haspopup="dialog"' }) + `</header>` +
            ui.countPersonal(SG.whip && SG.whip.active() ? SG.whip.list() : []) + `</div>`;
        };
        draw();
        const onPick = (e) => {
          const f = e.target.closest && e.target.closest("[data-count-pick]");
          if (!f) return;
          e.preventDefault();
          const [b, c] = String(f.elements.count.value).split("|");
          SG.go(`#/count/${encodeURIComponent(b)}?chamber=${c}`);
        };
        root.addEventListener("submit", onPick);
        const off = SG.on("whip", draw);
        return { title: "Counts", tab: "count", cleanup() { off(); root.removeEventListener("submit", onPick); } };
      }
      /* a bare #/count on the Whip: the firm's counts */
      if (!rid && SG.whip && SG.whip.active()) {
        const draw = () => {
          const list = ui.countWhipList(SG.whip.list());
          root.innerHTML = `<div class="count count-page"><header class="count-head count-head--list"><div class="count-title"><h1 class="count-h" data-nav-title data-ui>Counts</h1></div>` +
            (SG.canWrite && !db(() => SG.canWrite(), true) ? "" : ui.button("Start a count", { kind: "primary", size: "s", icon: "plus", act: "count-new", cls: "count-new", attrs: 'aria-haspopup="dialog"' })) + `</header>` +
            (list || ui.empty({ icon: "count", title: "No counts yet", action: teamBack() })) + `</div>`;
        };
        draw();
        /* refused or switched off: the route draws the reader's own count */
        const off = SG.on("whip", () => (SG.whip.active() ? draw() : SG.render()));
        return { title: "Counts", tab: "count", cleanup: off };
      }
      const bill = billOf(rid), session = sessionOf(rid);
      const want = String((route.query && route.query.chamber) || "").toUpperCase();
      /* no ?chamber=: the record's count (HB1001 in the Senate), else the chamber a catalog bill starts in */
      const ch = want === "H" || want === "S" ? want : typeof L.chamberFor === "function" ? L.chamberFor(bill, session) : /^HB/.test(bill) ? "S" : "H";
      let M = L.model(bill, ch, session);
      /* a catalog bill's count goes back to its bill page ("‹ SB6") */
      if (M && M.catalog && SG.shell && typeof SG.shell.back === "function") {
        const cb = db(() => SG.lane.bills.get(M.c.key), null);
        if (cb) SG.shell.back(SG.lane.bills.route(cb), { label: cb.id });
      }
      /* the Whip has the count but not yet its members: read them, then draw */
      if (M && M.loading) { const unwatch = SG.whip.watch(M.whipIds); return waitWhip(root, "Loading the count", parentTab, unwatch); }
      if (!M) {
        const fc = firstCount();
        let fcRoute = null;
        try { if (fc && fc.bill !== bill) fcRoute = SG.db.route(`count:${(SG.db.session || {}).code}:${fc.bill}:${fc.chamber}`); } catch (e) { /* no route */ }
        root.innerHTML = `<div class="count count-page">${ui.empty({ icon: "count", title: "No count for this bill", action: fcRoute ? { label: `Open the ${fc.bill} ${fc.name} count`, href: fcRoute } : teamBack() })}</div>`;
        return { title: "Count", tab: parentTab };
      }
      const st = { tab: route.query && route.query.tab === "committee" && M.comRows.length ? "committee" : "floor", filter: "all", q: "", finding: false, open: null, pins: null, voted: !!M.res, railDetail: false, at: "members", more: new Set() };
      /* redesign B: the Committee and Floor tabs and the All and Yours filter sit in the list's first heading */
      /* a catalog bill's count is a floor count until a committee is picked (or its record names one) */
      st.head = () => `<div class="count-controls">${M.catalog && !M.comRows.length ? "" : ui.seg(TABS, st.tab, { name: "count-tab", aria: "Count in" })}${ui.seg(FILTERS, st.filter, { name: "count-filter", aria: "Show" })}</div>`;
      /* before the roll call the count is the seat strip on the ground; the roll call's result is the arc on a raised card */
      const slate = () => st.tab === "floor" && !!M.res;
      const tallyHtml = (o = {}) => (slate() || o.animate ? ui.countTally(M, { tab: st.tab, animate: !!o.animate }) : ui.countSummary(M, { tab: st.tab }));
      const timers = [], offs = [];
      let gone = false; /* the page was left: an answer that comes back later draws nothing */
      offs.push(() => { gone = true; });
      let S = null;
      const $ = (s) => root.querySelector(s);
      const bp = (SG.shell && SG.shell.bp) || { desk: 1024, rail: 1280 };
      const width = () => { const h = root.closest(".sg-shell"); return h ? h.clientWidth : window.innerWidth; };
      const railOn = () => width() >= bp.rail;
      const rowOf = (key) => (key ? M.byKey.get(key) || null : null);
      const rowsOf = () => (st.tab === "committee" ? M.comRows : M.rows);
      const visible = (r) => L.visible(M, r, st.tab, st.filter) && (!L.matchQ || L.matchQ(r, st.q));
      /* after the roll call the floor list groups by the recorded vote, so the landing regroups it */
      const groupOf = (r) => (r.vacant ? "vacant"
        : st.tab === "floor" && M.res ? `v-${((M.actual && M.actual.get(r.m.legislator_id)) || {}).pos || "none"}`
        : (st.pins && st.pins.get(r.key)) || ((M.marks[st.tab].get(r.key) || {}).pos || "none"));
      const shown = () => rowsOf().filter((r) => !r.vacant && visible(r)).length;
      /* Seed rides the Members and Notes bar, right-aligned beside the back-to-top arrow, so it never takes a row of its own.
         Under 720px the label shortens to "Seed"; the accessible name keeps the whole action. */
      const seedBtn = () => {
        if (st.tab !== "floor" || M.res) return "";
        const earlier = L.earlier(M);
        if (!earlier) return "";
        const label = earlier.vote.id === M.c.twin_vote ? "Seed from companion vote" : "Seed from earlier vote";
        return ui.button(label, { kind: "secondary", act: "count-seed", aria: label, cls: "count-seed" })
          .replace(`<span>${label}</span>`, `<span>Seed<span class="count-seed-x">${label.slice(4)}</span></span>`);
      };
      const jumpBar = () => {
        const bar = ui.countJump(M, { at: st.at, members: shown() }), seed = seedBtn();
        return seed ? bar.replace('<button type="button" class="count-jump-top"', `${seed}<button type="button" class="count-jump-top"`) : bar;
      };
      const cards = () => {
        /* a catalog count's Committee tab: its marks go to the floor count in one press */
        if (st.tab === "committee") return M.catalog ? ui.countComCarry(M) : "";
        if (M.res) return "";
        return M.started ? ui.countCarry(M) : ui.countStart(M);
      };

      const skeleton = () => `<div class="count count-page" data-mark-scope>` +
        /* the kit's page head on the ground, then the chamber's lamps on their raised card */
        `<div class="count-headw" data-count-head>${ui.countHead(M)}</div>` +
        `<div class="count-band${slate() ? " count-band-card" : " count-band-plain"}" data-count-band><div class="count-tally-wrap" data-count-tally>${tallyHtml()}</div></div>` +
        `<div data-count-delta>${slate() ? ui.countDelta(M) : ""}</div>` +
        `<div data-rail-fold></div>` +
        /* Tal (Nov 6): a sticky section bar, Members and Notes, so the notes are one tap from anywhere in the list */
        /* W102C: the member search rides the sticky bar, so a name is one keystroke away anywhere in the list */
        /* W107B: on a phone the field folds behind the bar's search button (count.css), open while it has the focus or a name */
        `<div class="count-jump-wrap${st.finding || st.q ? " is-finding" : ""}" data-count-jw><div class="count-jump-bar" data-count-jump-bar>${jumpBar()}</div>` +
        `<button type="button" class="count-find-t" data-count-find-t aria-expanded="${!!(st.finding || st.q)}" aria-controls="count-find" aria-label="Find a member" data-ui>${ui.icon("search")}</button>` +
        `<label class="count-q count-find" id="count-find">${ui.icon("search")}<input type="search" data-count-q placeholder="Find a member" aria-label="Find a member by name or district" autocomplete="off" value="${SG.esc(st.q)}"></label></div>` +
        `<div data-count-cards>${cards()}</div>` +
        /* a catalog bill: the committee it is counted in, picked from the chamber's standing committees */
        (M.catalog && M.mode !== "whip" ? `<div class="count-com-w" data-count-com-w>${ui.countComPick(M)}</div>` : "") +
        `<div class="count-list" data-count-list data-count-sec="members">${ui.countList(M, st)}</div>` +
        `<section class="count-notes-sec" data-count-notes data-count-sec="notes">${ui.countNotes(M)}</section>` +
        `<div class="count-inline" data-count-inline>${ui.countSide(M)}</div>` +
        /* the hallway whip sheet: hidden on screen, the page's one block on paper */
        `<div class="count-sheet-w" data-count-sheet-w>${ui.countSheet(M, { tab: st.tab })}</div></div>`;

      /* what each part depends on; a part repaints only when its signature changes */
      const rowSig = (r) => {
        if (r.vacant) return "v";
        const mk = M.marks[st.tab].get(r.key), h = L.holder(M, r);
        return [mk ? `${mk.pos}@${mk.at}@${mk.by}@${mk.how}` : "", h && h.teammate ? h.teammate.id + h.how : "", M.res ? "r" : "", L.memberNotes(M, r).map((n) => n.id + n.text).join(",")].join("|");
      };
      const detailSig = () => {
        const r = rowOf(st.open);
        if (!r) return "";
        const h = L.holder(M, r);
        return [JSON.stringify(M.hist.get(r.key) || []), h && h.teammate ? h.teammate.id : "", L.memberNotes(M, r).map((n) => n.id + n.text).join(","), M.res ? 1 : 0, st.tab].join("|");
      };
      const sigs = () => {
        const t = L.tally(M, st.tab), rows = new Map(), groups = [];
        rowsOf().forEach((r) => { if (!visible(r)) return; rows.set(r.key, rowSig(r)); groups.push(`${r.key}:${groupOf(r)}`); });
        const last = M.log[M.log.length - 1];
        const lastSig = last ? `${last.at}${last.keys.length}` : "";
        return {
          head: `${M.needed}|${M.rule}`,
          tally: [st.tab, t.yes, t.maybe, t.no, t.none, t.needed, M.started, M.res ? 1 : 0, lastSig].join("|"),
          delta: slate() ? ui.countDelta(M) : "",
          cards: [st.tab, L.earlier(M)?.vote.id, M.started, L.carryable(M), M.res ? 1 : 0].join("|"),
          side: [M.log.length, lastSig].join("|"),
          notes: L.allNotes(M).map((n) => n.id + n.text).join(","), jump: `${st.at}|${shown()}`,
          rows, groups: `${st.filter}${st.tab}${st.q}${groups.join(",")}`, detail: detailSig(),
        };
      };

      const side = () => {
        const html = ui.countSide(M);
        const inl = $("[data-count-inline]");
        if (inl) inl.innerHTML = html;
        if (st.open && st.railDetail) return;
        SG.shell.rail(html);
      };
      const syncMemberRows = () => {
        // Let the button's name include the visible district, position and notes.
        root.querySelectorAll("button.count-row-main[aria-label]").forEach((button) => {
          button.title = button.getAttribute("aria-label");
          button.removeAttribute("aria-label");
        });
        root.querySelectorAll(".count-row.is-open").forEach((el) => el.classList.remove("is-open"));
        const li = st.open ? root.querySelector(`.count-row[data-key="${q(st.open)}"]`) : null;
        if (li) li.classList.add("is-open");
      };
      /* on the Whip, the trackers on screen are re-read while the page is open; a newly started count joins them */
      let unwatch = null, watching = "";
      const watch = () => {
        if (M.mode !== "whip") return;
        const sig = M.whipIds.join(",");
        if (sig === watching) return;
        if (unwatch) unwatch();
        watching = sig;
        unwatch = SG.whip.watch(M.whipIds);
      };
      offs.push(() => { if (unwatch) unwatch(); });
      const paintSheet = () => { const el = $("[data-count-sheet-w]"); if (el) el.innerHTML = ui.countSheet(M, { tab: st.tab }); };
      /* the URL keeps the tab, so a reload opens the committee it was on */
      const keepTab = () => {
        if (!M.catalog) return;
        const h = L.chamberHref(M, M.c.chamber) + (st.tab === "committee" ? "&tab=committee" : "");
        if (location.hash !== h) history.replaceState(history.state, "", h);
      };
      /* W107B: the Committee and Floor tabs and the filter keep their own nodes through a repaint. The list draws them again
         in its first heading; the ones already on screen take that place with the pick written in place, so the switch
         under the finger is never rebuilt and its thumb glides */
      const keepControls = (fn) => {
        const old = root.querySelector(".count-controls");
        fn();
        const fresh = root.querySelector(".count-controls");
        if (!old || !fresh || old === fresh) return;
        const a = [...old.querySelectorAll(":scope > .sg-seg")], b = [...fresh.querySelectorAll(":scope > .sg-seg")];
        if (a.length !== b.length || old.children.length !== fresh.children.length ||
          a.some((seg, i) => seg.getAttribute("data-seg") !== b[i].getAttribute("data-seg") || seg.querySelectorAll(":scope > button").length !== b[i].querySelectorAll(":scope > button").length)) return;
        a.forEach((seg, i) => {
          const want = b[i].querySelector(':scope > button[aria-pressed="true"]');
          const val = want ? want.getAttribute("data-val") : null;
          seg.querySelectorAll(":scope > button").forEach((x) => { const on = String(x.getAttribute("data-val") === val); if (x.getAttribute("aria-pressed") !== on) x.setAttribute("aria-pressed", on); });
        });
        fresh.replaceWith(old);
      };
      /* one row after the reader's own mark: Yes, Maybe, No keep their nodes (the pressed fill eases in under the finger and
         the focus stays put); the words beside them, the holder and the hidden pill are swapped only when they changed */
      const patchRow = (li, html) => {
        const tmp = document.createElement("template");
        tmp.innerHTML = html;
        const next = tmp.content.firstElementChild;
        const segA = li.querySelector(".count-row-acts > .count-row-seg"), segB = next && next.querySelector(".count-row-acts > .count-row-seg");
        const mainA = li.querySelector(":scope > .count-row-main"), mainB = next && next.querySelector(":scope > .count-row-main");
        if (!segA || !segB || !mainA || !mainB) return false;
        const bA = [...segA.children], bB = [...segB.children];
        if (bA.length !== bB.length) return false;
        const open = li.classList.contains("is-open");
        if (li.className !== next.className + (open ? " is-open" : "")) { li.className = next.className; if (open) li.classList.add("is-open"); }
        if (mainA.innerHTML !== mainB.innerHTML) mainA.innerHTML = mainB.innerHTML;
        bA.forEach((b, i) => { const on = bB[i].getAttribute("aria-pressed"); if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on); });
        const actsA = segA.parentElement, actsB = segB.parentElement;
        const rest = (acts, seg) => [...acts.children].filter((c) => c !== seg);
        if (rest(actsA, segA).map((c) => c.outerHTML).join("") !== rest(actsB, segB).map((c) => c.outerHTML).join("")) {
          const before = [...actsB.children].slice(0, [...actsB.children].indexOf(segB)), after = [...actsB.children].slice([...actsB.children].indexOf(segB) + 1);
          rest(actsA, segA).forEach((c) => c.remove());
          before.forEach((c) => actsA.insertBefore(c, segA));
          after.forEach((c) => actsA.appendChild(c));
        }
        return true;
      };
      const paintAll = () => {
        M = L.model(bill, ch, session) || M;
        watch();
        st.voted = !!M.res;
        keepControls(() => { root.innerHTML = skeleton(); });
        side();
        S = sigs();
        syncMemberRows();
      };

      /* keep the first unchanged visible row where it is while rows above it change */
      const scroller = () => root.closest("[data-scroll-root], .sg-col") || document.scrollingElement;
      const keepPlace = (fn, skip, moved) => {
        const sc = scroller();
        const top = !sc || sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
        const anchor = [...root.querySelectorAll(".count-row[data-key]")].find((el) => !(skip && skip.has(el.dataset.key)) && el.getBoundingClientRect().bottom > top + 1);
        const key = anchor ? anchor.dataset.key : null;
        const before = anchor ? anchor.getBoundingClientRect().top : 0;
        const atTop = !sc || sc.scrollTop <= 2;
        fn();
        if (atTop || !key) return;
        /* a crossing swap keeps the old rows in a ghost layer ([data-roll-layer="out"]); the reader's row is the new one */
        const again = [...root.querySelectorAll(`.count-row[data-key="${q(key)}"]`)].find((el) => !el.closest('[data-roll-layer="out"]'));
        if (!again) return;
        const s0 = sc.scrollTop;
        sc.scrollTop += again.getBoundingClientRect().top - before;
        if (moved) moved(sc.scrollTop - s0);
      };
      const land = (key, mine) => {
        const li = root.querySelector(`.count-row[data-key="${q(key)}"]`);
        if (!li) return;
        if (mine) { ui.anim(li.querySelector(".count-mark"), [{ transform: "scale(.94)" }, { transform: "none" }], { dur: "dur-1", ease: "ease-spring" }); return; }
        li.classList.add("is-landed");
        ui.anim(li, [{ opacity: 0, transform: "translateX(12px)" }, { opacity: 1, transform: "none" }], { dur: "dur-3" });
        li.addEventListener("animationend", () => li.classList.remove("is-landed"), { once: true });
      };
      const bump = (el) => { if (el) ui.anim(el, [{ opacity: 0.35, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { dur: "dur-2" }); };

      /* the roll call lands through the shared helper: the lamps light in call order with the tallies counting, the brass pulse,
         then the result line turns from the floor to the result and the expectation and the moved seats slide in under it */
      const playVote = () => {
        const rc = root.querySelector("[data-count-tally] .sg-rc");
        const res = root.querySelector("[data-count-tally] .count-res");
        const head = res && res.querySelector(".count-res-h");
        const late = [res && res.querySelector(".count-res-at")].filter(Boolean);
        /* the head beat: the teal dot gives way to the check, the floor line to the result, and the time comes in with it */
        const flip = () => {
          const t = head && head.getAttribute("data-final");
          if (res && res.hasAttribute("data-ico-final")) {
            res.removeAttribute("data-ico-final");
            res.classList.remove("is-live");
            const ico = res.querySelector(".count-res-ico");
            if (ico) { ico.innerHTML = ui.icon("check"); ui.anim(ico, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], { dur: "dur-2" }); }
          }
          /* OWN-O40 (rule 64): the time starts on the head beat and is in by about 1,000 ms (one lamp), not 280 ms later */
          late.forEach((el) => { if (!el.classList.contains("is-wait")) return; el.classList.remove("is-wait"); ui.anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-lamp", ease: "ease-out" }); });
          /* the clock rolled the head at "turn"; without it the head takes its words here */
          if (!head || !t || head.textContent === t) return;
          if (ui.swapText) ui.swapText(head, SG.esc(t), {}); else head.textContent = t;
        };
        /* rules 21, 53 and 60 (r6pre): kit-ui's collapse fades the team block in place over one tick (--dur-tick, 200 ms) and
           starts closing its box and the tally's gap at one lamp (--dur-lamp, 120 ms), during the fade's tail, over --dur-2
           on ease-out with a soft bottom edge (--mask-bar), so the list below glides instead of jumping, no glyph is cut, and
           the card has its final height by about 340 ms and holds it through the lamps and the head */
        root.querySelectorAll("[data-count-tally] [data-leave]").forEach((el) => {
          if (ui.collapse) ui.collapse(el, { fade: "dur-tick", at: "dur-lamp", close: "dur-2", soft: true, remove: true }); else el.remove();
        });
        /* rule 47: the teal dot leaves as the head turns (with the old words, over the roll's first half), so no frame shows
           it beside "Passed Senate 27-6"; the brass check arrives with the head at "head" */
        const dotOut = () => {
          const ico = res && res.querySelector(".count-res-ico");
          if (!ico || !res.hasAttribute("data-ico-final") || ico.hasAttribute("data-out")) return;
          ico.setAttribute("data-out", "");
          const half = (+ui.motion("dur-1") || 0) / 2;
          const out = ui.anim(ico, [{ opacity: 1 }, { opacity: 0 }], { dur: half, ease: "ease-out", fill: "forwards" });
          /* r4w2: the brass check rises over the roll's second half, so it is in full with the head at 900 ms, not after it */
          const swap = () => {
            if (!res.hasAttribute("data-ico-final")) return;
            res.removeAttribute("data-ico-final");
            res.classList.remove("is-live");
            ico.innerHTML = ui.icon("check");
            if (out && out.cancel) out.cancel();
            ui.anim(ico, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], { dur: half, ease: "ease-out" });
          };
          if (out && out.finished) out.finished.then(swap, swap); else swap();
        };
        if (!rc || !ui.rollCallPlay) { flip(); return null; }
        const on = (e) => {
          const ph = e && e.detail && e.detail.phase;
          if (ph === "turn") dotOut();
          else if (ph === "head") flip();
          else if (ph === "done") { rc.removeEventListener("sg:rollcall", on); flip(); }
        };
        rc.addEventListener("sg:rollcall", on);
        /* rule 36: one clock; it rolls the status line to "Passed Senate 27-6" at "turn" so it reads at "head" (900 ms) */
        const final = head && head.getAttribute("data-final");
        ui.rollCallPlay(rc, final ? { head: { el: head, text: final } } : {});
        return String(rc.getAttribute("data-rc") || "").split("|")[0] || null;
      };

      const repaintDetail = () => {
        const r = rowOf(st.open);
        if (!r) return;
        const cur = document.querySelector(".count-detail[data-key]");
        const ta = cur && cur.querySelector("textarea");
        const draft = ta ? ta.value : "";
        if (st.railDetail && railOn()) SG.shell.rail(ui.countDetail(M, r, { tab: st.tab, rail: true }));
        else if (cur) cur.outerHTML = ui.countDetail(M, r, { tab: st.tab });
        const n = document.querySelector(".count-detail[data-key] textarea");
        if (n && draft) n.value = draft;
      };

      const refresh = (o = {}) => {
        if (gone) return;
        const active = document.activeElement;
        const focusedMark = active?.matches('[data-act="count-set"]') ? active : null;
        const detail = focusedMark?.closest(".count-detail");
        M = L.model(bill, ch, session) || M;
        watch();
        const N = sigs(), O = S || {};
        S = N;
        const landed = !st.voted && !!M.res;
        st.voted = !!M.res;
        if (N.head !== O.head) { const el = $("[data-count-head]"); if (el) el.innerHTML = ui.countHead(M); }
        if (N.tally !== O.tally || landed) {
          const el = $("[data-count-tally]");
          if (el) {
            const play = landed && st.tab === "floor";
            const band = $("[data-count-band]");
            if (band && (play || slate())) { band.classList.add("count-band-card"); band.classList.remove("count-band-plain"); }
            el.innerHTML = tallyHtml({ animate: play });
            if (play) {
              /* rule 13: the list, the cards and the side state the result, so they keep their pre-vote state until the head beat */
              const vid = playVote();
              if (vid && ui.landingHeld && ui.afterLanding && ui.landingHeld(vid)) {
                st.hold = vid;
                offs.push(ui.afterLanding(vid, "head", () => { if (st.hold !== vid) return; st.hold = null; refresh({ quiet: true, settle: true }); }));
              }
            } else if (!o.quiet) bump(el.querySelector(".count-n"));
          }
        }
        if (st.hold) { S = { ...N, delta: O.delta, cards: O.cards, rows: O.rows, groups: O.groups, side: O.side, detail: O.detail }; syncMemberRows(); return; }
        if (N.delta !== O.delta) $("[data-count-delta]").innerHTML = N.delta;
        if (N.cards !== O.cards) { const el = $("[data-count-cards]"); if (el) el.innerHTML = cards(); }
        const list = $("[data-count-list]");
        const changed = [...N.rows.keys()].filter((k) => O.rows && O.rows.get(k) !== N.rows.get(k));
        if (list && (N.groups !== O.groups || changed.length)) {
          const skip = new Set(changed);
          /* the head beat regroups the list by the vote ("Not asked 21" to "Voted yes 27"): rule 64 (OWN-O40), the groups
             cross in place, the old fading as the new come in, with no empty frame under the toggles, and the box takes its
             new height with them, so it is final about 160 ms after the head (by about 1,100 ms); scrolled into the list,
             they cross the same way and keepPlace holds the reader's row */
          const swapIn = ui.swapLine || ui.swapText;
          const sc = o.settle && swapIn ? scroller() : null;
          if (N.groups !== O.groups && sc && sc.scrollTop <= 2) swapIn(list, ui.countList(M, st), { overlap: true, dur: "dur-1" });
          else if (N.groups !== O.groups && sc) {
            /* scrolled into the list, the groups cross in place too (no cut under the reader): keepPlace holds the reader's
               row, and the old layer moves down by what the page scrolls, so the rows the reader saw fade where they stood */
            keepPlace(() => swapIn(list, ui.countList(M, st), { overlap: true, dur: "dur-1" }), skip, (dy) => {
              const g = dy ? list.querySelector(':scope > [data-roll-layer="out"]') : null;
              if (g) g.style.top = `${dy}px`;
            });
          } else if (N.groups !== O.groups) keepPlace(() => { list.innerHTML = ui.countList(M, st); }, skip);
          else {
            keepPlace(() => changed.forEach((k) => {
              const li = list.querySelector(`.count-row[data-key="${q(k)}"]`), r = rowOf(k);
              if (!li || !r) return;
              const html = ui.countRow(M, r, { tab: st.tab });
              if (!(o.mark === k && patchRow(li, html))) li.outerHTML = html;
            }), skip);
            /* OWN-O30: a pinned row keeps its place, but each group head counts the marks as they are now ("Unmarked 21"
               the moment the hero says 21), rolled in place */
            const tmp = document.createElement("div");
            tmp.innerHTML = ui.countList(M, st);
            tmp.querySelectorAll(".count-group[data-group]").forEach((g) => {
              const cur = list.querySelector(`.count-group[data-group="${q(g.getAttribute("data-group"))}"] .count-group-n`), n = g.querySelector(".count-group-n");
              if (cur && n && cur.textContent !== n.textContent) { if (ui.swapText) ui.swapText(cur, n.innerHTML); else cur.textContent = n.textContent; }
            });
          }
          if (!landed && !o.settle) changed.forEach((k) => land(k, o.mark === k));
        }
        if (N.side !== O.side) side();
        if (N.notes !== O.notes) { const el = $("[data-count-notes]"); if (el) el.innerHTML = ui.countNotes(M); }
        if (N.notes !== O.notes || N.jump !== O.jump || N.cards !== O.cards) { const el = $("[data-count-jump-bar]"); if (el) el.innerHTML = jumpBar(); }
        if (N.detail !== O.detail) repaintDetail();
        if (N.tally !== O.tally || N.head !== O.head || changed.length) paintSheet();
        syncMemberRows();
        if (focusedMark && !focusedMark.isConnected) {
          const region = detail ? document.querySelector(".count-detail") : root;
          region?.querySelector(`[data-act="count-set"][data-key="${q(focusedMark.dataset.key)}"][data-val="${q(focusedMark.dataset.val)}"]`)?.focus({ preventScroll: true });
        }
      };

      /* ---------- actions ---------- */
      const mark = (key, pos, how) => {
        const r = rowOf(key);
        if (!r || r.vacant || L.readOnly(M)) return;
        const previous = M.marks[st.tab].get(key);
        const cur = previous?.pos || null;
        const provisional = M.mode === "whip" && previous?.how === "seed";
        const next = how === "cycle" ? L.next(cur) : pos === cur && !provisional ? null : pos;
        st.pins = st.pins || new Map();
        if (!st.pins.has(key)) st.pins.set(key, cur || "none");
        L.setMark(M, key, st.tab, next);
        haptic("selection");
        refresh({ mark: key, quiet: false });
      };
      const openDetail = (key, from) => {
        const r = rowOf(key);
        if (!r || r.vacant) return;
        st.open = key;
        syncMemberRows();
        if (railOn()) { st.railDetail = true; SG.shell.rail(ui.countDetail(M, r, { tab: st.tab, rail: true })); S = sigs(); return; }
        st.railDetail = false;
        ui.sheet(ui.countDetail(M, r, { tab: st.tab }), { label: L.nameOf(r.m), title: width() >= bp.desk ? "Member on this count" : "", as: width() >= bp.desk ? "dialog" : "sheet", from,
          onClose: () => { if (st.open === key && !st.railDetail) { st.open = null; syncMemberRows(); } } });
        S = sigs();
      };
      const closeDetail = () => { st.open = null; st.railDetail = false; syncMemberRows(); side(); S = sigs(); };
      const assign = (key, id, from) => {
        const r = rowOf(key);
        if (!r || r.vacant) return;
        const h = L.holder(M, r);
        if (h && h.teammate && h.teammate.id === id) return;
        const prev = L.assign(M, r, id);
        refresh({ quiet: true });
        if (M.mode === "whip") { const t = M.mate(id); ui.toast(`${t && M.me && t.id === M.me.id ? "You hold" : `${t ? t.name : "A teammate"} holds`} ${L.nameOf(r.m)}`, { from, undo: () => { L.restoreAssign(M, r, prev); } }); return; }
        const t = M.mate(id);
        const you = t && M.me && t.id === M.me.id;
        ui.toast(`${you ? "You hold" : `${t ? t.name : "A teammate"} holds`} ${L.nameOf(r.m)}`, { from, undo: () => { L.restoreAssign(M, r, prev); refresh({ quiet: true }); } });
      };
      /* the summary of the tab in view: the Committee tab shares the committee's count, never the floor's (W102C) */
      const share = (from) => {
        const tab = st.tab === "committee" && M.comRows.length ? "committee" : "floor";
        const t = L.tally(M, tab);
        const com = M.com && (M.com.short || M.com.name_plain || M.com.name);
        const title = tab === "committee" ? `${M.c.bill} in ${com || `the ${M.c.chamber_name} committee`}` : `${M.c.bill} in the ${M.c.chamber_name}`;
        const need = tab === "committee" ? t.needed : M.needed;
        const text = tab === "floor" && M.res ? `${title}: ${M.res.vote.label}.`
          : `${title}, team count at ${SG.time.clock(SG.clock.now())}: ${t.yes} yes, ${t.maybe} maybe, ${t.no} no, ${t.none} unmarked.${need != null ? ` ${need} needed.` : ""}`;
        L.lastShare = { tab, title, text };
        try { if (SG.native && SG.native.available && typeof SG.native.share === "function") { SG.native.share({ title, text }); return; } } catch (e) { /* fall through */ }
        try { if (navigator.share) { navigator.share({ title, text }).catch(() => {}); return; } } catch (e) { /* fall through */ }
        try { navigator.clipboard.writeText(text).then(() => ui.toast("Summary copied", { from }), () => ui.toast("Copy is blocked here", { from })); } catch (e) { ui.toast("Copy is blocked here", { from }); }
      };
      /* rule 59 (OWN-O26): on a desktop "Votes needed" hangs from its chip (kit-ui's popover places it under the chip, never
         over it or the card title); from the More menu, which closes first, it hangs from the same chip. Phone: a sheet */
      const openRule = (from) => {
        const chip = from && from.isConnected && from.matches && from.matches(".count-need") ? from : document.querySelector("#view .count-need");
        if (width() >= bp.desk && ui.popover && chip) { ui.popover(chip, ui.countRule(M), { label: "Votes needed", align: "start" }); return; }
        ui.sheet(ui.countRule(M), { title: "Votes needed", as: width() >= bp.desk ? "dialog" : "sheet", from });
      };
      const openMore = (from) => {
        ui.popover(from, `<div class="count count-menu" role="menu">` +
          `<button type="button" role="menuitem" data-act="count-share" data-ui>${ui.icon("share")}<span>Share summary</span></button>` +
          `<button type="button" role="menuitem" data-act="count-rule" data-ui>${ui.icon("count")}<span>Votes needed</span></button>` +
          `<button type="button" role="menuitem" data-act="count-print" data-ui>${ui.icon("report")}<span>Print whip sheet</span></button></div>`);
      };
      const start = (from) => {
        const box = root.querySelector("[data-count-carry]");
        if (M.mode === "whip") {
          const b = from && from.closest ? from.closest("button") : null;
          if (b) b.disabled = true;
          L.start(M, !!(box && box.checked)).then((t) => {
            if (b) b.disabled = false;
            if (!t || gone || !SG.whip.active()) return;
            haptic("selection");
            paintAll();
            ui.toast("Count started", { from, near: root.querySelector(".count-arc, .count-top, .count") || root });
          });
          return;
        }
        L.start(M, !!(box && box.checked));
        haptic("selection");
        refresh({});
        /* rule 50: the toast sits clear of the count it started (kit places it and keeps root in view above it) */
        ui.toast("Count started", { from, near: root.querySelector(".count-arc, .count-top, .count") || root });
      };

      /* the section bar: a tap scrolls its section under the bar; scrolling marks the section in view */
      const reduce = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
      const jumpTo = (k) => {
        const sc = scroller();
        if (k === "top") { if (sc) sc.scrollTo({ top: 0, behavior: reduce() ? "auto" : "smooth" }); return; }
        const el = $(`[data-count-sec="${k}"]`);
        if (el) {
          const heading = el.querySelector("h2") || el;
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
          el.scrollIntoView({ block: "start", behavior: reduce() ? "instant" : "smooth" });
        }
        setAt(k);
      };
      const setAt = (k) => {
        if (st.at === k) return;
        st.at = k;
        root.querySelectorAll(".count-jump-b").forEach((b) => b.setAttribute("aria-current", String(b.dataset.val === k)));
        if (S) S.jump = `${st.at}|${shown()}`;
      };
      let spyRaf = 0;
      const spy = () => {
        if (spyRaf) return;
        spyRaf = requestAnimationFrame(() => {
          spyRaf = 0;
          const bar = $(".count-jump"), notes = $("[data-count-notes]");
          if (!bar || !notes) return;
          const sc = scroller();
          const atEnd = sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 4;
          setAt(atEnd || notes.getBoundingClientRect().top <= bar.getBoundingClientRect().bottom + 48 ? "notes" : "members");
        });
      };
      const spyOn = scroller();
      const spyEl = spyOn === document.scrollingElement ? window : spyOn;
      if (spyEl) { spyEl.addEventListener("scroll", spy, { passive: true }); offs.push(() => spyEl.removeEventListener("scroll", spy)); }

      const onClick = (ev) => {
        const b = ev.target && ev.target.closest ? ev.target.closest("[data-act^='count-']") : null;
        if (!b || !(root.contains(b) || b.closest(".count"))) return;
        const key = b.dataset.key;
        /* an organization viewer opens members, notes and Sources, and changes nothing */
        if (L.readOnly(M) && /^count-(mark|set|assign|note-del|rule-set|start|carry|seed)$/.test(b.dataset.act)) { ev.preventDefault(); return; }
        switch (b.dataset.act) {
          case "count-open": ev.preventDefault(); openDetail(key, b); break;
          case "count-mark": ev.preventDefault(); mark(key, null, "cycle"); break;
          case "count-set": ev.preventDefault(); mark(key, b.dataset.val, "set"); break;
          case "count-assign": ev.preventDefault(); assign(key, b.dataset.val, b); break;
          case "count-note-del": { const r = rowOf(key); if (r) { const p = L.removeNote(M, r, b.dataset.val); if (p && p.then) p.then(() => refresh({ quiet: true })); else refresh({ quiet: true }); } break; }
          case "count-close": closeDetail(); break;
          case "count-jump": ev.preventDefault(); jumpTo(b.dataset.val); break;
          case "count-rule": if (ui.closeLayers && b.closest("[role=menu]")) ui.closeLayers(true); openRule(b); break;
          case "count-more": openMore(b); break;
          case "count-all": { ev.preventDefault(); st.more.add(b.dataset.val); const list = $("[data-count-list]"); if (list) keepControls(() => { list.innerHTML = ui.countList(M, st); }); S = sigs(); syncMemberRows(); break; }
          case "count-rule-set": ev.preventDefault(); SG.emit("seg", { name: "count-rule", value: b.dataset.val, el: b.parentElement }); break;
          case "count-share": if (ui.closeLayers) ui.closeLayers(true); share(b); break;
          case "count-print": ev.preventDefault(); if (ui.closeLayers && b.closest("[role=menu]")) ui.closeLayers(true); paintSheet(); try { window.print(); } catch (e) { /* print unavailable */ } break;
          case "count-seed": {
            void (async () => {
              b.disabled = true;
              if (!M.started) await L.start(M, false);
              if (gone) return;
              refresh({ quiet: true });
              const earlier = L.earlier(M);
              if (!earlier || !M.started) { b.disabled = false; return; }
              const seeded = L.seedEarlier(M, earlier);
              refresh({ quiet: true });
              ui.toast(`Seeded ${seeded.count} provisional marks`, { from: b, src: earlier.vote.src, undo: () => {
                const current = L.model(bill, ch, session);
                if (!current || current.res) return;
                seeded.undo(current);
                if (!gone) refresh({ quiet: true });
              } });
            })();
            break;
          }
          case "count-start": start(b); break;
          case "count-carry": L.carry(M); refresh({}); ui.toast("Marks copied from committee", { from: b, near: root.querySelector(".count-groups, .count-list") || null }); break;
          default: break;
        }
      };
      const onSubmit = (ev) => {
        const f = ev.target && ev.target.closest ? ev.target.closest("form[data-count-note]") : null;
        if (!f) return;
        ev.preventDefault();
        if (L.readOnly(M)) return;
        const r = rowOf(f.dataset.key), ta = f.querySelector("textarea");
        const text = ta ? ta.value.trim() : "";
        if (!r || !text) return;
        ta.value = "";
        const n = L.addNote(M, r, text, st.tab);
        if (n && typeof n.then === "function") {
          /* on the Whip the note is the team's once the Whip has it; a refused note goes back in the box */
          n.then((saved) => {
            if (gone) return;
            if (!saved) { if (ta.isConnected && !ta.value) ta.value = text; return; }
            refresh({ quiet: true });
            haptic("selection");
            ui.toast(`Note saved on ${L.nameOf(r.m)}`, { from: f, undo: () => { L.removeNote(M, r, saved.id); } });
          });
          return;
        }
        refresh({ quiet: true });
        haptic("selection");
        /* the note shows in the sheet, on the member's row and in Notes; the toast says where it lives */
        if (n) ui.toast(`Note saved on ${L.nameOf(r.m)}`, { from: f, undo: () => { L.removeNote(M, r, n.id); refresh({ quiet: true }); } });
      };
      /* a catalog count's committee: picking one opens its Committee tab on that roster; None goes back to the floor */
      const onChange = (ev) => {
        const sel = ev.target && ev.target.closest ? ev.target.closest("select[data-count-com]") : null;
        if (!sel || !root.contains(sel) || L.readOnly(M)) return;
        L.setCom(M, sel.value);
        M = L.model(bill, ch, session) || M;
        st.pins = null;
        st.tab = sel.value && M.comRows.length ? "committee" : "floor";
        keepTab();
        paintAll();
        root.querySelector("select[data-count-com]")?.focus({ preventScroll: true });
      };
      root.addEventListener("change", onChange);
      offs.push(() => root.removeEventListener("change", onChange));
      /* the member list and the bar's count, after a filter or the search */
      function paintList() {
        const list = $("[data-count-list]"); if (list) keepControls(() => { list.innerHTML = ui.countList(M, st); });
        const bar = $("[data-count-jump-bar]"), jb = jumpBar();
        if (bar && bar.innerHTML !== jb) bar.innerHTML = jb;
        S = sigs(); syncMemberRows();
      }
      /* W107B: the phone's folded search. The button opens the field and gives it the focus; pressed again, or left empty,
         the field folds back and an entered name is cleared with it */
      const setFinding = (on, o = {}) => {
        const wrap = $("[data-count-jw]"), btn = $("[data-count-find-t]"), inp = $("[data-count-q]");
        st.finding = !!on;
        if (wrap) wrap.classList.toggle("is-finding", st.finding || !!st.q);
        if (btn && btn.getAttribute("aria-expanded") !== String(st.finding || !!st.q)) btn.setAttribute("aria-expanded", String(st.finding || !!st.q));
        if (on && inp) inp.focus({ preventScroll: true });
        else if (o.focus && btn) btn.focus({ preventScroll: true });
      };
      let findTap = false;
      /* a press on the button blurs the field first: the fold waits for the click, so one tap closes it and never reopens it.
         A press that ends anywhere else (dragged off, turned into a scroll) lets the fold go */
      const onFindDown = (ev) => { if (ev.target && ev.target.closest && ev.target.closest("[data-count-find-t]")) findTap = true; };
      const onFindUp = (ev) => { if (!(ev.target && ev.target.closest && ev.target.closest("[data-count-find-t]"))) findTap = false; };
      const onFindClick = (ev) => {
        const b = ev.target && ev.target.closest ? ev.target.closest("[data-count-find-t]") : null;
        if (!b || !root.contains(b)) return;
        ev.preventDefault();
        findTap = false;
        const open = b.getAttribute("aria-expanded") === "true";
        if (open && st.q) { const inp = $("[data-count-q]"); if (inp) inp.value = ""; st.q = ""; st.pins = null; paintList(); }
        setFinding(!open, { focus: open });
      };
      const onFindOut = (ev) => {
        const inp = ev.target && ev.target.matches && ev.target.matches("[data-count-q]") ? ev.target : null;
        if (!inp || findTap || inp.value) return;
        setFinding(false);
      };
      root.addEventListener("pointerdown", onFindDown);
      document.addEventListener("pointerup", onFindUp);
      document.addEventListener("pointercancel", onFindUp);
      root.addEventListener("click", onFindClick);
      root.addEventListener("focusout", onFindOut);
      offs.push(() => {
        root.removeEventListener("pointerdown", onFindDown); document.removeEventListener("pointerup", onFindUp); document.removeEventListener("pointercancel", onFindUp);
        root.removeEventListener("click", onFindClick); root.removeEventListener("focusout", onFindOut);
      });
      /* the member search: the list narrows as you type; Enter opens the first match, Escape clears */
      let qT = 0;
      const onInput = (ev) => {
        const inp = ev.target && ev.target.matches && ev.target.matches("[data-count-q]") ? ev.target : null;
        if (!inp || !root.contains(inp)) return;
        clearTimeout(qT);
        qT = setTimeout(() => {
          if (gone) return;
          st.q = inp.value;
          st.pins = null;
          paintList();
          const list = $("[data-count-list]"), bar = $(".count-jump-wrap");
          if (list && bar && st.q && list.getBoundingClientRect().top < bar.getBoundingClientRect().bottom) list.scrollIntoView({ block: "start" });
        }, 60);
      };
      const onQKey = (ev) => {
        const inp = ev.target && ev.target.matches && ev.target.matches("[data-count-q]") ? ev.target : null;
        if (!inp || !root.contains(inp)) return;
        if (ev.key === "Escape" && inp.value) { ev.preventDefault(); inp.value = ""; st.q = ""; paintList(); return; }
        if (ev.key === "Escape" && st.finding) { ev.preventDefault(); setFinding(false, { focus: true }); return; }
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        clearTimeout(qT);
        st.q = inp.value;
        paintList();
        const first = root.querySelector(".count-list .count-row[data-key]:not(.is-vacant)");
        if (first) openDetail(first.dataset.key, inp);
      };
      root.addEventListener("input", onInput);
      root.addEventListener("keydown", onQKey);
      offs.push(() => { clearTimeout(qT); root.removeEventListener("input", onInput); root.removeEventListener("keydown", onQKey); });
      window.addEventListener("beforeprint", paintSheet);
      offs.push(() => window.removeEventListener("beforeprint", paintSheet));
      document.addEventListener("click", onClick);
      document.addEventListener("submit", onSubmit);

      offs.push(SG.on("seg", (e) => {
        if (!e || !e.el) return;
        if (root.contains(e.el) && (e.name === "count-tab" || e.name === "count-filter")) {
          const hadFocus = e.el.contains(document.activeElement);
          st.pins = null;
          if (e.name === "count-tab") {
            st.tab = e.value === "committee" ? "committee" : "floor";
            keepTab();
            paintAll();
          } else {
            st.filter = FILTERS.some(f => f.value === e.value) ? e.value : "all";
            paintList();
          }
          if (hadFocus) root.querySelector(`[data-seg="${e.name}"] [aria-pressed="true"]`)?.focus({ preventScroll: true });
        } else if (e.name === "count-ch" && root.contains(e.el)) {
          /* House | Senate: the same bill on the other floor, in place of this one in the history */
          if (e.value !== M.c.chamber && (e.value === "H" || e.value === "S")) { history.replaceState(history.state, "", L.chamberHref(M, e.value)); SG.render(); }
        } else if (e.name === "count-rule") {
          if (L.readOnly(M)) return;
          L.setRule(M, e.value);
          refresh({});
          const box = e.el.closest(".count-rule");
          if (box) { box.outerHTML = ui.countRule(M); }
        }
      }));
      offs.push(SG.on("tick", (e) => {
        if (e && e.prev != null && e.now < e.prev) { st.pins = null; paintAll(); return; }
        refresh({});
      }));
      offs.push(SG.on("people:team", () => refresh({ quiet: true })));
      /* the Whip: a teammate's change (here or in the Whip app) repaints what changed; losing the Whip draws the page again */
      const WHY = { mark: "That mark did not save", assign: "That change did not save", note: "That note did not save", rule: "That change did not save", start: "This count could not be started", carry: "Marks could not be copied" };
      offs.push(SG.on("whip", (e) => {
        if (!e) return;
        if (e.what === "off" || (e.what === "on" && M.mode !== "whip")) { SG.render(); return; }
        if (e.what === "refused") ui.toast(e.for === "rule" && e.status === 403 ? "Only the count's creator or an admin can change votes needed" : WHY[e.for] || "That change did not save");
        if (e.what === "change" && e.superseded) ui.toast("A teammate marked this member just before you");
        if (M.mode === "whip") refresh({ quiet: true });
      }));

      paintAll();
      return {
        title: `${M.c.bill} ${M.c.chamber_name} count`,
        tab: parentTab,
        cleanup() {
          offs.forEach((f) => { try { if (typeof f === "function") f(); } catch (e) { /* already gone */ } });
          cancelAnimationFrame(spyRaf);
          timers.forEach(clearTimeout);
          document.removeEventListener("click", onClick);
          document.removeEventListener("submit", onSubmit);
          try { SG.shell.rail(null); } catch (e) { /* shell gone */ }
        },
      };
    },
  });
})();
