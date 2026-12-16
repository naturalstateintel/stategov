/* #/bill/:id: one bill on the clock, from any session (W97A): a replay bill ("HB1001") and a bill from another session
   ("2027R:SB2", "2026F:HB1103", "2025R:HB1005") draw the same page, the journey, the rail and the five tabs.
   On the page frame (Tal, Nov 13): the head (name, path, now, Follow, Read the text), the primary actions (Send for review,
   Share with a teammate) and your status (in the rail from 1280) sit above five tabs, each a panel shown in place:
   Overview, Text, Amendments, Hearings and votes, Review. ?tab=text|amendments|votes|review opens one; ?vote= opens votes.
   Title, the status line and one compact media row (live on the floor, a result that landed today, or where the
   bill waits), the head (Follow, Read the text), your status and tags (kept on this device), where it stands, what
   it does (generated, cited), text and versions, hearings, sponsors, history and the roll calls.
   The Text tab shows the text itself on a document canvas, with a version select and Full screen. Read the text opens
   the reader (components/bill.js, the document shell in read mode): a pane on desktop, full screen on the phone, with
   the version select, Show changes, full screen (tool, f, Esc), Outline, Comments and Review. ?text=filed|act opens it;
   &diff=1 shows changes; &full=1 opens it full screen; &markup=1 opens Comments or Review; &line= goes to a printed
   line. The team's count sits with the roll calls (Hearings and votes). ?vote=<id> opens that roll call.
   Review (Tal, Dec 1): one inspector holds every call you make on the bill (status, position, priority, watch lists, tags,
   the note and who sees it, Needs discussion, the team's notes and reviews). It is one node: the rail's first block from
   1280, under the now card below that; the Review jump brings it into view and focuses its heading.
   The signature: when the replay passes a roll call on this bill, the shared roll call (SG.ui.rollCall) lights the
   seats in the clerk's call order with the tallies counting, the moved seats pulse brass, the head turns to the
   result and the day bar and the stop fill (the helper taps once). Reduced motion shows the final state at once. Each tick re-renders only the parts that
   changed and keeps the reader's place. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const can = (k) => (SG.can ? SG.can(k) : true);
  /* a viewer in an organization sends, drafts, lists and sets status on nothing */
  const canWrite = () => { const w = SG.workspace; try { return !(w && w.isOrg() && !w.canWrite()); } catch (e) { return true; } };
  /* ?line=<page>-<line> and ?section=<N> (4 or 4A) open the reader at that printed line or that SECTION heading */
  const lineQ = (q) => (/^\d{1,4}-\d{1,3}$/.test(String(q.line || "")) ? String(q.line) : null);
  const secQ = (q) => (/^\d{1,3}[A-Z]?$/i.test(String(q.section || "")) ? String(q.section) : null);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("bill:", e && e.message); return fallback; }
  };
  const msOf = (at) => SG.time.ms(at);
  /* the replay label is kept current by the shell, so a part never re-renders for it */
  const norm = (h) => String(h || "").replace(/(data-replay-label="plain"[^>]*>)[^<]*</g, "$1<");

  SG.surface("bill", {
    routes: ["/bill/:id"],
    render(route, root) {
      const L = SG.lane && SG.lane.bill;
      const id = String((route.params && route.params.id) || "");
      /* W97A: every bill opens this one page, whatever its session. A replay bill reads the bill lane's model
         (SG.lane.bill.model); a bill from another session ("2027R:SB2", "2026F:HB1103", "2025R:HB1005", from the Bills
         place) reads the same shape from its ArkLeg record through the Bills lane (SG.lane.bills.pageModel). cat is that
         other-session record: its follow and its text are the Bills lane's (bundled, or read live from the platform). */
      const BB = SG.lane && SG.lane.bills;
      /* W106K-A: the reader's mutes saved on the platform (another device's taps) read here once a session */
      if (BB && typeof BB.loadMutes === "function") BB.loadMutes();
      const amendmentLink = () => "";
      const cat = !!(BB && BB.isOther(id));
      let fb = null;
      if (cat) {
        const snapshot = BB.get(id);
        fb = SG.editorialOfficial(snapshot);
        if (!fb || !(BB.shown ? BB.shown(snapshot) : BB.all().includes(snapshot))) {
          if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/bills");
          /* a bill on the organization's live desk draws once the desk is in (components/review-desk.js renders again) */
          const DK = SG.lane && SG.lane.desk;
          if (!fb && DK && DK.pending && DK.pending()) {
            root.innerHTML = `<div class="bill">${ui.empty({ icon: "doc", title: "Loading the bill", body: "Reading your organization's desk." })}</div>`;
            return { title: "Bill", tab: "bills" };
          }
          root.innerHTML = `<div class="bill">${ui.empty({ icon: "doc", title: "Bill not found", body: "Find it in Bills or search.", actions: [{ label: "Bills", href: "#/bills", icon: "doc" }, { label: "Search", href: "#/search", icon: "search" }] })}</div>`;
          return { title: "Bill", tab: "bills" };
        }
      }
      const model = () => (cat ? db(() => BB.pageModel(fb), null) : L ? L.model(id) : null);
      const first = L ? model() : null;
      if (!first) {
        root.innerHTML = `<div class="bill">${ui.empty({ icon: "doc", title: "Bill not found", body: "Open it from Today or search.", actions: [{ label: "Today", href: "#/today", icon: "today" }, { label: "Search", href: "#/search", icon: "search" }] })}</div>`;
        return { title: "Bill", tab: "today" };
      }
      const b0 = first.bill;
      const ref = b0.ref;
      /* the page's name for the bill: its number ("SB2"), the session said in the kicker */
      const label = cat ? fb.id : b0.label;
      const target = cat ? SG.db.editorialTarget(BB.ref(fb), fb) : SG.db.editorialTarget(ref, b0);
      /* the Bills lane's record of this bill: its AI analysis and the review desk (Nov 6) */
      const bb = cat ? fb : BB ? SG.editorialOfficial(BB.get(b0.label)) : null;
      const q = route.query || {};
      /* W106O: the watch list this bill was opened from (a list row's Mark up link, &from=list:<id>). The reader's Back
         and Done marking up return there, and so does the page's own Back. The address is the memory: it stays on the
         bill page for as long as the reader is here, and a link without it has no list behind it */
      const CL = SG.lane && SG.lane.college;
      const fromId = /^list:(.+)$/.exec(String(q.from || ""));
      const fromList = () => { const l = fromId && CL && typeof CL.list === "function" ? db(() => CL.list(fromId[1]), null) : null; return l ? { id: l.id, name: l.name } : null; };
      /* the router reuses the view root, so a text load that lands after this route's cleanup checks gone, not isConnected */
      let gone = false;
      const st = {
        m: first, key: "", played: new Set(), timers: [], io: null, offs: [],
        vote: q.vote ? String(q.vote).replace(/^vote:/, "") : null,
      };

      /* the page frame's tabs (Tal, Nov 13): the head stays above them; each tab is a panel in the page, shown one at a
         time, and ?tab= opens it (a ?vote= link opens Hearings and votes) */
      const TABS = [
        { id: "overview", label: "Overview" }, { id: "text", label: "Text" }, { id: "amendments", label: "Amendments" },
        { id: "votes", label: "Hearings and votes", short: "Votes" }, { id: "review", label: "Review" },
      ].filter((t) => (t.id === "review" ? !!(bb && ui.billsInspector) : can({ amendments: "amendments" }[t.id] || "bills")));
      const tabHref = (k) => `#/bill/${encodeURIComponent(id)}${k === "overview" ? "" : `?tab=${k}`}`;
      let curTab = TABS.some((t) => t.id === q.tab) ? q.tab : st.vote ? "votes" : (q.markup === "1" && !q.text && q.read !== "1" && TABS.some((t) => t.id === "review")) ? "review" : "overview";
      const amN = db(() => L.amendments(first), { n: 0 });
      /* B bill page (Nov 18): one scroll, the briefing direction; the old tabs are a jump bar over the sections */
      const tabsHTML = `<nav class="bl-jump" aria-label="${SG.esc(label)} sections">${TABS.map((t) =>
        `<a href="${SG.esc(tabHref(t.id))}" data-bill-jump="${t.id}"${t.id === curTab ? ' aria-current="true"' : ""}${t.short ? ` aria-label="${SG.esc(t.label)}"` : ""} data-ui>${t.short
          /* a phone shows the short label, so all five tabs fit the strip instead of cutting the fourth mid-word */
          ? `<span class="bl-jump-full">${SG.esc(t.label)}</span><span class="bl-jump-short" aria-hidden="true">${SG.esc(t.short)}</span>` : SG.esc(t.label)}${t.id === "amendments" && amN.n ? ` <span class="bl-jump-n">${SG.esc(amN.n)}</span>` : ""}</a>`).join("")}</nav>`;
      const panel = (k, html) => !TABS.some((t) => t.id === k) ? "" : `<section class="bill-panel" id="bill-panel-${k}" aria-label="${SG.esc(TABS.find((t) => t.id === k).label)}">${html}</section>`;
      root.innerHTML = `<article class="bill" data-bill="${SG.esc(label)}" data-record-ref="${SG.esc(target.ref)}"${cat ? ` data-session="${SG.esc(fb.session)}"` : ""}>` +
        /* rule 44: the page says which bill it is first ("HB1001 · Income tax cut"). B design (Nov 17): the head (what it
           does, the calendar line, Follow and Read the text) and the page's primary actions, Send for review and Share with
           a teammate (components/college.js), sit right under the headline; then the bill's path (components/journey.js
           mounts one element here and updates it in place), the status line and the live card, then your status (in the
           rail from 1280) */
        `<div class="bill-part" data-part="id"></div>` + L.editorial.block(target) + `<div class="bill-part" data-part="head"></div>` +
        /* W30C, pass 2 (Tal, Dec 1): one action row under the head: Follow, Draft amendment and "...", then Send for
           review, the row's one primary, at its end. Share with a teammate waits hidden in the row for "..." (onMore);
           the phone keeps Follow and "...", with Draft amendment under them (bill.css) */
        `<div class="bill-bar"><div class="bill-part" data-part="acts"></div><div class="bill-part" data-part="share"></div>` +
        `${amendmentLink(bb?.key || ref.replace(/^bill:/, ""))}${ui.moreBtn(first.bill.ref, { size: "s" })}<div class="bill-part" data-part="send"></div></div>` +
        `<div class="bill-part" data-part="path"></div><div class="bill-part" data-part="now"></div><div class="bill-part" data-part="track"></div>` +
        tabsHTML +
        panel("overview", `<div class="bill-part" data-part="stage"></div><div class="bill-part" data-part="sum"></div><div class="bill-part" data-part="rec"></div>` +
          /* Bills (Nov 6): the AI analysis, with who it reaches */
          `<div class="bill-part" data-part="ana"></div>` +
          /* F-124: the Arkansas Code sections the bill touches, each a way into every bill that cites it */
          `<div class="bill-part" data-part="codes"></div><div class="bill-part" data-part="stakeholders"></div><div class="bill-part" data-part="spons"></div>`) +
        /* W106F: the outside reviewers' comments sit with the text (ui.billOutside): bill-level ones first */
        panel("text", `<div class="bill-part" data-part="facts"></div><div class="bill-part" data-part="outside"></div>`) +
        panel("amendments", `<div class="bill-part" data-part="am"></div>`) +
        /* the team's count pairs with the roll calls: its section (Start a count, or the count against the vote) sits above them */
        panel("votes", `<div class="bill-part" data-part="hearings"></div><div class="bill-part" data-part="thread"></div><div class="bill-part" data-part="count"></div><div class="bill-part" data-part="votes"></div>`) +
        /* rule 39: from 1024 to 1279 the folded rail sits below the page's own content */
        `<div data-rail-fold></div>` +
        `</article>`;
      const art = root.querySelector(".bill");
      SG.db.readEditorial(SG.db.billEndpoint(target), [target]).then(changed => {
        if (changed && art.isConnected) L.editorial.refresh(target, art.querySelector('[data-part="id"]'));
      });
      const JY = SG.lane && SG.lane.journey;
      const parts = {};
      art.querySelectorAll("[data-part]").forEach((el) => { parts[el.dataset.part] = { el, last: null }; });
      const patch = (name, html, compare) => {
        const p = parts[name];
        if (!p) return false;
        const k = norm(compare != null ? compare : html);
        if (p.last === k) return false;
        p.el.innerHTML = html;
        p.last = k;
        return true;
      };
      /* this bill's next step as the last line of Your status, with the same guard and source as ui.billNext */
      const nextLine = (m) => {
        if (!L || typeof L.nextStep !== "function" || !(m.bill.live || (m.head && m.head.kind === "result"))) return "";
        const n = db(() => L.nextStep(m), null);
        if (!n || !n.text) return "";
        const src = ui.ids(n.src).join(" ");
        return `<li class="sg-prop-row bill-prop bill-rail-nx"><span class="sg-prop-k" data-ui>Next</span><span class="sg-prop-v bill-rail-nx-t"${src ? ` data-src="${SG.esc(src)}"` : " data-ui"}>${SG.esc(ui.nbTime(n.text))}</span></li>`;
      };
      /* the bill's next step for the inspector's Next zone (W105B) */
      const nextOf = (m) => {
        if (!L || typeof L.nextStep !== "function" || !(m.bill.live || (m.head && m.head.kind === "result"))) return null;
        const n = db(() => L.nextStep(m), null);
        return n && n.text ? { text: ui.nbTime(n.text), src: n.src } : null;
      };
      let railLast = null;
      const setRail = (m) => {
        if (!SG.shell || typeof SG.shell.rail !== "function") return;
        /* the rail holds the page's own object (where it stands, the sponsors, the count) and ends with this bill's next step
           (rule 44), not the building's next two hours; folded under the page from 1024 to 1279 */
        /* round 3: the journey under the title carries "Where it stands" and the week's bars, so Sponsors lead the rail */
        /* P2-18: the next step is one line at the foot of Your status, not a card of its own holding three words */
        /* the review inspector (one node, placed by placeInsp) leads the rail; the next step is one line under it */
        const nx = insp ? "" : nextLine(m);
        const own = insp ? `<div class="bill-insp-host" data-insp-host></div>` : ui.billTrack(m, { rail: true });
        const html = own + (insp ? "" : nx ? `<section class="bill-rail-nxs" aria-label="Next step"><ul class="sg-prop-list bill-props">${nx}</ul></section>` : ui.billNext ? ui.billNext(m) : "") +
          (JY && JY.paint ? "" : ui.billStage(m, { rail: true })) + ui.billSponsors(m, { rail: true });
        const k = norm(html);
        if (k === railLast) { placeInsp(); return; }
        railLast = k;
        SG.shell.rail(html);
        placeInsp();
      };
      /* the review inspector: one element for the page's life, so a note you are typing survives every repaint around it */
      const insp = bb && ui.billsInspector ? document.createElement("div") : null;
      if (insp) insp.className = "bill-insp";
      /* beside the column from 1280 (the rail is sticky there), else under the now card */
      const placeInsp = () => {
        if (!insp) return;
        const host = document.querySelector(".sg-rail[data-shell-rail] [data-insp-host]");
        const rail = host && host.closest(".sg-rail");
        const side = !!(rail && !rail.hidden && rail.getClientRects().length && getComputedStyle(rail).position === "sticky");
        const to = side ? host : parts.track && parts.track.el;
        if (!to || insp.parentNode === to) return;
        const a = document.activeElement, had = a && insp.contains(a) ? a.id : "";
        to.appendChild(insp);
        if (had) { const x = insp.querySelector(`#${CSS.escape(had)}`); if (x) { try { x.focus({ preventScroll: true }); } catch (e) { /* gone */ } } }
      };
      const typingIn = (el) => { const a = document.activeElement; return !!(a && el && el.contains(a) && (a.tagName === "TEXTAREA" || a.hasAttribute("data-desk-basis"))); };
      /* pass 2 (Tal, Dec 1): Send for review is the page's primary, so Expert feedback is no block with its own heading
         and button in the inspector. Asking experts is one property row (Experts, + Ask) like Watch lists; answers that
         came in still list under the note, without the heading */
      const expertFeedback = () => {
        const html = typeof ui.feedbackBillBlock === "function" ? ui.feedbackBillBlock(bb) : "";
        if (!html) return { row: "", rest: "" };
        const t = document.createElement("template");
        t.innerHTML = html;
        const sec = t.content.querySelector(".fb-bill");
        const ask = sec && sec.querySelector('[data-fb="ask"]');
        if (!ask) return { row: "", rest: html };
        const name = (ask.textContent || "").trim();
        ask.className = "sg-btn sg-btn--quiet sg-btn--s bi-add";
        ask.setAttribute("aria-label", name);
        ask.setAttribute("title", name);
        ask.innerHTML = `${ui.icon("plus")}<span>Ask</span>`;
        const row = canWrite() ? `<li class="bi-row bi-row--fb"><span class="bi-k" data-ui>Experts</span><span class="bi-v bi-tags">${ask.outerHTML}</span></li>` : "";
        const h = sec.querySelector(":scope > .bill-sec-h");
        if (h) h.remove();
        sec.removeAttribute("aria-labelledby");
        sec.setAttribute("aria-label", "Reviews");
        return { row, rest: sec.children.length ? t.innerHTML : "" };
      };
      const paintInsp = (force) => {
        if (!insp || (!force && typingIn(insp))) return;
        /* the outside reviews, then the experts' answers (they gather outside positions, so they read with the review) */
        const fb = expertFeedback();
        const outside = (can("feedback") && typeof ui.collegeBillBlock === "function" ? ui.collegeBillBlock(bb, { part: "outside" }) : "") + fb.rest;
        insp.innerHTML = ui.billsInspector(bb, { m: st.m, outside, rows: fb.row, next: nextOf(st.m) });
      };

      /* keep the reader's place: anchor on the first row in view, put it back where it was after the patch */
      const scroller = () => document.querySelector("[data-scroll-root]");
      const keepPlace = (fn) => {
        const sc = scroller();
        if (!sc || sc.scrollTop <= 2) { fn(); return; }
        const top = sc.getBoundingClientRect().top;
        const pick = (sel) => [...art.querySelectorAll(sel)].find((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > top + 1; });
        const a = pick('[data-k^="row:"]') || pick("[data-k]");
        if (!a) { fn(); return; }
        const k = a.getAttribute("data-k");
        const before = a.getBoundingClientRect().top;
        fn();
        const b = art.querySelector(`[data-k="${CSS.escape(k)}"]`);
        if (!b) return;
        const d = b.getBoundingClientRect().top - before;
        if (Math.abs(d) > 0.5) sc.scrollTop += d;
      };

      const openIds = () => [...art.querySelectorAll("details.bill-rc[open]")].map((d) => d.dataset.vote).filter(Boolean);
      const paint = (m, o = {}) => {
        const hv = m.head.kind === "result" && m.head.vote ? m.head.vote.id : null;
        let nowHTML, nowCmp;
        if (hv) {
          nowCmp = ui.billNow(m, { quiet: true });
          nowHTML = o.fresh ? ui.billNow(m, { fresh: true, live: o.live }) : st.played.has(hv) ? nowCmp : ui.billNow(m);
          st.played.add(hv);
        } else nowHTML = ui.billNow(m);
        const keep = st.vote ? [st.vote] : [];
        patch("id", ui.billId ? ui.billId(m) : "");
        patch("head", ui.billHead(m, { bar: true }));
        patch("acts", ui.billActs(m, { lean: true }));
        patch("now", nowHTML, nowCmp);
        if (!insp) patch("track", ui.billTrack(m));
        /* everything else that states the result (the stop, the count, the thread, the roll calls, the rail) keeps its
           pre-vote state until the landing's "head" beat, then changes in that beat */
        const rest = () => {
          patch("count", ui.billCount(m, { where: "votes" }));
          patch("stage", ui.billStage(m));
          if (JY && JY.paint) JY.paint(parts.path.el, m);
          patch("sum", ui.billSummary(m) + ui.billFiscalImpacts(m.bill.fiscal_impacts));
          if (ui.billRecord) patch("rec", ui.billRecord(m));
          if (bb && ui.billsAnalysis) patch("ana", ui.billsAnalysis(bb, m));
          /* a bill from another session reads its Code sections and stakeholders from its Bills record */
          if (ui.billCodes) patch("codes", ui.billCodes(cat ? fb : m.bill));
          patch("stakeholders", ui.billStakeholders(cat ? fb : m.bill));
          paintDesk();
          if (patch("facts", ui.billFacts(m, { ver: st.txVer }))) mountText();
          paintOutside();
          patch("hearings", ui.billHearings(m) + (ui.billCommitteeActions ? ui.billCommitteeActions(m) : ""));
          patch("spons", ui.billSponsors(m));
          patch("thread", ui.billThread(m));
          patch("votes", ui.billRollCalls(m, { open: [...new Set([...keep, ...openIds()])] }), ui.billRollCalls(m, { open: keep }));
          setRail(m);
        };
        if (o.fresh) st.pending = rest;
        else { st.pending = null; rest(); }
      };
      /* the college desk's blocks: the primary actions under the head, the amendments tab and the review tab */
      const amNone = () => `<section class="bill-sec"><div class="bill-sec-h"><h2 class="sg-sec" id="bill-am-h" data-ui>Amendments</h2></div>` +
        `<p class="bill-fact-am"${amN.n ? ` data-src="${SG.esc(ui.ids(amN.src).join(" "))}"` : " data-ui"}>${amN.n ? `${amN.n} ${amN.n === 1 ? "amendment" : "amendments"} filed` : "No amendments filed"}</p></section>`;
      const paintDesk = () => {
        const cd = bb && ui.collegeBillBlock ? ui.collegeBillBlock : null;
        /* the college desk draws Send for review and Share with a teammate as one block; the action row takes each on
           its own, Send for review as the row's one primary and Share with a teammate as a quiet peer, both at 32 */
        const t = document.createElement("template");
        t.innerHTML = cd ? cd(bb, { part: "acts" }) : "";
        const one = (sel, kind, icon) => {
          const b = t.content.querySelector(sel);
          if (!b) return "";
          if (kind) { b.classList.remove("sg-btn--primary", "sg-btn--secondary", "sg-btn--quiet"); b.classList.add("sg-btn--" + kind); }
          b.classList.add("sg-btn--s");
          /* Share with a teammate is the row's icon button: its words stay its name and its tooltip */
          if (icon) {
            const l = b.querySelector("span");
            b.classList.add("sg-btn--icon");
            if (l) { l.classList.add("vh"); b.setAttribute("title", l.textContent.trim()); }
          }
          return b.outerHTML;
        };
        patch("send", can("feedback") && (canWrite() || (CL && typeof CL.canAsk === "function" && db(() => CL.canAsk(bb ? bb.key : label), false))) ? one('[data-cd="send"]', "primary") : "");
        patch("share", can("team") ? one('[data-cd="share"]', "quiet", true) : "");
        patch("am", (cd && cd(bb, { part: "amend" })) || amNone());
      };
      /* W106F: the outside reviewers' comments on this bill (review links), read from the feedback lane */
      const paintOutside = () => {
        if (typeof ui.billOutside !== "function") return;
        patch("outside", db(() => ui.billOutside(st.m, { key: (bb && BB ? BB.ref(bb) : ref), base: `#/bill/${encodeURIComponent(id)}` }), ""));
      };
      const settle = () => { const fn = st.pending; st.pending = null; if (fn) keepPlace(fn); };

      /* the signature: the shared roll call lands in the hero band, then the head, the day bar and the stop */
      const sign = (m, v) => {
        const now = parts.now.el;
        const head = now.querySelector("[data-head]");
        const arc = now.querySelector(".bill-now-arc > *");
        const final = head ? head.getAttribute("data-final") : "";
        const dek = now.querySelector(".bill-hero-m[data-wait]");
        /* the motion line names the result, so it fades in with the new head, never while the old head still shows */
        const showDek = () => {
          if (!dek || !dek.hasAttribute("data-wait")) return;
          dek.removeAttribute("data-wait");
          ui.anim(dek, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-1", ease: "ease-out" });
        };
        /* the room frame turns with the head: the board before the vote gives way to the board that shows it. Rule 64: the
           9:17 board is built and decoded at the landing's start (SG.ui.primeFrame), so the turn starts on time with no
           black band; it comes in over the old frame under a feathered edge (SG.ui.turnFrame), no hard edge across glyphs */
        const nextFrame = (() => {
          if (!L.heroPhoto) return null;
          const tmp = document.createElement("div");
          tmp.innerHTML = L.heroPhoto(v);
          return tmp.firstElementChild;
        })();
        if (nextFrame && ui.primeFrame) ui.primeFrame(nextFrame);
        const swapFrame = () => {
          const box = now.querySelector("[data-frame]");
          if (!box || box.hasAttribute("data-swapped")) return;
          box.setAttribute("data-swapped", "");
          const next = nextFrame;
          const old = box.querySelector(".sg-still");
          if (!next || (old && old.outerHTML === next.outerHTML)) return;
          if (ui.turnFrame) { ui.turnFrame(old, next, { box }); return; }
          box.insertBefore(next, old ? old.nextSibling : null);
          if (old) old.remove();
        };
        /* what only the pre-vote state says (the expectation's basis) leaves in the head beat, in place (rule 64) */
        const dropHeld = () => now.querySelectorAll("[data-hold]").forEach((el) => {
          if (ui.leave) ui.leave(el, { dur: "dur-2", remove: true }); else el.remove();
        });
        const kick = now.querySelector("[data-kick][data-final-k]");
        const kickTo = kick ? kick.getAttribute("data-final-k") : null;
        if (kick) kick.removeAttribute("data-final-k");
        /* rule 64: the stops that change at the head beat (the column and the rail) swap in place. Each is read before the
           patch; after it, the new row takes its old words back and crosses to the new (SG.ui.swapLine, only the changed
           parts move), and the dot turns its fill over the same tick, so no row blanks */
        const stopKey = (el) => `${el.closest(".bill-rail-stage") ? "rail" : "col"}:${el.getAttribute("data-stage")}`;
        const readStops = () => {
          const was = new Map();
          document.querySelectorAll(".bill-stop[data-stage]").forEach((el) => {
            if (!el.getClientRects().length) return;
            const dot = el.querySelector(".bill-stop-dot");
            const cs = dot ? getComputedStyle(dot) : null;
            was.set(stopKey(el), { html: el.innerHTML, state: el.getAttribute("data-state"), bg: cs && cs.backgroundColor, ring: cs && cs.boxShadow });
          });
          return was;
        };
        const swapStops = (was) => document.querySelectorAll(".bill-stop[data-stage]").forEach((el) => {
          if (!el.getClientRects().length) return;
          const w = was.get(stopKey(el));
          if (!w) {
            ui.anim(el, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-tick", ease: "ease-out", fill: "backwards" });
            return;
          }
          const dot = el.querySelector(".bill-stop-dot");
          if (dot && w.state !== el.getAttribute("data-state")) {
            const cs = getComputedStyle(dot);
            ui.anim(dot, [{ backgroundColor: w.bg, boxShadow: w.ring }, { backgroundColor: cs.backgroundColor, boxShadow: cs.boxShadow }], { dur: "dur-tick", ease: "ease-out", fill: "backwards" });
          }
          if (w.html === el.innerHTML) return;
          const html = el.innerHTML;
          el.innerHTML = w.html;
          if (ui.swapLine) ui.swapLine(el, html); else el.innerHTML = html;
        });
        /* rule 36: everything that says the result follows the clock's "head" beat (the head itself is readable then) */
        const flip = () => {
          const due = !!st.pending;
          const was = due ? readStops() : null;
          settle();
          if (was) swapStops(was);
          swapFrame();
          dropHeld();
          showDek();
        };
        /* no clock to roll them: the head and kicker take their words now */
        const turnNow = () => {
          /* the clock already rolled them at "turn": the same words never roll twice (compared as text, since the
             browser rewrites the markup it was given) */
          const kickText = kickTo != null ? (() => { const t = document.createElement("div"); t.innerHTML = kickTo; return t.textContent; })() : null;
          if (kick && kickTo != null && kick.textContent !== kickText) { if (ui.swapText) ui.swapText(kick, kickTo, { src: v.src }); else kick.innerHTML = kickTo; }
          if (head && final && head.textContent !== final) { if (ui.swapText) ui.swapText(head, SG.esc(final), { src: m.head.src }); else head.textContent = final; }
        };
        /* the shared bars hold Wednesday unlit until the roll call's "day" beat and fill it brass */
        const fillDay = () => { settle(); };
        const leave = () => now.querySelectorAll("[data-leave]").forEach((el) => {
          /* rule 53 (round 5): Watch live keeps its box, so the vote panel has its final size from 0 ms and nothing around the
             lamps moves; the empty slot is hidden from touch and assistive tech. Rule 64: it leaves in place on the shared
             LEAVE curve over dur-3 (held, then gone; an ease-out fade read as about 100 ms, and dur-2 on LEAVE read as
             about 130 ms in fix-r6/g-record/motion/bill-vote-lands-dense@390, +177 to +310) */
          el.style.pointerEvents = "none";
          el.setAttribute("aria-hidden", "true");
          el.querySelectorAll("a, button").forEach((x) => x.setAttribute("tabindex", "-1"));
          if (ui.leave) ui.leave(el, { dur: "dur-3" }); else el.style.visibility = "hidden";
        });
        leave();
        /* rule 53: the lead (kicker and head) keeps its height through the swap at "turn", so the panel under it does not
           shift 2 to 3 px when "Live" becomes "Senate vote 9:17 AM" */
        const lead = head && head.closest(".bill-lead");
        if (lead) lead.style.height = `${lead.getBoundingClientRect().height}px`;
        /* the shared roll call plays at the crossing (as on Today and Count) on the one clock: lamps in call order with the
           tallies counting, the brass pulse; the clock rolls the head and the kicker at "turn" (740 ms) so they read at
           "head" (900 ms); the rail, the stops, the room still follow "head"; the day bar lands at "day" */
        const rc = arc && (arc.matches(".sg-rc") ? arc : arc.querySelector(".sg-rc"));
        if (!arc || !ui.rollCallPlay || (rc && rc.hasAttribute("data-rc-played"))) { turnNow(); flip(); fillDay(); return; }
        const onEv = (e) => {
          const ph = e && e.detail && e.detail.phase;
          if (ph === "head") flip();
          else if (ph === "day") fillDay();
          else if (ph === "done") { now.removeEventListener("sg:rollcall", onEv); turnNow(); flip(); }
        };
        now.addEventListener("sg:rollcall", onEv);
        ui.rollCallPlay(arc, {
          head: head && final ? { el: head, text: final, src: m.head.src } : undefined,
          kicker: kick && kickTo != null ? { el: kick, html: kickTo, src: v.src } : undefined,
        });
      };

      const onTick = (e) => {
        const m = model();
        if (!m) return;
        const key = L.stateKey(m);
        if (key === st.key) return;
        st.key = key;
        /* the floor line the page showed until now: the landing keeps saying it until the head beat */
        const wasLive = st.m && st.m.bill && st.m.bill.live ? st.m.bill.live : null;
        st.m = m;
        const v = m.head.kind === "result" ? m.head.vote : null;
        const crossing = !!(v && e && e.prev != null && e.now != null && !st.played.has(v.id) &&
          msOf(e.prev) < msOf(v.at) && msOf(v.at) <= msOf(e.now));
        keepPlace(() => paint(m, { fresh: crossing, live: wasLive }));
        if (crossing) sign(m, v);
      };
      const refresh = () => { st.key = ""; onTick(null); };

      /* Follow changes in place, so the open popover keeps its anchor and focus can return to it */
      const onFollows = (e) => {
        if (!e || db(() => SG.db.ref(e.ref), e.ref) !== ref) return;
        /* a bill from another session: the "..." menu's follow shows on the page's Follow */
        if (cat) { refresh(); return; }
        const lvl = db(() => SG.db.followLevel(ref), null) || "Off";
        const on = L.followOn(lvl);
        /* W105B: the head's Track button (a one-tap switch) and the rail's Track zone follow the change */
        art.querySelectorAll('[data-bill-act="follow"]').forEach((btn) => { btn.outerHTML = L.trackBtn(st.m, on); });
        if (insp) paintInsp();
        document.querySelectorAll(".bill-follow[data-follow]").forEach((f) => {
          if (f.getAttribute("data-follow") !== ref) return;
          const hint = f.querySelector(".bill-follow-hint");
          const wantHint = L.followHint(lvl);
          if (hint && hint.textContent !== wantHint) hint.textContent = wantHint;
          f.querySelectorAll(".sg-seg > button[data-val]").forEach((b) => {
            const want = String(b.getAttribute("data-val") === lvl);
            if (b.getAttribute("aria-pressed") !== want) b.setAttribute("aria-pressed", want);
          });
        });
        parts.head.last = norm(ui.billHead(st.m, { level: lvl, bar: true }));
        parts.acts.last = norm(ui.billActs(st.m, { level: lvl, lean: true }));
      };
      /* SG.actions.count emits "count" when a count starts and "count-undo" when its toast's Undo runs */
      const onAction = (e) => { if (e && (e.act === "count" || e.act === "count-undo")) refresh(); };

      /* ---------- the reader: the bill's text in the app, with your markup (L.readerHost) ---------- */
      /* a bill from another session: the reader checks the version on show has its text (checkReaderVersion, below) */
      let reader = null;
      const readerModel = () => { if (cat && reader && reader.el()) scheduleVersionCheck(); return st.m; };
      reader = L.readerHost({ m: readerModel, bb, anchor: art, label, origin: fromList,
        onClose: cat ? () => {
          openSeq += 1; findBound = false; refreshFind = null; lastFailedKey = null; deepHold = false;
          /* the Text tab shows (and reads, if need be) its own version once the reader is gone */
          setTimeout(() => setTextVer(st.txVer), 0);
        } : undefined });
      const openReader = (key, from, o = {}) => (cat ? openText(from, { ...o, ver: key }) : reader.open(key, from, o));
      /* the Text tab's canvas (L.inlineText): mounted once; when the facts block repaints, the same node moves into it */
      const mkKey = () => (bb && BB ? BB.ref(bb) : ref);
      const mountText = () => {
        const slot = parts.facts && parts.facts.el.querySelector("[data-bill-tx]");
        if (!slot) return;
        if (st.tx && st.txHost) { if (slot !== st.txHost) slot.replaceWith(st.txHost); return; }
        st.txHost = slot;
        st.tx = db(() => L.inlineText(slot, {
          m: () => st.m, ver: st.txVer, key: mkKey(), label: `${label} text`,
          onThread: (tid) => openReader(st.tx ? st.tx.ver() : null, null, { thread: tid }),
        }), null);
        if (st.tx) st.txVer = st.tx.ver();
      };
      const setTextVer = (v, force) => {
        if (!st.tx) return;
        st.txVer = st.tx.set(v);
        const full = parts.facts.el.querySelector(".bill-tx-full");
        if (full) full.setAttribute("data-ver", st.txVer || "");
        /* a bill from another session reads the version's text when it is first shown; a pick asks again after a failure */
        if (cat) { const pv = L.pickVersion(st.m, st.txVer); if (pv && !pv.text) hydrate(pv.doc_id, force); }
      };
      const onVerChange = (e) => {
        const sel = e.target && e.target.closest ? e.target.closest("[data-bill-ver]") : null;
        if (sel && art.contains(sel)) setTextVer(sel.value, true);
      };
      let txLast = L.readerKey(st.m);
      const onReaderTick = () => {
        reader.tick();
        const k = L.readerKey(st.m);
        if (k !== txLast) { txLast = k; setTextVer(st.txVer); }
      };

      /* ---------- the text of a bill from another session (W97A, from the Bills lane's own page) ----------
         Its versions come from the record: bundled (app/data/billtext) or listed live by the platform
         (SG.lane.bills.probeLiveVersions). A version's text is read when it is first shown, in the Text tab or the reader,
         and the page repaints in place when it lands. A version the platform no longer has (404) leaves the list and the
         next readable one loads; a failed read (5xx) waits until the version is picked again. */
      let verCheckQueued = false;
      let findQuery = "";
      let findBound = false;
      let refreshFind = null;
      let lastReaderVer = null;
      let lastFailedKey = null;
      let openSeq = 0;
      /* while the reader is open, or a ?text= link is opening it, the Text tab reads nothing on its own: only the version
         the reader shows is fetched, and the tab's version follows when the reader closes */
      let deepHold = !!(q.text || q.read === "1");
      const tabLoading = new Set();
      const rdLoading = new Set();
      const textOf = (doc) => { const t = window.__BILLTEXT__ && window.__BILLTEXT__[fb.key]; return !!(t && t.versions && t.versions[doc]); };
      /* the record changed under the page (versions listed, a text landed, a version dropped): repaint in place */
      const catRefresh = () => {
        if (!cat || gone || !art.isConnected) return;
        keepPlace(refresh);
        setTextVer(st.txVer);
      };
      const hydrate = (key, force) => {
        if (!cat || gone || !art.isConnected || !BB.hasText(fb) || deepHold || (reader && reader.el())) return;
        if (BB.isBundled(fb)) {
          if ((window.__BILLTEXT__ || {})[fb.key] || tabLoading.has("latest") || (!force && BB.textFailed(fb))) return;
          tabLoading.add("latest");
          BB.loadText(fb).then(() => { tabLoading.delete("latest"); catRefresh(); });
          return;
        }
        const v = BB.resolveLiveVersion(fb, key);
        if (!v || textOf(v.doc_id) || tabLoading.has(v.doc_id) || (!force && BB.textFailed(fb, v.doc_id))) return;
        tabLoading.add(v.doc_id);
        BB.loadText(fb, v.doc_id).then((ok) => {
          tabLoading.delete(v.doc_id);
          if (gone || !art.isConnected) return;
          catRefresh();
          if (!ok && !BB.resolveLiveVersion(fb, v.doc_id) && BB.hasText(fb)) hydrate();
        });
      };
      const checkReaderVersion = () => {
        verCheckQueued = false;
        if (gone || !art.isConnected || !reader.el()) return;
        const wantKey = reader.key();
        if (wantKey !== lastReaderVer) {
          lastReaderVer = wantKey;
          /* a version picked in the reader outranks an earlier open still on its way */
          openSeq += 1;
          /* picking a version again retries one that failed */
          lastFailedKey = null;
          if (typeof refreshFind === "function") refreshFind();
        }
        const ver = BB.resolveLiveVersion(fb, wantKey);
        if (!ver) return;
        if (textOf(ver.doc_id) || rdLoading.has(ver.doc_id) || lastFailedKey === wantKey) return;
        const waitTitle = reader.el().querySelector(".bill-rd-wait-t");
        if (waitTitle) waitTitle.textContent = "Loading text";
        rdLoading.add(ver.doc_id);
        BB.loadText(fb, ver.doc_id).then((ok) => {
          rdLoading.delete(ver.doc_id);
          if (gone || !art.isConnected || !reader.el()) return;
          if (!ok) {
            /* a 404 took the version off the list: the select updates, or the reader closes when none is left */
            if (!BB.resolveLiveVersion(fb, ver.doc_id)) {
              catRefresh();
              if (!BB.hasText(fb)) {
                reader.close();
                if (ui.toast) ui.toast("Text unavailable");
              } else {
                reader.tick();
                if (typeof refreshFind === "function") refreshFind();
                if (ui.toast) ui.toast("That version's text is unavailable.");
              }
              return;
            }
            /* a failed read (a 503): wait on this version until it is picked again */
            if (reader.key() === wantKey) {
              lastFailedKey = wantKey;
              const wt = reader.el().querySelector(".bill-rd-wait-t");
              if (wt) wt.textContent = "Text unavailable";
            }
            if (ui.toast) ui.toast("The text did not load. Try again, or open the PDF.");
            return;
          }
          if (reader.key() === wantKey) {
            reader.draw({ top: true, force: true });
            if (typeof refreshFind === "function") refreshFind();
          }
          setTextVer(st.txVer);
        });
      };
      const scheduleVersionCheck = () => {
        if (verCheckQueued) return;
        verCheckQueued = true;
        queueMicrotask(checkReaderVersion);
      };
      const attachReaderFind = (rd) => {
        const sh = rd && rd.shell && rd.shell();
        if (!sh || findBound) return;
        findBound = true;
        sh.panel.register({
          id: "find",
          label: "Find",
          icon: "search",
          render(body) {
            body.innerHTML =
              `<div data-bill-find>` +
              `<input type="search" class="sg-input" data-bill-find-in aria-label="Find in bill text" placeholder="Find in bill text" value="${SG.esc(findQuery)}" autocomplete="off" spellcheck="false">` +
              `<p class="doc-empty" data-bill-find-count data-ui hidden></p>` +
              `<ol class="bill-rd-toc-l bill-rd-toc-l--panel" data-bill-find-list></ol>` +
              `</div>`;
            const inp = body.querySelector("[data-bill-find-in]");
            const countEl = body.querySelector("[data-bill-find-count]");
            const listEl = body.querySelector("[data-bill-find-list]");
            const runFind = () => {
              if (!inp.isConnected) return;
              findQuery = inp.value;
              const q = findQuery.trim().toLowerCase();
              const cv = sh.canvas;
              const m = BB.textModel(fb);
              const v = m && L ? L.pickVersion(m, rd.key()) : null;
              const vsrc = v && v.src && v.src.length ? v.src : [fb.src];
              const srcIds = ui.ids(vsrc).join(" ");
              /* only search hydrated lines of the currently selected version; never misattribute stale DOM */
              const hydrated = !!(v && v.text && cv && cv.el && !cv.el.hidden);
              if (!q || !hydrated) {
                if (cv) cv.decorate("find", []);
                countEl.textContent = q && !hydrated ? "Loading text" : "";
                countEl.hidden = !(q && !hydrated);
                listEl.innerHTML = "";
                if (!hydrated) listEl.removeAttribute("data-src");
                return;
              }
              const hits = [];
              const ranges = [];
              for (const el of [...cv.lines.children]) {
                if (el.classList.contains("bill-cap")) continue;
                const lnKey = el.getAttribute("data-ln");
                const lnNum = el.getAttribute("data-n") || "";
                const txt = el.textContent || "";
                const low = txt.toLowerCase();
                let idx = low.indexOf(q);
                if (idx === -1) continue;
                hits.push({ at: lnKey, n: lnNum, text: txt.trim() });
                while (idx !== -1 && ranges.length < 200) {
                  if (lnKey) ranges.push({ a: [lnKey, idx], b: [lnKey, idx + q.length] });
                  idx = low.indexOf(q, idx + q.length);
                }
              }
              cv.decorate("find", ranges);
              countEl.hidden = false;
              countEl.textContent = hits.length ? `${hits.length} ${hits.length === 1 ? "line" : "lines"}` : "No matches";
              if (srcIds) listEl.setAttribute("data-src", srcIds);
              else listEl.removeAttribute("data-src");
              listEl.innerHTML = hits.slice(0, 100).map((h) =>
                `<li><button class="bill-rd-toc-i" type="button" data-rd-jump="${SG.esc(h.at)}">` +
                `<span class="bill-rd-toc-n sg-clip">${SG.esc(h.n)}</span>` +
                `<span class="bill-rd-toc-t" data-verbatim>${SG.esc(h.text.length > 120 ? h.text.slice(0, 118) + "..." : h.text)}</span>` +
                `</button></li>`
              ).join("");
            };
            refreshFind = runFind;
            inp.addEventListener("input", runFind);
            inp.addEventListener("keydown", (e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (inp.value) { inp.value = ""; runFind(); }
                else sh.panel.close();
              }
            });
            runFind();
          },
        });
        sh.panel.onChange((panelId) => {
          if (panelId !== "find") {
            refreshFind = null;
            sh.canvas.decorate("find", []);
          }
        });
      };
      const openText = (from, o = {}) => {
        /* the latest open wins: a late answer never overrides a newer pick */
        const seq = ++openSeq;
        lastFailedKey = null;
        const hadText = BB.hasText(fb);
        const wantVer0 = o.ver && o.ver !== "1" ? o.ver : "latest";
        const isLive0 = !BB.isBundled(fb);
        const liveVer0 = hadText && isLive0 ? BB.resolveLiveVersion(fb, wantVer0) : null;
        if (o.instant && hadText && !reader.el() && (!isLive0 || liveVer0)) {
          const targetVer0 = liveVer0 ? liveVer0.doc_id : wantVer0;
          const alreadyLoaded = isLive0 ? textOf(targetVer0) : !!((window.__BILLTEXT__ || {})[fb.key]);
          reader.open(targetVer0, from, o);
          lastReaderVer = reader.key();
          findBound = false;
          attachReaderFind(reader);
          if (alreadyLoaded) {
            setTextVer(st.txVer);
            return;
          }
          BB.loadText(fb, targetVer0).then((ok) => {
            if (gone || !art.isConnected || seq !== openSeq) return;
            if (!ok) {
              deepHold = false;
              if (reader.el() && !reader.el().querySelector(".doc-ln")) reader.close();
              if (isLive0 && !BB.resolveLiveVersion(fb, targetVer0)) catRefresh();
              if (ui.toast) ui.toast("The text did not load. Try again, or open the PDF.");
              return;
            }
            if (reader.el()) {
              reader.open(targetVer0, from, { ...o, reloaded: true });
              lastReaderVer = reader.key();
              if (typeof refreshFind === "function") refreshFind();
            }
            setTextVer(st.txVer);
          });
          return;
        }
        const ready = hadText ? Promise.resolve(true) : BB.probeLiveVersions(fb);
        ready.then((has) => {
          if (gone || !art.isConnected || seq !== openSeq) return;
          if (!has) {
            deepHold = false;
            if ((o.ver || from) && ui.toast) ui.toast("Text unavailable");
            return;
          }
          if (!hadText) catRefresh();
          const wantVer = o.ver && o.ver !== "1" ? o.ver : "latest";
          /* a live version is resolved once; an explicit version that is not there says so instead of opening another */
          const isLive = !BB.isBundled(fb);
          const liveVer = isLive ? BB.resolveLiveVersion(fb, wantVer) : null;
          if (isLive && !liveVer) {
            if (ui.toast) ui.toast("That version's text is unavailable.");
            deepHold = false;
            setTextVer(st.txVer);
            return;
          }
          const targetVer = liveVer ? liveVer.doc_id : wantVer;
          return BB.loadText(fb, targetVer).then((ok) => {
            if (gone || !art.isConnected || seq !== openSeq) return;
            if (!ok) {
              deepHold = false;
              if (isLive && !BB.resolveLiveVersion(fb, targetVer)) catRefresh();
              if (ui.toast) ui.toast("The text did not load. Try again, or open the PDF.");
              return;
            }
            const wasOpen = !!reader.el();
            reader.open(targetVer, from, o);
            lastReaderVer = reader.key();
            if (!wasOpen) findBound = false;
            attachReaderFind(reader);
            /* an open that changed the version on show refreshes Find at once */
            if (wasOpen && typeof refreshFind === "function") refreshFind();
            /* the Text tab picks up the text if it shows the same version (no repaint, so the trigger keeps its node) */
            setTextVer(st.txVer);
          });
        });
      };

      /* ---------- your status and tags ---------- */
      const repaintTrack = () => {
        /* W105B: the head's Track button reads the same state model as the rail */
        if (L.trackBtn) patch("acts", ui.billActs(st.m, { lean: true }));
        if (insp) paintInsp();
        else { parts.track.last = null; patch("track", ui.billTrack(st.m)); }
        setRail(st.m);
        const pick = document.querySelector("[data-tagpick]");
        if (pick) pick.outerHTML = ui.billTagPick(st.m);
      };
      const onSaved = (e) => { if (!e || db(() => SG.db.ref(e.ref), e.ref) === ref) repaintTrack(); };
      const toggleTag = (key) => {
        const t = L.tags(st.m);
        if (key === "follow") {
          if (cat) BB.toggleFollow(fb);
          else {
            db(() => SG.db.follow(ref, t.follow ? "Off" : "All"), null);
            if (!t.follow) L.tagged(st.m);
          }
          refresh();
        }
        repaintTrack();
      };

      /* a tab shows its panel in place and keeps ?tab= in the address, with no route change (the note you are typing stays) */
      /* Review has no panel in the column: it brings the inspector into view (rail or column) and focuses its heading */
      const toInsp = (smooth) => {
        if (!insp) return;
        placeInsp();
        insp.scrollIntoView({ behavior: smooth && ui.motion && ui.motion("dur-2") ? "smooth" : "auto", block: "start" });
        const h = insp.querySelector(".bi-t");
        if (h) { try { h.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
      };
      /* W106F: a jump lands its section clear of the sticky jump bar (bill.css, --bill-stick). Blocks above it that settle
         late (the text, the desk, the record) would carry it back under the bar, so the landing is checked once the
         scroll ends and set again, unless the reader has scrolled on their own since */
      const land = (el, smooth) => {
        if (!el) return;
        el.scrollIntoView({ behavior: smooth && (!ui.motion || ui.motion("dur-2")) ? "smooth" : "auto", block: "start" });
        const sc = scroller() || document.scrollingElement;
        if (!sc) return;
        let mine = true, done = false;
        const stop = () => { mine = false; };
        const ins = ["wheel", "touchstart", "keydown", "pointerdown"];
        ins.forEach((t) => sc.addEventListener(t, stop, { passive: true, once: true }));
        const again = () => {
          if (done) return;
          done = true;
          ins.forEach((t) => sc.removeEventListener(t, stop));
          sc.removeEventListener("scrollend", again);
          if (!mine || gone || !el.isConnected) return;
          const want = (parseFloat(getComputedStyle(el).scrollMarginTop) || 0) + (sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top);
          if (Math.abs(el.getBoundingClientRect().top - want) > 2) el.scrollIntoView({ behavior: "auto", block: "start" });
        };
        if ("onscrollend" in window) sc.addEventListener("scrollend", again, { once: true });
        st.timers.push(setTimeout(again, smooth ? 1200 : 600));
      };
      const showTab = (k, quiet) => {
        curTab = k;
        art.querySelectorAll("[data-bill-jump]").forEach((a) => {
          const on = a.getAttribute("data-bill-jump") === k;
          if (on) { if (a.getAttribute("aria-current") !== "true") a.setAttribute("aria-current", "true"); }
          else if (a.hasAttribute("aria-current")) a.removeAttribute("aria-current");
        });
        const sec = art.querySelector(`#bill-panel-${k}`);
        if (k === "review" && !quiet) toInsp(true);
        else if (sec && !quiet) land(sec, true);
        try { history.replaceState(history.state, "", tabHref(k)); SG._current = location.hash; } catch (x) { /* the address stays */ }
      };
      const onClick = (e) => {
        if (L.editorial.click(e, root, () => target)) return;
        if (e.target && e.target.closest && e.target.closest("[data-bill-reader]")) return;
        const tb = e.target && e.target.closest ? e.target.closest("[data-bill-jump]") : null;
        if (tb && art.contains(tb)) { e.preventDefault(); showTab(tb.getAttribute("data-bill-jump")); return; }
        /* SG-71: the head's "+73 co-sponsors" opens the full list where it shows (the rail from 1280, else the page) */
        const spj = e.target && e.target.closest ? e.target.closest("[data-bill-sp-jump]") : null;
        if (spj && art.contains(spj)) {
          e.preventDefault();
          const list = [...document.querySelectorAll(".sg-rail .bill-sp-all, .bill .bill-sp-all")].find((d) => d.getClientRects().length);
          if (list) {
            list.open = true;
            list.scrollIntoView({ behavior: ui.motion && ui.motion("dur-2") ? "smooth" : "auto", block: "start" });
            const sum = list.querySelector("summary");
            if (sum) sum.focus({ preventScroll: true });
          }
          return;
        }
        const sb = e.target && e.target.closest ? e.target.closest("[data-bill-status]") : null;
        /* your status sits under the head and, from 1280, in the rail */
        if (sb && (art.contains(sb) || sb.closest(".sg-rail"))) {
          e.preventDefault();
          if (!canWrite()) return;
          L.setStatus(ref, sb.getAttribute("data-val"));
          repaintTrack();
          return;
        }
        const tg = e.target && e.target.closest ? e.target.closest("[data-bill-tag]") : null;
        if (tg) { e.preventDefault(); toggleTag(tg.getAttribute("data-bill-tag")); return; }
        const btn = e.target && e.target.closest ? e.target.closest("[data-bill-act]") : null;
        if (!btn) return;
        const act = btn.getAttribute("data-bill-act");
        const m = st.m;
        if (act === "follow") {
          e.preventDefault();
          /* W105B: Track is one tap, on or off, through the Bills lane's state model */
          const tb = L.trackBill(m);
          /* W106M: a watch list keeps it tracked: the sheet shows Just me and each list, so nothing reads untracked */
          const CL = SG.lane && SG.lane.college;
          if (tb && L.trackLists(tb).length && CL && typeof CL.openAddToList === "function") { CL.openAddToList(tb.key, btn, { track: true }); return; }
          if (tb && BB && BB.setTracked) {
            BB.setTracked(tb, !BB.trackedByMe(tb));
            if (cat) refresh();
            else art.querySelectorAll('[data-bill-act="follow"]').forEach((x) => { x.outerHTML = L.trackBtn(m); });
            paintInsp(true);
            const again = art.querySelector('[data-bill-act="follow"]');
            if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
            return;
          }
          /* a bill from another session follows in the Bills lane's own store: one tap, on or off */
          if (cat) { BB.toggleFollow(fb); refresh(); return; }
          const lvl = db(() => SG.db.followLevel(ref), null) || "Off";
          const desk = SG.shell && typeof SG.shell.isDesk === "function" ? SG.shell.isDesk(btn) : false;
          if (desk) ui.popover(btn, ui.billFollow(ref, lvl, { name: label }), { label: `Follow ${label}`, align: "start" });
          else ui.sheet(ui.billFollow(ref, lvl, { name: label, title: false }), { title: `Follow ${label}`, titleSrc: ref, label: `Follow ${label}`, from: btn });
          return;
        }
        if (act === "markup") {
          e.preventDefault();
          openReader(reader.key() || st.txVer, btn, { mk: true, markup: true, full: true });
          return;
        }
        if (act === "text" || act === "read") {
          e.preventDefault();
          /* an analysis cite or a marked line (Bills, Nov 6) opens the reader at that line */
          const ver = act === "read" && btn.getAttribute("data-ver") ? btn.getAttribute("data-ver") : reader.key() || st.txVer;
          openReader(ver, btn, { jump: btn.getAttribute("data-bills-jump"), full: btn.getAttribute("data-full") === "1" ? true : undefined });
          return;
        }
        if (act === "tag") {
          e.preventDefault();
          const desk = SG.shell && typeof SG.shell.isDesk === "function" ? SG.shell.isDesk(btn) : false;
          if (desk) ui.popover(btn, ui.billTagPick(m), { label: `Tag ${label}`, align: "start" });
          else ui.sheet(ui.billTagPick(m), { title: `Tag ${label}`, titleSrc: ref, label: `Tag ${label}`, from: btn });
          return;
        }
        if (act === "start-count") {
          e.preventDefault();
          if (!can("whip")) return;
          const r = btn.getAttribute("data-ref");
          if (r && SG.actions && typeof SG.actions.count === "function") SG.actions.count(r, { from: btn });
          return;
        }
        if (act === "open-text") {
          let inApp = false;
          try { inApp = !!(SG.native && SG.native.available && typeof SG.native.open === "function"); } catch (x) { inApp = false; }
          if (!inApp) return;
          e.preventDefault();
          try { SG.native.open(btn.href); } catch (x) { window.open(btn.href, "_blank", "noopener"); }
        }
      };

      /* pass 2 (Tal, Dec 1): the action row is Follow, Draft amendment, "..." and Send for review at every width. "..." leads
         with the page's own shortcuts: Read the text (the text also has its tab), the watch lists (the inspector's Add
         opens them) and Share with a teammate (kept in the row, hidden, so its handler stays where it is). On the phone
         (P1-15) Send for review moves in as well: a university seat sends bills for review first, a firm keeps it at the
         menu's foot. Each item runs its original, so every handler stays where it is. */
      const ICON = (b) => { const i = b && b.querySelector("svg"); return i ? i.outerHTML : ""; };
      const LABEL = (b) => { const t = b && b.querySelector("span"); return ((t || b).textContent || "").trim(); };
      const menuItem = (it, i) => `<button class="sg-menu-i" role="menuitem" type="button" data-bill-proxy="${i}" data-ui>${it.icon}<span>${SG.esc(it.label)}</span></button>`;
      const proxy = (b, o = {}) => (b ? { label: o.label || LABEL(b), icon: o.icon != null ? o.icon : ICON(b), run: () => { if (b.isConnected) b.click(); } } : null);
      const listItem = () => {
        const add = insp ? insp.querySelector('[data-cd="add-list"]') : null;
        if (!add || !add.getClientRects().length || typeof ui.collegeBillHeadBtn !== "function") return null;
        const t = document.createElement("template");
        t.innerHTML = can("watch_lists") ? ui.collegeBillHeadBtn(bb ? bb.key : ref) : "";
        const head = t.content.querySelector('[data-cd="add-list"]');
        return head ? proxy(add, { label: LABEL(head), icon: ICON(head) }) : null;
      };
      const onMore = (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.bill-bar [data-act="more"]') : null;
        if (!btn || !art.contains(btn)) return;
        const phone = getComputedStyle(parts.send.el).display === "none";
        const send = phone ? proxy(parts.send.el.querySelector('[data-cd="send"]')) : null;
        const amendEl = art.querySelector(".bill-bar > .dr-amend");
        const amend = phone && amendEl && getComputedStyle(amendEl).display === "none" ? proxy(amendEl, { icon: ui.icon("draft") }) : null;
        const share = proxy(parts.share.el.querySelector('[data-cd="share"]'));
        const read = { label: "Read the text", icon: ui.icon("doc"), run: () => openReader(reader.key() || st.txVer, btn) };
        const org = db(() => SG.lane.college.isOrg(), false);
        const top = (org ? [send, read, amend, listItem(), share] : [read, amend, listItem(), share]).filter(Boolean);
        const foot = org ? [] : [send].filter(Boolean);
        e.preventDefault();
        e.stopPropagation();
        const rec = ui.more(btn.getAttribute("data-more"), { anchor: btn, follow: btn.getAttribute("data-follow") || undefined });
        const body = rec && rec.panel ? rec.panel.querySelector(".sg-sheet-b") || rec.panel : null;
        if (!body) return;
        const sheet = !!rec.panel.querySelector(".sg-sheet-b");
        const all = top.concat(foot);
        const sep = `<div class="sg-menu-sep" role="separator"></div>`;
        body.insertAdjacentHTML("afterbegin", `<div class="sg-menu${sheet ? " sg-menu--sheet" : ""} bill-more-acts" role="menu" aria-label="${SG.esc(label)}">${top.map((it) => menuItem(it, all.indexOf(it))).join("")}${sep}</div>`);
        const main = body.querySelectorAll(".sg-menu")[1];
        if (foot.length && main) main.insertAdjacentHTML("beforeend", sep + foot.map((it) => menuItem(it, all.indexOf(it))).join(""));
        /* the page's own shortcuts lead, so the keyboard starts on the first of them */
        const first = body.querySelector(".bill-more-acts .sg-menu-i");
        if (first && rec.panel.contains(document.activeElement)) { try { first.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
        rec.panel.addEventListener("click", (ev) => {
          const it = ev.target && ev.target.closest ? ev.target.closest("[data-bill-proxy]") : null;
          if (!it) return;
          ev.preventDefault();
          const pick = all[+it.getAttribute("data-bill-proxy")];
          ui.closeLayer(rec, true);
          if (pick) pick.run();
        });
      };

      /* the inspector paints once and on its own taps (a tick never rewrites the note you are typing); its controls save
         through the Bills lane's bind on the element itself, wherever it sits */
      paintInsp(true);
      paint(first);
      placeInsp();
      const unbindRev = insp ? BB.bind(insp, bb, () => paintInsp(true)) : null;
      /* a bill from another session: its text loads behind the page (the Text tab paints it once it is in); with none
         listed yet, the platform is asked which versions it has. ?text= asks it itself (openText, below) */
      if (cat) {
        if (BB.hasText(fb)) hydrate();
        else if (!q.text && q.read !== "1") BB.probeLiveVersions(fb).then((has) => { if (has && !gone && art.isConnected) { catRefresh(); hydrate(); } });
      }
      /* markup made in the reader shows here too (never while you type in the inspector's note) */
      const onMarks = () => repaintTrack();
      const onResize = () => requestAnimationFrame(placeInsp);
      window.addEventListener("resize", onResize);
      st.key = L.stateKey(first);
      const onCollegeDesk = () => {
        const m = model();
        if (m) { patch("head", ui.billHead(m, { bar: true })); patch("acts", ui.billActs(m, { lean: true })); }
        paintDesk();
        paintInsp();
        paintOutside();
      };
      st.offs.push(SG.on("tick", onTick), SG.on("tick", onReaderTick), SG.on("follows", onFollows), SG.on("follows", onSaved), SG.on("saved", onSaved), SG.on("action", onAction), SG.on("bills:review", onMarks),
        SG.on("college", onCollegeDesk), SG.on("feedback", () => { if (!gone) paintOutside(); }));
      document.addEventListener("click", onClick);
      /* Send for review opens the one Ask dialog (components/feedback.js): reviewer groups, saved people, the due day,
         the sections to look at, Remind, Revoke and Preview as recipient, and every request lands on #/feedback. The
         college desk still draws the button (data-cd="send"); this catches its press before the desk's own sheet does,
         on the row and from the "..." menu alike */
      const onSend = (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-cd="send"]') : null;
        const FB = SG.lane && SG.lane.feedback;
        if (!btn || !art.contains(btn) || !FB || typeof FB.openAsk !== "function" || !can("feedback")) return;
        const key = String(btn.getAttribute("data-keys") || "").split(",").filter(Boolean)[0] || (bb && bb.key) || "";
        if (!key) return;
        e.preventDefault();
        e.stopPropagation();
        FB.openAsk(key, btn);
      };
      art.addEventListener("click", onSend);
      art.addEventListener("click", onMore);
      art.addEventListener("change", onVerChange);
      /* ?text=filed|act opens the reader on load (deep links, screenshots); &diff=1 shows changes, &full=1 full screen, &markup=1 expands Markup */
      /* ?read=1&line= or &section= (a reviewer's comment on #/feedback) opens Comments at that place too */
      if (q.text || q.read === "1") openReader(q.text, null, { diff: q.diff === "1", full: q.full === "1", mk: q.markup === "1" || !!(lineQ(q) || secQ(q)), jump: lineQ(q), section: secQ(q), instant: true });
      /* W106M: ?markup=1 on its own is Mark up: the reader on Line text with Comments ready, wherever the text is there */
      else if (q.markup === "1" && (cat ? db(() => BB.hasText(fb), false) : L.versions(st.m).length > 0)) openReader(null, null, { mk: true, markup: true, full: q.full !== "0", instant: true });

      /* ?tab= (or ?markup=1 without text): bring that section into view once the shell has restored the scroll */
      if ((q.tab || (q.markup === "1" && !q.text && q.read !== "1")) && !st.vote && curTab !== "overview") {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (curTab === "review") { toInsp(false); return; }
          const sec = art.querySelector(`#bill-panel-${curTab}`);
          if (sec) land(sec, false);
        }));
      }

      /* ?vote=: open that roll call and bring it into view once the shell has restored the scroll */
      if (st.vote) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const el = art.querySelector(`#rc-${CSS.escape(st.vote)}`) || art.querySelector("[data-vote-notyet]");
          if (!el) return;
          if (el.tagName === "DETAILS") el.open = true;
          /* the first roll call brings its section heading with it, so "Roll calls" is never cut under the bar */
          const sec = el.closest(".bill-rcs");
          const to = sec && sec.querySelector("details.bill-rc, [data-vote-notyet]") === el ? sec : el;
          try { land(to, false); } catch (x) { to.scrollIntoView(); }
        }));
      }

      /* a pushed page: Back sits in the phone header (SG.shell.back); the sidebar carries the way out on desktop */
      if (SG.shell && typeof SG.shell.back === "function") {
        const l0 = fromList(), home = typeof SG.shell.portalHome === "function" ? SG.shell.portalHome() : null;
        SG.shell.back(l0 ? `#/list/${l0.id}` : home || "#/bills");
      }
      if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(label, cat ? fb.src : ref);
      return {
        title: label,
        tab: "bills",
        cleanup() {
          gone = true;
          if (unbindRev) unbindRev();
          window.removeEventListener("resize", onResize);
          if (JY && JY.unmount) JY.unmount();
          st.offs.forEach((off) => { try { if (typeof off === "function") off(); } catch (x) { /* already gone */ } });
          document.removeEventListener("click", onClick);
          art.removeEventListener("click", onSend);
          art.removeEventListener("click", onMore);
          art.removeEventListener("change", onVerChange);
          reader.close(true);
          if (st.tx) { st.tx.destroy(); st.tx = null; }
          st.timers.forEach(clearTimeout);
          if (st.io) { st.io.disconnect(); st.io = null; }
        },
      };
    },
  });
})();
