/* Setup: one page with three numbered sections (the seat, what to follow, alerts) and a jump bar; the workspace summary in the
   right rail on desktop, a sticky bar on the phone, with one finish action. Routes: /onboarding
     #/onboarding                              the page, at the top
     #/onboarding?seat=reporter                a seat link: the seat is picked and shown as one row (Change opens the cards), so
                                               the page starts clean on what to follow. Aliases work: firm, university, press
     #/onboarding?step=seat|follows|place      lands on that section (place maps to follows: Local is off)
   Follows save as they are checked; finish applies the seat and checked follows before opening the workspace.
   The seat table, the suggestions and the writes live in components/onboarding.js (SG.lane.onboarding). */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const haptic = (kind) => { if (SG.native && SG.native.haptic) { try { SG.native.haptic(kind); } catch (e) { /* web build */ } } };
  const db = (fn, fallback) => { try { const v = fn(); return v == null ? fallback : v; } catch (e) { return fallback; } };

  const SECTIONS = [
    { id: "seat", label: "Seat" },
    { id: "follows", label: "Follows" },
    { id: "alerts", label: "Alerts" },
  ];
  const GROUP_KEY = { "Watch lists": "watch_lists", Bills: "bills", Committees: "committees", People: "people" };
  const groupsOn = () => Object.keys(GROUP_KEY).filter((g) => can(GROUP_KEY[g]));

  /* what setup has gathered; kept across re-renders of the route, cleared on finish or a fresh start */
  let draft = null;
  /* folded: the seat came by link, so section 1 is one row until Change opens the cards */
  const fresh = () => ({ seat: null, picks: new Set(), touched: false, folded: false });

  const countText = (n) => (n ? `${n} picked` : "Nothing picked");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  SG.surface("onboarding", {
    routes: ["/onboarding"],
    render(route, root) {
      const L = SG.lane && SG.lane.onboarding;
      if (!L) {
        root.innerHTML = ui.empty({ icon: "check", title: "Setup", body: "Setup did not load." });
        return { title: "Setup", tab: "onboarding" };
      }
      /* setup is a first-run page: no app chrome around it (its own top bar has Close, Sign in and Skip) */
      SG.shell.chrome("none");
      const q = route.query || {};
      const cameFrom = SG._current || "";
      const seatHit = L.seatOf(q.seat);
      const seatParam = seatHit ? seatHit.id : null;
      if (!draft || !/^#\/onboarding/.test(cameFrom)) draft = fresh();
      const d = draft;
      if (seatParam && q.step !== "seat") d.folded = true;
      /* a folded seat row leaves the page at its top with what to follow in view; nothing to scroll to */
      const land = q.step === "seat" ? "seat" : q.step === "follows" || q.step === "place" ? "follows" : null;
      const current = land || (d.folded ? "follows" : "seat");
      /* the plan this reader is likely to grow into (sg1:intent_stream): a ?stream= link names it, else the seat does */
      const streamParam = ["solo", "pro", "enterprise"].includes(String(q.stream || "").toLowerCase()) ? String(q.stream).toLowerCase() : null;
      const keepIntent = (id) => { if (typeof L.setIntent === "function") L.setIntent(streamParam || (L.intentOf ? L.intentOf(id) : "")); };
      const setSeat = (id) => {
        if (d.seat === id) return;
        d.seat = id;
        keepIntent(id);
        /* the seat seeds the checks until the reader checks something by hand */
        if (!d.touched) d.picks = new Set(L.picksFor(L.seatOf(id)));
      };
      if (seatParam) setSeat(seatParam);
      /* a brand-new account on the Free plan (signin.html sends it here with ?welcome=free) starts as Just me */
      else if (q.welcome === "free" && !d.seat && L.seatOf("solo")) setSeat("solo");
      /* a link to what to follow with no seat starts from the seat already in use, as the two-step setup did */
      else if (land === "follows" && !d.seat) setSeat(L.current().id);

      /* ---------- the blocks ---------- */
      const sugg = () => L.suggestions(L.seatOf(d.seat));
      const alerts = () => L.alerts();

      /* Sign in is the account's own page (signin.html), which brings the reader back here signed in */
      const canSignIn = !SG.account && SG.auth && SG.auth.available();
      const signInHref = () => `signin.html?back=${encodeURIComponent(location.href)}`;
      const topBar = () =>
        `<header class="ob-tb">` +
        ui.button("", { kind: "quiet", icon: "x", aria: "Close setup", cls: "ob-tb-x", attrs: 'data-ob-go="close"' }) +
        `<span class="ob-tb-brand">${typeof ui.mark === "function" ? ui.mark(28) : ""}<b data-ui>StateGov</b></span>` +
        `<span class="ob-tb-sp">` +
        (canSignIn ? ui.button("Sign in", { kind: "quiet", size: "s", href: signInHref(), attrs: 'data-ob-go="signin"' }) : "") +
        ui.button("Skip", { kind: "quiet", size: "s", cls: "ob-tb-skip", attrs: 'data-ob-go="skip"' }) + `</span></header>`;

      const jumpBar = () =>
        `<nav class="ob-jump" aria-label="Setup steps">` +
        SECTIONS.map((s, i) => `<button type="button" class="ob-jump-i" data-ob-jump="${s.id}"${s.id === current ? ' aria-current="step"' : ""} data-ui>${i + 1}. ${esc(s.label)}</button>`).join("") +
        `</nav>`;

      const secHead = (n, label) => `<h2 class="ob-sec-h"><span class="ob-sec-n" aria-hidden="true">${n}</span><span data-ui>${esc(label)}</span></h2>`;

      const seatsHTML = () => L.SEATS.map((s) => ui.onboardingSeat(s, { on: s.id === d.seat })).join("");
      /* the seat as one row once it is set by link: "Seat: University or organization", with Change */
      const seatRow = (seat) => `<div class="ob-seat-set"><span class="ob-sec-n" aria-hidden="true">1</span>` +
        `<h2 class="ob-seat-set-t" id="ob-h-seat"><span class="ob-seat-set-k" data-ui>Seat:</span> <b data-ui>${esc(seat.label)}</b></h2>` +
        ui.button("Change", { kind: "quiet", size: "s", cls: "ob-seat-set-c", attrs: 'data-ob-go="seat-change" aria-label="Change seat"' }) + `</div>`;
      const seatInner = () => {
        const seat = d.folded ? L.seatOf(d.seat) : null;
        return seat ? seatRow(seat)
          : secHead(1, "Choose your seat").replace("<h2 ", '<h2 id="ob-h-seat" tabindex="-1" ') +
            `<div class="ob-pg-seats" role="group" aria-label="Seats" data-ob-seats>${seatsHTML()}</div>`;
      };
      const seatSec = () =>
        `<section class="ob-sec${d.folded && d.seat ? " ob-sec--set" : ""}" id="ob-sec-seat" data-ob-sec="seat" aria-labelledby="ob-h-seat">${seatInner()}</section>`;
      const paintSeat = () => {
        const sec = el.querySelector('[data-ob-sec="seat"]');
        if (!sec) return;
        sec.classList.toggle("ob-sec--set", !!(d.folded && d.seat));
        sec.innerHTML = seatInner();
      };

      /* one follow: the check, the item and its record line; a person keeps their portrait at the end; a watch list keeps the
         Lists page's stage bar under its line */
      const C = () => SG.lane && SG.lane.college;
      const pickRow = (s) => {
        const on = d.picks.has(s.ref);
        const isBill = s.group === "Bills";
        const l = s.list && C() && C().list ? C().list(s.list) : null;
        const bar = l && ui.collegeRailCounts ? `<span class="ob-pk-bar">${ui.collegeRailCounts(l)}</span>` : "";
        const name = isBill
          ? `<b${tag(s.titleSrc)}>${esc(s.label || s.name)}</b>${s.title && s.title !== s.name ? ` <span${tag(s.titleSrc)}>${esc(s.title)}</span>` : ""}`
          : `<span${tag(s.titleSrc)}>${esc(s.title || s.name)}</span>`;
        const line = s.line ? `<small class="ob-pk-l"${tag(s.lineSrc)}>${esc(s.line)}</small>` : "";
        const ver = isBill && s.ver ? `<small class="ob-pk-l"${tag(s.ver.src)}>${esc(s.ver.text)}</small>` : "";
        const face = s.person && ui.portrait ? `<span class="ob-pk-f">${ui.portrait(s.person, { size: "s", square: true })}</span>` : "";
        return `<button type="button" class="ob-pk" data-ob-row="${esc(s.ref)}" data-ob-pick="${esc(s.ref)}" aria-pressed="${on}">` +
          `<span class="ob-pk-box" aria-hidden="true">${ui.icon("check")}</span>` +
          `<span class="ob-pk-t"><span class="ob-pk-n">${name}</span>${ver}${line}${bar}</span>${face}</button>`;
      };

      const followsBody = () => {
        const all = sugg();
        const lull = L.lull ? L.lull() : { quiet: false };
        /* the lull line only when no bill is on offer (pre-filed bills say for themselves that the session is ahead) */
        const quietLine = lull.quiet && !all.some((s) => s.group === "Bills")
          ? (lull.last
            ? `<p class="ob-pg-note"><span${tag(lull.src)}>Last bill action · ${esc(SG.time.date(lull.last))}</span></p>`
            : `<p class="ob-pg-note" data-ui>No recent bill actions</p>`)
          : "";
        /* a university or organization starts from its watch lists: real rows, checked by the seat (P0-1); the sample
           lists carry one Demo mark on the group */
        const groups = groupsOn().map((g) => {
          const items = all.filter((s) => s.group === g);
          if (!items.length) return "";
          const clock = items.some((s) => s.live || s.landed) ? `<span class="ob-pg-clock" data-ob-clock data-src="derived:clock-calibration">${esc(SG.time.date(SG.clock.now()))}</span>` : "";
          const demo = g === "Watch lists" && items.some((s) => s.demo) ? ui.flag("demo", { inline: true }) : "";
          return `<div class="ob-grp" role="group" aria-label="${esc(g)}"${demo ? " data-mark-scope" : ""}><div class="ob-grp-top"><h3 class="ob-grp-l" data-ui>${esc(g)}</h3>${clock}${demo}</div>` +
            `<div class="ob-pk-list">${items.map(pickRow).join("")}</div></div>`;
        }).join("");
        return quietLine + (groups || `<p class="ob-pg-note" data-ui>No suggested follows</p>`);
      };
      const followSec = () =>
        `<section class="ob-sec" id="ob-sec-follows" data-ob-sec="follows" aria-labelledby="ob-h-follows">` +
        secHead(2, "Choose what to follow").replace("<h2 ", '<h2 id="ob-h-follows" tabindex="-1" ') +
        (can("bills") ? ui.button("Paste your bill list", { size: "s", attrs: 'data-ob-go="import" aria-haspopup="dialog"' }) : "") +
        `<div class="ob-pg-follows" data-ob-follows>${followsBody()}</div></section>`;

      const alertSec = () =>
        `<section class="ob-sec" id="ob-sec-alerts" data-ob-sec="alerts" aria-labelledby="ob-h-alerts">` +
        secHead(3, "Alert level").replace("<h2 ", '<h2 id="ob-h-alerts" ') +
        `<div class="ob-alr">${ui.seg([{ value: "All", label: "All" }, { value: "Major", label: "Major" }, { value: "Off", label: "Off" }], alerts(), { name: "ob-alerts", aria: "Alerts", wide: true })}</div>` +
        `<div class="ob-means"><p class="ob-means-h" data-ui>Major alerts</p><ul class="ob-means-l">` +
        `<li data-ui>Amendments to your bills</li><li data-ui>Bills added to or removed from your committee agenda</li><li data-ui>Roll calls on your bills</li>` +
        `</ul></div></section>`;

      /* "Your setup": the seat, what is checked by kind, the alerts level, and the one action */
      const tally = () => {
        const all = sugg();
        const n = {};
        groupsOn().forEach((g) => { n[g] = all.filter((s) => s.group === g && d.picks.has(s.ref)).length; });
        return n;
      };
      const railHTML = () => {
        const seat = L.seatOf(d.seat);
        const n = tally();
        const action = seat && seat.id === "organization" && can("watch_lists") ? "Open watch lists" : "Open Today";
        const level = alerts();
        const rows = groupsOn().filter((g) => g !== "Watch lists" || (seat && seat.id === "organization"));
        return `<div class="ob-rail-seat"><h2 class="ob-rail-h" data-ui>${seat ? esc(seat.label) : "Your workspace"}</h2></div>` +
          `<ul class="ob-su">` + rows.map((g) => `<li><span data-ui>${g}</span><span class="ob-su-c" data-ui>${n[g]}</span></li>`).join("") +
          `<li><span data-ui>Alerts</span><span class="ob-su-c" data-ui>${esc(level)}</span></li></ul>` +
          `<div class="ob-mbar" data-ob-mbar data-flow-foot><div class="ob-mbar-s"><b data-ui>${seat ? esc(seat.label) : "Your workspace"}</b>` +
          `<span data-ui>${seat ? `${plural(d.picks.size, "follow")} · ${level === "Off" ? "Alerts off" : esc(level) + " alerts"}` : "Pick a seat to start"}</span></div>` +
          /* P1-1: no finish without a seat; the seat cards are the next step */
          ui.button(action, { kind: "fill", cls: "ob-go", attrs: `data-ob-go="next"${seat ? "" : ' disabled aria-disabled="true"'}` }) + `</div>`;
      };

      /* the Free plan's mark under the title, for a new Free account */
      const planBadge = () => {
        const t = db(() => SG.features.tier(), "");
        return q.welcome === "free" || t === "free" ? `<p class="up-ob-plan"><span class="up-badge" data-ob-plan="free" data-ui>Free plan</span></p>` : "";
      };
      root.innerHTML = `<div class="ob-pg">${topBar()}<div class="ob-pg-grid">` +
        `<header class="ob-pg-head"><h1 class="display ob-pg-h1" data-ui>Workspace setup</h1>${planBadge()}</header>` +
        jumpBar() + seatSec() + followSec() + alertSec() +
        `<aside class="ob-rail" aria-label="Workspace summary" data-ob-rail>${railHTML()}</aside></div>` +
        `<span class="vh" data-ob-count data-ui aria-live="polite">${countText(d.picks.size)}</span></div>`;

      const el = root.querySelector(".ob-pg");
      let alive = true;
      const paintSide = () => {
        el.querySelector("[data-ob-rail]").innerHTML = railHTML();
        el.querySelector("[data-ob-count]").textContent = countText(d.picks.size);
      };
      const paintChecks = () => el.querySelectorAll("[data-ob-pick]").forEach((p) => p.setAttribute("aria-pressed", String(d.picks.has(p.getAttribute("data-ob-pick")))));

      /* ---------- landing on a section ---------- */
      const setCurrent = (id) => el.querySelectorAll("[data-ob-jump]").forEach((b) => {
        if (b.getAttribute("data-ob-jump") === id) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
      const goTo = (id, smooth) => {
        const s = el.querySelector(`[data-ob-sec="${id}"]`);
        if (!s) return;
        s.scrollIntoView({ block: "start", behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
        setCurrent(id);
      };
      if (land) requestAnimationFrame(() => requestAnimationFrame(() => { if (alive) goTo(land, false); }));
      const scroller = el.closest("[data-scroll-root]");
      const jump = el.querySelector(".ob-jump");
      const sections = [...el.querySelectorAll("[data-ob-sec]")];
      const syncStep = () => {
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) {
          setCurrent("alerts");
          return;
        }
        const edge = jump.getBoundingClientRect().bottom + 1;
        const here = sections.findLast((s) => s.getBoundingClientRect().top <= edge);
        setCurrent(here ? here.dataset.obSec : "seat");
      };
      if (scroller) scroller.addEventListener("scroll", syncStep, { passive: true });

      /* ---------- actions ---------- */
      const finish = (withPicks) => {
        const id = d.seat || L.current().id;
        keepIntent(id);
        const openLists = withPicks && id === "organization" && can("watch_lists");
        /* untouched setup has no picks of its own: leave follows as they are */
        L.apply({ seat: id, picks: withPicks && (d.seat || d.touched) ? [...d.picks] : undefined });
        haptic("success");
        draft = null;
        SG.go(openLists ? "#/lists" : "#/today");
      };

      const act = (kind, btn) => {
        if (kind === "import") ui.openBillImport(btn);
        else if (kind === "close") SG.back("#/today");
        else if (kind === "seat-change") {
          d.folded = false;
          paintSeat();
          setCurrent("seat");
          const h = el.querySelector("#ob-h-seat");
          if (h) h.focus({ preventScroll: true });
        }
        /* Skip keeps what was already checked (follows save as checked) and opens Today with the seat */
        else if (kind === "skip") finish(false);
        else if (kind === "next" && !d.seat) {
          goTo("seat", false);
          el.querySelector("[data-ob-seat]").focus({ preventScroll: true });
        } else if (kind === "next") finish(true);
        /* Sign in opens the sign-in page; signed in already (a session on this device), the page reloads as the account */
        else if (kind === "signin" && canSignIn) {
          const leave = () => location.assign(signInHref());
          if (SG.auth.user && SG.auth.user()) SG.auth.enter().catch(leave);
          else leave();
        }
      };

      const onClick = (e) => {
        const t = e.target;
        if (!t || !t.closest) return;
        const card = t.closest("[data-ob-seat]");
        if (card) {
          setSeat(card.getAttribute("data-ob-seat"));
          const g = el.querySelector("[data-ob-seats]");
          if (g) g.innerHTML = seatsHTML();
          /* a seat link's row was opened with Change: the pick folds it back to one row */
          if (seatParam) { d.folded = true; paintSeat(); }
          const f = el.querySelector("[data-ob-follows]");
          if (f) f.innerHTML = followsBody();
          paintSide();
          goTo("follows", false);
          el.querySelector("#ob-h-follows").focus({ preventScroll: true });
          haptic("selection");
          return;
        }
        const pick = t.closest("[data-ob-pick]");
        if (pick) {
          const ref = pick.getAttribute("data-ob-pick");
          const on = !d.picks.has(ref);
          if (on) d.picks.add(ref); else d.picks.delete(ref);
          d.touched = true;
          pick.setAttribute("aria-pressed", String(on));
          /* follows save as they are checked */
          const s = sugg().find((x) => x.ref === ref);
          if (s) { if (L.followOne) L.followOne(s, on); else db(() => SG.db.follow(ref, on ? s.level : "Off"), null); }
          paintSide();
          haptic("selection");
          return;
        }
        const j = t.closest("[data-ob-jump]");
        if (j) { goTo(j.getAttribute("data-ob-jump"), true); return; }
        const go = t.closest("[data-ob-go]");
        if (go) {
          if (go.disabled || go.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
          e.preventDefault();
          act(go.getAttribute("data-ob-go"), go);
        }
      };
      el.addEventListener("click", onClick);
      const offSeg = SG.on("seg", (ev) => {
        if (!alive || !ev || ev.name !== "ob-alerts") return;
        L.setAlerts(ev.value);
        paintSide();
        haptic("selection");
      });

      /* the clock moves: the clock label and each row's record line follow it; the checks stay */
      const onTick = () => {
        if (!alive) return;
        el.querySelectorAll("[data-ob-clock]").forEach((c) => { c.textContent = SG.time.date(SG.clock.now()); });
        const all = sugg();
        const have = [...el.querySelectorAll("[data-ob-row]")].map((r) => r.getAttribute("data-ob-row"));
        if (have.join("|") !== all.map((s) => s.ref).join("|")) {
          const f = el.querySelector("[data-ob-follows]");
          if (f) f.innerHTML = followsBody();
          paintSide();
          return;
        }
        all.forEach((s) => {
          const row = el.querySelector(`[data-ob-row="${CSS.escape(s.ref)}"]`);
          if (!row) return;
          const next = SG.h(pickRow(s));
          if (next && row.outerHTML !== next.outerHTML) row.replaceWith(next);
        });
      };
      const offTick = SG.on("tick", onTick);

      return {
        title: "Setup",
        tab: "onboarding",
        cleanup() {
          alive = false;
          if (typeof offTick === "function") offTick();
          if (typeof offSeg === "function") offSeg();
          if (scroller) scroller.removeEventListener("scroll", syncStep);
          el.removeEventListener("click", onClick);
        },
      };
    },
  });
})();
