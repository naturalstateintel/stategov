/* dock lane component. Loaded after core/shell.js, before the surfaces.
   The live dock: when something the reader follows is on the record right now, one small piece of floating glass stays
   with them across the app. It shows the room, says what is up in the record's own words and opens Watch in one tap.

   Words, still and Watch link come from the same model Today's Now strip is built from (SG.lane.today.model(), read at
   run time because today.js loads after this file), so the dock can never say something Today does not:
     place   SG.say("room", hearing)            "Senate floor"
     up      live.bill_live                     "HB1001 is up", "since 9:11 AM"
     landed  count.result.vote (the roll call)  "Passed Senate 27-6", "HB1001", "9:17 AM"
     still   model.still                        the room at this instant (SG.db.roomStill), the board from the vote's time
     Watch   SG.lane.today.watchHref(quote)     the same link Today's Watch button carries
   It shows only for a followed bill: while it is up, then for L.HOLD_MS of the record's clock after its vote lands (the
   result), then it retires. Nothing live, nothing followed, Present mode with a quiet floor: no dock.

   Where it hides is in blocked() below: no app chrome, the player routes, an open layer, the phone deck, a surface's own
   bottom bar, and any screen where the page itself is showing this room (the dock never shows the room twice). On the phone
   it mounts itself as a child of .sg-shell (under layers and toasts, over the tab capsule); on desktop it moves into the top
   bar's dock slot as one slim pill that covers no page row (W30A). It keeps itself right by listening:
   route, arrived, tick, theme, handoff, follows, the scroll root, and a MutationObserver on the shell for layers and
   toasts. SG.lane.dock = {model, state, HOLD_MS}. */
(function () {
  "use strict";
  const SG = window.SG; if (!SG) return;
  const ui = SG.ui;
  if (!ui) return;
  SG.lane = SG.lane || {};
  const L = (SG.lane.dock = SG.lane.dock || {});
  const esc = (s) => SG.esc(s);
  const db = (fn, fb) => { try { const v = fn(); return v == null ? fb : v; } catch (e) { return fb; } };
  const ms = (t) => SG.time.ms(t);
  /* a clock time never breaks before AM or PM (as Today writes it) */
  const nb = (t) => String(t || "").replace(/ (AM|PM)\b/g, " $1");
  const srcA = (...xs) => { const a = ui.ids(...xs); return a.length ? ` data-src="${esc(a.join(" "))}"` : " data-ui"; };
  const CLOCK = "derived:clock-calibration";
  const DISMISSED = "dock_dismissed";
  /* the result stays this long on the record's clock after the vote, then the dock retires */
  L.HOLD_MS = 5 * 60 * 1000;
  /* routes that never carry the dock, and why (NOTES.md has the whole list) */
  const NEVER = {
    onboarding: "first-run setup has no app chrome",
    guest: "a guest's review page is not the reader's app",
    clip: "the clip editor is a focus surface with its own player and bottom tools",
    watch: "Watch is where the dock leads; the room is already playing",
    hearing: "a hearing page is a player with its own transport and find bar",
    security: "account security is a settings task; nothing live belongs over it",
    connect: "connecting an account is a settings task; nothing live belongs over it",
    settings: "settings are a quiet page; the dock waits until the reader is back in the app",
  };

  /* a surface's own bottom bar (Team's review bar, a flow's footer): the dock never sits over one */
  const OWN_BAR = ".tm-rev-dock, [data-flow-foot]";
  /* a pane the surface pins beside its list with its own scroll (the Bills preview): the dock stays out of it, as it does the rail */
  const SIDE_PANE = ".bl-peek";
  /* a block where the page itself says what is live and carries its own way in (Today's Now strip and live card, a member's
     "in session" card). With these, any live still of the same frame the page shows (.sg-still: the Hearings live band, the
     bill's own live card, Team's count panel) counts too: the dock never shows the room twice on one screen */
  const LIVE_BLOCK = ".td-now, .people-now.is-live, .people-vote.is-landed";

  /* ---------- model ---------- */
  const followed = (ref) => { const lv = ref ? db(() => SG.db.followLevel(ref), null) : null; return !!lv && lv !== "Off"; };
  L.model = () => {
    /* no Watch in this reader's plan (core/features.js): no live dock */
    if (typeof SG.can === "function" && !SG.can("watch")) return null;
    const live = db(() => SG.db.live(), null);
    if (!live || !live.hearing || !live.hearing.hearing_id) return null;
    const now = SG.clock.now();
    const bl0 = live.bill_live || null, lv0 = live.last_vote || null;
    const up = !!(bl0 && bl0.bill_ref && followed(bl0.bill_ref));
    const age = !bl0 && lv0 && lv0.at ? now - ms(lv0.at) : -1;
    const landed = !up && age >= 0 && age < L.HOLD_MS && followed(lv0.bill_ref);
    if (!up && !landed) return null;
    const T = SG.lane.today;
    const M = T && typeof T.model === "function" ? db(() => T.model(), null) : null;
    if (!M || !M.live || !M.live.hearing) return null;
    const h = M.live.hearing, hid = h.hearing_id;
    const placeHtml = db(() => SG.say("room", hid), "") || `<span${srcA(h.src, M.live.src)}>${esc(h.short || "Live")}</span>`;
    const placeText = db(() => SG.say.text("room", hid), "") || h.short || "Live";
    let head, when = null, bill = null, ref;
    if (up) {
      const b = M.bl || bl0;
      ref = b.bill_ref;
      head = b.bill ? { text: `${b.bill} is up`, src: ui.ids(b.src, ref) } : { text: String(M.live.headline || b.text || ""), src: ui.ids(M.live.src) };
      when = b.since ? { text: `since ${nb(SG.time.clock(b.since))}`, src: ui.ids(b.src) } : null;
    } else {
      const v = (M.res && M.res.vote) || lv0;
      ref = v.bill_ref;
      head = { text: v.label || `Passed ${v.chamber_name} ${v.margin}`, src: ui.ids(v.src) };
      when = v.at ? { text: nb(SG.time.clock(v.at)), src: ui.ids(v.src, CLOCK) } : null;
      const no = v.bill || String(ref || "").split(":").pop();
      bill = no ? { text: no, src: ui.ids(v.src, ref) } : null;
    }
    if (!head.text) return null;
    const st = M.still;
    let photo = null;
    if (st && st.file) {
      const board = st.shows === "board" || /^board/.test(st.kind || "");
      photo = { file: st.file, alt: st.alt || "", src: ui.ids(st.src), crop: board ? "0" : "var(--crop-senate)", pos: board ? "50% 50%" : "53% 6%" };
    }
    let href = M.quote ? db(() => T.watchHref(M.quote), "#/watch") : "#/watch";
    /* the moment's own page needs Clips too; without it the dock opens Watch */
    if (SG.features && typeof SG.features.routeAllowed === "function" && !SG.features.routeAllowed(href)) href = "#/watch";
    return { key: `${hid}|${ref || ""}`, state: up ? "up" : "landed", hid, place: { html: placeHtml, text: placeText }, head, when, bill, photo, href };
  };

  /* ---------- markup ---------- */
  const leaf = (cls, x) => `<span class="${cls}"${x ? srcA(x.src) : " data-ui"}>${x ? esc(x.text) : ""}</span>`;
  const imgHtml = (p) => `<img src="${esc(p.file)}" alt="${esc(p.alt)}" decoding="async" style="--crop:${esc(p.crop)};--pos:${esc(p.pos)}"${srcA(p.src)}>`;
  /* desktop (W30A): one slim pill in the top bar's dock slot, a line of its own and no still, so it never covers a page row:
     the live dot, the place, a dot, the head, the tail, then Watch and dismiss */
  const deskHtml = (m) =>
    `<span class="dk-tx" aria-live="polite"><span class="dk-l1"><span class="dk-who">${ui.dot()}<span class="dk-place">${m.place.html}</span></span>` +
      `${leaf("dk-head", m.head)}${leaf("dk-bill", m.bill)}${leaf("dk-when", m.when)}</span></span>` +
    `<span class="dk-acts">` +
      ui.button("Watch", { kind: "spruce", size: "s", href: m.href, aria: `Watch the ${m.place.text}`, attrs: "data-dk-watch data-ui" }) +
      ui.button("Dismiss", { kind: "quiet", size: "s", icon: "x", iconOnly: true, cls: "dk-x", aria: "Dismiss", attrs: "data-dk-x data-ui" }) +
    `</span>`;
  const html = (m, desk) => desk ? deskHtml(m) :
    (m.photo ? `<span class="dk-th sg-photo">${imgHtml(m.photo)}</span>` : "") +
    `<span class="dk-tx" aria-live="polite">` +
      `<span class="dk-l1"><span class="dk-who">${ui.dot()}<span class="dk-place">${m.place.html}</span></span>${leaf("dk-bill", m.bill)}${leaf("dk-when", m.when)}</span>` +
      `<span class="dk-l2">${leaf("dk-head", m.head)}</span>` +
    `</span>` +
    `<span class="dk-acts">` +
      ui.button("Watch", { kind: "spruce", size: "s", icon: "play", iconOnly: !desk, href: m.href, aria: `Watch the ${m.place.text}`, attrs: "data-dk-watch data-ui" }) +
      ui.button("Dismiss", { kind: "quiet", size: "s", icon: "x", iconOnly: true, cls: "dk-x", aria: "Dismiss", attrs: "data-dk-x data-ui" }) +
    `</span>`;

  /* ---------- the mounted dock ---------- */
  const S = { shell: null, el: null, pad: null, cur: null, desk: null, shown: false, anim: null, raf: 0, sec: -1, mo: null, tmo: null, ro: null, room: [] };
  const shellOf = () => document.querySelector(".sg-shell[data-shell]");
  /* the top bar's dock slot (core/shell.js parts.topbar): the desktop dock's home */
  const slotOf = () => (S.shell ? S.shell.querySelector(".sg-top [data-dock-slot]") : null);
  const viewOf = () => (S.shell ? S.shell.querySelector("#view, .sg-view") : null);
  const colOf = () => (S.shell ? S.shell.querySelector("[data-scroll-root]") : null);
  const isDesk = () => !!(S.shell && SG.shell && db(() => SG.shell.isDesk(S.shell), false));
  const routeName = () => { const r = db(() => SG.parse(), null); return (r && r.name) || document.body.dataset.route || ""; };

  /* the page's own showing of this room: its live blocks, and every live still of the frame the dock would show */
  const collect = () => {
    const view = viewOf();
    const els = view ? [...view.querySelectorAll(LIVE_BLOCK)] : [];
    const file = S.cur && S.cur.photo ? S.cur.photo.file : null;
    if (view && file) view.querySelectorAll(".sg-still img").forEach((i) => { if (i.getAttribute("src") === file) els.push(i); });
    S.room = els;
    return els;
  };
  /* any of them in view, between the page head and the bottom of the screen */
  const onScreen = (els) => {
    if (!els.length) return false;
    const sr = S.shell.getBoundingClientRect();
    let top = sr.top;
    const col = colOf();
    if (col) top = Math.max(top, col.getBoundingClientRect().top);
    const ph = S.shell.querySelector(".sg-phead");
    if (ph) { const r = ph.getBoundingClientRect(); if (r.height && r.bottom < sr.top + sr.height / 2) top = Math.max(top, r.bottom); }
    return els.some((n) => { const r = n.getBoundingClientRect(); return r.height > 0 && r.bottom > top + 1 && r.top < sr.bottom - 1; });
  };
  /* a sheet, the palette, a menu, or anything else a surface stands in the shell at the layer level (the bill reader) */
  const layerOpen = () => {
    const zl = parseInt(getComputedStyle(S.shell).getPropertyValue("--z-layer"), 10) || 0;
    return [...S.shell.children].some((n) => {
      if (n === S.el || n.classList.contains("sg-app") || n.classList.contains("sg-toasts")) return false;
      if (n.classList.contains("sg-layer")) return true;
      return !!zl && n.getClientRects().length > 0 && (parseInt(getComputedStyle(n).zIndex, 10) || 0) >= zl;
    });
  };
  /* why the dock stays out of sight here, or null */
  const blocked = () => {
    const chrome = document.body.dataset.chrome;
    if (chrome === "none" || chrome === "focus") return "chrome";
    const name = routeName();
    if (NEVER[name]) return name;
    /* a phone on one draft's workbench: the statutory text runs to the capsule and the dock would sit on its lines. The
       desktop pill lives in the top bar, clear of the page, and stays */
    if (!S.desk && name === "drafts" && /^\/draft\//.test((db(() => SG.parse(), null) || {}).path || "")) return "draft workbench";
    if (layerOpen()) return "layer";
    const view = viewOf();
    if (!S.desk && view && view.querySelector(".sg-deck")) return "deck";
    if (onScreen(collect())) return "room on the page";
    if (view && S.cur && S.cur.state === "landed" && S.cur.head && S.cur.head.text) {
      const want = S.cur.head.text.replace(/\u2011/g, "-");
      if ([...view.querySelectorAll(".people-vote")].some((v) => v.textContent && v.textContent.replace(/\u2011/g, "-").includes(want))) return "vote on the page";
    }
    /* a surface's own bar pinned to the bottom of the page keeps that spot */
    if (view && [...view.querySelectorAll(OWN_BAR)].some((n) => n.getClientRects().length)) return "own bar";
    return null;
  };
  L.state = () => ({ model: S.cur, shown: S.shown, blocked: S.shell ? blocked() : "no shell", dismissed: SG.store.get(DISMISSED, null) });

  const q = (sel) => S.el.querySelector(sel);
  const swap = (node, x) => {
    if (!node) return;
    const next = x ? esc(x.text) : "";
    if (x && x.src && x.src.length) { node.setAttribute("data-src", x.src.join(" ")); node.removeAttribute("data-ui"); }
    else { node.removeAttribute("data-src"); node.setAttribute("data-ui", ""); }
    if (S.shown && typeof ui.swapText === "function") return ui.swapText(node, next);
    node.innerHTML = next;
    return null;
  };
  /* the bill number outranks the end of a long place name: where it would drop off line one, the place gives way with an
     ellipsis and the time goes (dock.css, data-tight) */
  const fit = () => {
    if (!S.el || S.el.hidden) return;
    const l1 = q(".dk-l1"), b = q(".dk-bill");
    if (!l1) return;
    l1.removeAttribute("data-tight");
    if (!b || !b.firstChild) return;
    if (b.getBoundingClientRect().top >= l1.getBoundingClientRect().bottom - 1) l1.setAttribute("data-tight", "");
  };
  const turnThumb = (p) => {
    const box = q(".dk-th");
    if (!box) return;
    const imgs = box.querySelectorAll("img");
    const old = imgs[imgs.length - 1];
    const next = SG.h(imgHtml(p));
    if (S.shown && old && typeof ui.turnFrame === "function") ui.turnFrame(old, next, { dur: "dur-2", box });
    else { box.innerHTML = ""; box.appendChild(next); }
  };
  const label = (m) => S.el.setAttribute("aria-label", `Live now: ${m.place.text}`);
  const paint = (m) => {
    const p = S.cur, desk = S.desk;
    home();
    const whole = !p || !S.el.firstChild || S.el.dataset.desk !== String(desk) || p.key !== m.key || !p.photo !== !m.photo;
    if (whole) {
      S.el.innerHTML = html(m, desk);
      S.el.dataset.desk = String(desk);
      S.el.dataset.state = m.state;
      S.el.removeAttribute("data-landed");
      label(m);
      S.cur = m;
      return;
    }
    if (p.place.html !== m.place.html) { const n = q(".dk-place"); if (n) n.innerHTML = m.place.html; label(m); }
    const rolls = [];
    if ((p.when && p.when.text) !== (m.when && m.when.text)) rolls.push(swap(q(".dk-when"), m.when));
    if (p.head.text !== m.head.text) rolls.push(swap(q(".dk-head"), m.head));
    if ((p.bill && p.bill.text) !== (m.bill && m.bill.text)) rolls.push(swap(q(".dk-bill"), m.bill));
    const waits = rolls.filter((r) => r && r.finished).map((r) => r.finished);
    if (waits.length) Promise.all(waits).then(fit, () => {});
    if (p.photo && m.photo && p.photo.file !== m.photo.file) turnThumb(m.photo);
    if (p.href !== m.href) { const a = q("[data-dk-watch]"); if (a) a.setAttribute("href", m.href); }
    if (p.state !== m.state) {
      S.el.dataset.state = m.state;
      /* the vote lands while the dock is in view: the result carries brass for its landing, then rests in ink */
      if (m.state === "landed" && S.shown) S.el.setAttribute("data-landed", ""); else S.el.removeAttribute("data-landed");
    }
    S.cur = m;
  };

  /* arrive from below on the spring with a fade; leave the same way (reduced motion: appear and disappear) */
  const rise = () => parseFloat(getComputedStyle(S.el).getPropertyValue("--dk-rise")) || 0;
  const stopAnim = () => { if (S.anim) { const a = S.anim; S.anim = null; try { a.cancel(); } catch (e) { /* gone */ } } };
  /* a page that has just arrived brings its blocks up in a short run (components/motion.js): the dock comes in as the
     last of that run, never on the same beat as the page */
  const afterPage = () => {
    if (!S.routeAt || typeof performance === "undefined") return 0;
    const left = S.routeAt + ui.motion("rise-span") + ui.motion("rise-step") - performance.now();
    return left > 0 && ui.motion("dur-2") ? Math.round(left) : 0;
  };
  const show = (want) => {
    if (want === S.shown) return;
    S.shown = want;
    stopAnim();
    if (S.pad) { if (want && !S.el.hasAttribute("data-slot")) S.pad.setAttribute("data-on", ""); else S.pad.removeAttribute("data-on"); }
    if (want) {
      /* it lands where it belongs: the glide (dock.css) is for a dock already in view */
      S.el.setAttribute("data-still", "");
      S.el.hidden = false;
      place();
      lift();
      void S.el.offsetWidth;
      S.el.removeAttribute("data-still");
      S.anim = ui.anim(S.el, [{ opacity: 0, transform: `translateY(${rise()}px)` }, { opacity: 1, transform: "translateY(0)" }], { dur: "dur-3", ease: "ease-spring", fill: "backwards", delay: afterPage() });
      return;
    }
    const a = ui.anim(S.el, [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: `translateY(${rise()}px)` }], { dur: "dur-2", ease: "ease-spring", fill: "forwards" });
    if (!a) { S.el.hidden = true; return; }
    S.anim = a;
    const done = () => { if (S.anim !== a) return; S.anim = null; S.el.hidden = true; try { a.cancel(); } catch (e) { /* gone */ } };
    a.finished.then(done, () => {});
  };

  /* desktop: one anchor on every page, the bottom right of the reading column. That is the scroll column's inner right
     edge, or the left edge of the rail when the rail stands as its own column, so the dock no longer drifts with each
     page's own width (P1-3); a pinned side pane (the Bills preview) still keeps it clear */
  /* the dock's parent for this width: the top bar's slot on desktop, the shell (over the tab capsule) on the phone. A switch
     across the breakpoint moves the one element, so its state, dismissal and listeners carry over */
  const home = () => {
    if (!S.el || !S.shell) return;
    const slot = S.desk ? slotOf() : null;
    const parent = slot || S.shell;
    if (S.el.parentNode !== parent) parent.appendChild(S.el);
    if (slot) S.el.setAttribute("data-slot", ""); else S.el.removeAttribute("data-slot");
  };
  const place = () => {
    if (!S.el) return;
    const view = viewOf(), col = colOf();
    if (!S.desk || !view || !col || S.el.hasAttribute("data-slot")) { S.el.style.removeProperty("--dk-r"); return; }
    const sr = S.shell.getBoundingClientRect(), cr = col.getBoundingClientRect(), vr = view.getBoundingClientRect();
    if (!cr.width) { S.el.style.removeProperty("--dk-r"); return; }
    const gap = parseFloat(getComputedStyle(S.el).getPropertyValue("--dk-side")) || 0;
    let right = cr.left + col.clientWidth;
    const rail = col.querySelector(".sg-frame > .sg-rail:not([hidden])");
    if (rail) { const r = rail.getBoundingClientRect(); if (r.width && r.left > cr.left + cr.width / 2) right = Math.min(right, r.left - gap); }
    view.querySelectorAll(SIDE_PANE).forEach((n) => { const r = n.getBoundingClientRect(); if (r.width && r.left > vr.left + vr.width / 2) right = Math.min(right, r.left - gap); });
    S.el.style.setProperty("--dk-r", `${Math.max(0, Math.round(sr.right - right))}px`);
  };
  /* a toast and the dock never share a spot: while a toast stands where the dock rests, the dock rides above it */
  const lift = () => {
    if (!S.el) return;
    const host = S.shell.querySelector(":scope > .sg-toasts");
    let up = 0;
    if (host && !S.el.hasAttribute("data-slot") && host.firstElementChild && !S.el.hidden) {
      const hr = host.getBoundingClientRect();
      const t = host.firstElementChild.getBoundingClientRect();
      const sr = S.shell.getBoundingClientRect();
      const left = sr.left + S.el.offsetLeft, right = left + S.el.offsetWidth;
      const top = sr.top + S.el.offsetTop, bottom = top + S.el.offsetHeight;
      const gap = parseFloat(getComputedStyle(S.el).getPropertyValue("--dk-gap")) || 0;
      if (t.width && t.left < right && t.right > left && hr.bottom > top - gap && hr.top < bottom + gap) up = Math.max(0, Math.round(bottom - hr.top + gap));
    }
    if (up) S.el.style.setProperty("--dk-lift", `${up}px`); else S.el.style.removeProperty("--dk-lift");
  };

  const wanted = () => { const m = S.cur; return !!m && SG.store.get(DISMISSED, null) !== m.key && !blocked(); };
  const gate = () => {
    if (!S.el) return;
    show(wanted());
  };
  const sync = () => {
    if (!mount()) return;
    const desk = isDesk();
    if (desk !== S.desk) { S.desk = desk; home(); if (S.pad && S.shown) { if (S.el.hasAttribute("data-slot")) S.pad.removeAttribute("data-on"); else S.pad.setAttribute("data-on", ""); } }
    const m = L.model();
    if (!m) { S.cur = S.shown ? S.cur : null; S.gone = true; show(false); return; }
    S.gone = false;
    paint(m);
    /* a dock on its way out keeps its place: the new page's column is not its concern (it leaves where it stood) */
    const stays = S.shown && wanted();
    if (stays && S.snap) { S.el.setAttribute("data-still", ""); place(); void S.el.offsetWidth; S.el.removeAttribute("data-still"); }
    else if (stays) place();
    S.snap = false;
    gate();
    lift();
    fit();
  };
  const soon = () => { if (S.raf) return; S.raf = requestAnimationFrame(() => { S.raf = 0; sync(); }); };
  const gateSoon = () => { if (S.raf2) return; S.raf2 = requestAnimationFrame(() => { S.raf2 = 0; if (S.el && !S.gone) { gate(); lift(); } }); };

  const dismiss = () => {
    if (S.cur) SG.store.set(DISMISSED, S.cur.key);
    show(false);
  };
  const onClick = (e) => {
    const t = e.target;
    if (t.closest("[data-dk-x]")) { e.preventDefault(); dismiss(); return; }
    if (t.closest("a, button")) return;
    const a = q("[data-dk-watch]");
    if (a) a.click();
  };

  const watchToasts = () => {
    const host = S.shell.querySelector(":scope > .sg-toasts");
    if (!host || host === S.toastHost) return;
    S.toastHost = host;
    if (S.tmo) S.tmo.disconnect();
    S.tmo = new MutationObserver(() => gateSoon());
    S.tmo.observe(host, { childList: true, attributes: true, attributeFilter: ["class"] });
  };
  const mount = () => {
    const shell = shellOf();
    if (!shell) return false;
    if (S.shell === shell && S.el && S.el.isConnected) { if (S.desk && !S.el.hasAttribute("data-slot")) home(); return true; }
    if (S.mo) S.mo.disconnect();
    if (S.ro) S.ro.disconnect();
    if (S.el) S.el.remove();
    if (S.pad) S.pad.remove();
    S.shell = shell; S.cur = null; S.shown = false; S.toastHost = null;
    S.el = SG.h(`<aside class="dk sg-glass" data-dock hidden></aside>`);
    S.el.addEventListener("click", onClick);
    S.el.addEventListener("animationend", (e) => { if (e.animationName === "dk-land") S.el.removeAttribute("data-landed"); });
    shell.appendChild(S.el);
    /* the page gains the dock's height at its end while the dock is up, so its last rows scroll clear of it (P1-3) */
    const col = colOf();
    if (col) {
      S.pad = SG.h(`<div class="dk-pad" data-ui aria-hidden="true"></div>`);
      col.appendChild(S.pad);
      /* the page's own room scrolls out of view, or back in */
      col.addEventListener("scroll", () => { if (S.room && S.room.length) gateSoon(); }, { passive: true });
    }
    S.mo = new MutationObserver(() => { watchToasts(); gateSoon(); });
    S.mo.observe(shell, { childList: true });
    watchToasts();
    if (window.ResizeObserver) { S.ro = new ResizeObserver(() => { S.snap = true; soon(); }); S.ro.observe(shell); }
    return true;
  };

  /* ---------- listening ---------- */
  SG.on("route", () => { S.routeAt = typeof performance !== "undefined" ? performance.now() : 0; sync(); soon(); setTimeout(gateSoon, 360); });
  SG.on("arrived", gateSoon);
  SG.on("handoff", gateSoon);
  SG.on("theme", gateSoon);
  SG.on("follows", soon);
  SG.on("features", soon);
  SG.on("tick", (e) => {
    /* the replay wound back: what went by can go live again, so a dismissal no longer stands */
    if (e && e.prev != null && e.now != null && e.now < e.prev - 1000 && SG.store.get(DISMISSED, null)) SG.store.set(DISMISSED, null);
    const sec = Math.floor(SG.clock.now() / 1000);
    if (sec === S.sec) return;
    S.sec = sec;
    sync();
  });
})();
