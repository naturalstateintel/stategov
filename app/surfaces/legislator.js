/* #/legislator/:id (and #/person/:id, which core/sg.js sends here): one member of the General Assembly on the clock.
   W106D, the profile hub: the head (portrait, name, seat, the one Follow and alerts control, the ArkLeg page, Print),
   four summary tiles that jump to their sections, what they are doing now, the moments ready to clip as frames in one
   sideways row per committee, the bills they sponsor in the picked session (the live session first) drawn as the Bills
   list draws a bill, their roll calls with every part a link, the team layer (Team call, Demo) and their committees.
   Phone: a pushed page with Back. Desktop: the reading column plus the rail (their next items, then the record); from
   1024 to 1279 the rail folds in under the head. Re-renders on each clock tick in place. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const gateClips = () => !!(SG.features && typeof SG.features.isCommercialGate === "function" && SG.features.isCommercialGate("clips"));
  const msOf = (at) => SG.time.ms(at);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("legislator:", e && e.message); return fallback; }
  };
  const ids = (...xs) => (typeof ui.ids === "function" ? ui.ids(...xs) : []);
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const srcAttr = (xs) => { const l = ids(xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : ""; };
  const legDay = (at) => (at ? String(SG.time.date(at) || "").replace(/^[A-Z][a-z]{2}, /, "") : "");
  const legExcerpt = (t, n = 96) => {
    const s = String(t || "").replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, s.lastIndexOf(" ", n) > 40 ? s.lastIndexOf(" ", n) : n) + "…" : s;
  };
  const initialsOf = (p) => {
    const parts = String((p && (p.name || p.full_name || p.display_name)) || "").replace(/^(Sen\.|Rep\.)\s+/i, "").trim().split(/\s+/).filter(Boolean);
    return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : (parts[0] || "?").slice(0, 2).toUpperCase();
  };
  /* W106J-C: unified split pill when following (Following + Alerts level in one seamless pill); crisp primary button when off */
  const renderFollow = (p) => {
    const level = db(() => SG.db.followLevel(p.id), null) || "Off";
    const on = level === "All" || level === "Major";
    const name = p.display_name || p.name || "";
    if (!on) {
      return `<div class="leg-fol" data-leg-follow="${esc(p.id)}">` +
        `<button type="button" class="sg-btn sg-btn--primary sg-btn--s leg-fol-b" data-leg-fol aria-pressed="false" aria-label="${esc(`Follow ${name}`)}" data-ui>${ui.icon("plus")}<span>Follow</span></button></div>`;
    }
    return `<div class="leg-fol leg-fol--split is-on" data-leg-follow="${esc(p.id)}" role="group" aria-label="${esc(`Following ${name}`)}">` +
      `<button type="button" class="leg-fol-part" data-leg-fol aria-pressed="true" aria-label="${esc(`Following ${name}`)}" data-ui>${ui.icon("check")}<span>Following</span></button>` +
      `<span class="leg-fol-sep" aria-hidden="true"></span>` +
      `<label class="leg-fol-pick"><span class="dir-vh" data-ui>${esc(`Alerts for ${name}`)}</span>` +
      `<select class="leg-fol-sel" data-leg-alerts aria-label="${esc(`Alerts for ${name}`)}" data-ui>` +
      `<option value="All"${level === "All" ? " selected" : ""}>Alerts: all moves</option>` +
      `<option value="Major"${level === "Major" ? " selected" : ""}>Alerts: major only</option>` +
      `</select>${ui.icon("chev", "leg-fol-chev")}</label></div>`;
  };
  const renderHead = (v) => {
    const html = ui.legHead(v);
    if (!html || !v || !v.p) return html;
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    const old = tmp.querySelector(".leg-fol");
    if (old) old.outerHTML = renderFollow(v.p);
    return tmp.innerHTML;
  };
  const avatarMarkup = (p) => {
    const av = p && p.portrait && (p.portrait.thumb || p.portrait.file || p.portrait.full);
    if (av) return `<img class="leg-clipc-av" src="${esc(av)}" alt="" loading="lazy" decoding="async"${srcAttr(p.portrait.src)}>`;
    return `<span class="leg-clipc-av leg-clipc-av--i" aria-hidden="true">${esc(initialsOf(p))}</span>`;
  };
  const slateThumbInner = (it, p, quote, when) =>
    `<span class="leg-clipc-slide" aria-hidden="true"></span>` +
    `<span class="leg-clipc-top leg-clipc-top--slate">` +
      `<span class="leg-clipc-who">${avatarMarkup(p)}` +
        `<span class="leg-clipc-meta">` +
          `<span class="leg-clipc-cm"${tag(it.gsrc)}>${esc(it.group || "Hearing")}</span>` +
          (!it.confirmed
            ? `<span class="leg-clipc-badge" data-ui>Voice match</span>`
            : (when ? `<span class="leg-clipc-date"${tag(it.src)}>${esc(when)}</span>` : "")) +
        `</span>` +
      `</span>` +
      `<span class="leg-clipc-end">` +
        `<span class="leg-clipc-dur"${tag(it.src)}>${esc(SG.time.mmss(it.dur))}</span>` +
        `<span class="leg-clipc-play" aria-hidden="true">${ui.icon("play")}</span>` +
      `</span>` +
    `</span>` +
    (quote ? `<q class="leg-clipc-q" data-verbatim${tag(it.src)}>${esc(quote)}</q>` : "");
  const clipCardHTML = (it, p) => {
    const quote = legExcerpt(it.text, 96);
    const when = it.at ? legDay(it.at) : "";
    const playHref = it.play || it.clip;
    const hasStill = !!it.still;
    const thumbInner = hasStill
      ? `<img class="leg-clipc-img" src="${esc(it.still)}" alt="" loading="lazy" decoding="async"${srcAttr(it.ssrc)}>` +
        `<span class="leg-clipc-top">${it.confirmed ? "" : `<span class="leg-clipc-badge" data-ui>Voice match</span>`}<span class="leg-clipc-dur"${tag(it.src)}>${esc(SG.time.mmss(it.dur))}</span></span>` +
        `<span class="leg-clipc-play" aria-hidden="true">${ui.icon("play")}</span>` +
        (quote ? `<q class="leg-clipc-q" data-verbatim${tag(it.src)}>${esc(quote)}</q>` : "")
      : slateThumbInner(it, p, quote, when);
    const clipAct = can("clips") && allow(it.clip)
      ? `<a class="sg-btn sg-btn--clip sg-btn--s leg-clipc-act" href="${esc(it.clip)}" data-ui>${ui.icon("clip")}<span>Clip</span></a>`
      : gateClips()
        ? `<button type="button" class="sg-btn sg-btn--clip sg-btn--s leg-clipc-act" data-clip-act="upgrade" data-ui>${ui.icon("clip")}<span>Clip</span></button>`
        : `<a class="sg-btn sg-btn--secondary sg-btn--s leg-clipc-act" href="${esc(playHref)}" data-ui>${ui.icon("play")}<span>Watch</span></a>`;
    return `<li class="leg-clipc${hasStill ? "" : " leg-clipc--slate"}" data-clip-key="${esc(it.key)}">` +
      `<a class="leg-clipc-th${hasStill ? " leg-clipc-th--still" : " leg-clipc-th--slate"}" href="${esc(playHref)}">${thumbInner}</a>` +
      `<div class="leg-clipc-f"><span class="leg-clipc-when"${tag(it.src)}>${esc(when)}</span>${clipAct}</div></li>`;
  };
  const renderClips = (v, o = {}, map) => {
    if (!can("watch")) return "";
    const items = o.clips || [];
    if (map) {
      map.clear();
      for (const it of items) map.set(String(it.key), it);
    }
    const head = `<div class="leg-sec-h"><h2 class="leg-h2" data-ui>Ready to clip</h2>${items.length ? `<span class="leg-count"${tag(items.map((i) => i.src))}>${items.length}</span>` : ""}</div>`;
    if (!items.length) return head + `<p class="people-quiet" data-ui>${esc(o.loading ? "Loading moments" : "No moments on video yet.")}</p>`;
    const by = new Map();
    for (const it of items) {
      if (!by.has(it.group)) by.set(it.group, { name: it.group, src: it.gsrc, items: [] });
      by.get(it.group).items.push(it);
    }
    return head + [...by.values()].map((g, gi) =>
      `<section class="leg-reel" aria-label="${esc(g.name)}"><div class="leg-reel-h"><h3${tag(g.src)}>${esc(g.name)}</h3><span class="leg-reel-n"${tag(g.items.map((i) => i.src))}>${g.items.length}</span>` +
      `<span class="leg-reel-nav"><button type="button" class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s" data-leg-reel="-1" aria-label="${esc(`Earlier moments, ${g.name}`)}">${ui.icon("back")}</button>` +
      `<button type="button" class="sg-btn sg-btn--quiet sg-btn--icon sg-btn--s" data-leg-reel="1" aria-label="${esc(`More moments, ${g.name}`)}">${ui.icon("chev-r")}</button></span></div>` +
      `<ol class="leg-reel-row" role="list" data-leg-reel-row="${gi}" data-fade="none">${g.items.map((it) => clipCardHTML(it, v.p)).join("")}</ol></section>`).join("");
  };

  SG.surface("legislator", {
    routes: ["/legislator/:id"],
    render(route, root) {
      const L = SG.lane && SG.lane.people;
      const id = route.params.id;
      const first = L ? db(() => L.member(id), null) : null;
      if (!L || !first) {
        if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/people");
        root.innerHTML = `<div class="people-page">` +
          ui.empty({ icon: "person", title: "Legislator not found", body: "Find them in People or search the record.", actions: [{ label: "People", href: "#/people", icon: "person" }, { label: "Search", href: "#/search", icon: "search" }] }) + `</div>`;
        return { title: "Legislator", tab: "people" };
      }
      const p = first.p;
      let live = true;
      /* the clip service's passages for this member, once it answers; until then (and without it) the record's own */
      let api = null, apiBusy = false;
      const clipsMap = new Map();
      /* the picked session of Bills sponsored: the address carries it (?session=2026F), the live session otherwise */
      let session = SG.sessions && SG.sessions.code ? SG.sessions.code((route.query || {}).session) || ((route.query || {}).session === "all" ? "all" : "") : "";
      const clipsOf = (v) => db(() => L.clipReady(v, api), []) || [];
      let onRail = () => {};
      const page = L.page(root, {
        cls: "people-page--member people-page--hub",
        /* rule 39: from 1024 to 1279 the folded rail sits below the page's own content */
        order: ["head", "tiles", "now", "railphone", "clips", "bills", "votes", "counts", "committees", "fold"],
        teamSections: ["counts"],
        view: () => db(() => { const v = L.member(id); if (v) { v.voice = L.voiceOf ? L.voiceOf(v.p) : []; v.clips = clipsOf(v); } return v; }, null),
        landed: (v, prev, cur) => {
          const out = [];
          const between = (at) => at && msOf(at) > prev && msOf(at) <= cur;
          for (const x of v.votes) if (between(x.at)) out.push([x.ref, msOf(x.at)]);
          for (const k of v.counts) if (k.actual && between(k.actual.at)) out.push([k.ref, msOf(k.actual.at)]);
          return out;
        },
        sections: {
          head: (c) => renderHead(c.view),
          tiles: (c) => ui.legTiles(c.view, { session, clips: c.view.clips }),
          /* live or speaking shows at every width; the next item is phone-only (the rail carries it on desktop) */
          now: (c) => {
            const n = c.view.now;
            /* OWN-E56: a member excused from today's roll call is not shown as in the room */
            const t = SG.clock.now();
            const ex = (c.view.votes || []).find((x) => x && x.pos === "excused" && x.at && Date.parse(x.at) <= t && t - Date.parse(x.at) < 12 * 3600e3);
            if (n && n.kind !== "next") return ex && n.floor ? "" : ui.peopleNow(n, { excused: ex || null });
            return ui.peopleNow(n, { cls: "people-only-phone", empty: "", phone: true });
          },
          /* phone: the rail's next meetings and record drop in after the tiles (the desktop rail carries them) */
          railphone: (c) => {
            const v = c.view;
            const html = ui.legRail(v, L.nextFor(v.p, v.committees, 24 * 45));
            return html ? `<div class="people-only-phone leg-rail-phone">${html}</div>` : "";
          },
          clips: (c) => renderClips(c.view, { clips: c.view.clips, loading: apiBusy }, clipsMap),
          bills: (c) => ui.legBills(c.view, { session }),
          votes: (c) => ui.legVotes(c.view, { landed: c.landed }),
          /* the team layer: counts, who holds them, notes (strip stale Demo pill when a real signed-in user views profile chrome) */
          counts: (c) => {
            if (!can("whip")) return "";
            let html = ui.peopleCounts(c.view, { landed: c.landed, trail: true });
            if (SG.account && html) {
              const tmp = document.createElement("div");
              tmp.innerHTML = html;
              tmp.querySelectorAll(".sg-flag--demo").forEach((el) => el.remove());
              tmp.querySelectorAll('[data-mark="demo"]').forEach((el) => el.removeAttribute("data-mark"));
              html = tmp.innerHTML;
            }
            return `<div class="leg-sec-h"><h2 class="leg-h2" data-ui>Team call</h2></div>` + html;
          },
          committees: (c) => ui.legCommittees(c.view, { open: c.open }),
        },
        rail: (c) => {
          const v = c.view;
          return ui.legRail(v, L.nextFor(v.p, v.committees, 24 * 45));
        },
      });
      /* W106J-C: keep horizontal carousel fade masks and prev/next button states synced with scroll and width */
      let reelRaf = 0;
      const syncReel = (row) => {
        if (!row) return;
        const max = Math.max(0, row.scrollWidth - row.clientWidth);
        const left = row.scrollLeft > 4;
        const right = max > 4 && row.scrollLeft < max - 4;
        const fade = left && right ? "both" : right ? "right" : left ? "left" : "none";
        if (row.getAttribute("data-fade") !== fade) row.setAttribute("data-fade", fade);
        const reel = row.closest(".leg-reel");
        const nav = reel && reel.querySelector(".leg-reel-nav");
        if (nav) {
          nav.hidden = max <= 4;
          const prev = nav.querySelector('[data-leg-reel="-1"]');
          const next = nav.querySelector('[data-leg-reel="1"]');
          if (prev) prev.disabled = !left;
          if (next) next.disabled = !right;
        }
      };
      const syncAllReels = () => {
        reelRaf = 0;
        if (!live) return;
        root.querySelectorAll(".leg-reel-row").forEach(syncReel);
      };
      const scheduleReels = () => {
        if (!reelRaf && live) reelRaf = requestAnimationFrame(syncAllReels);
      };
      scheduleReels();
      const C = SG.clipapi;
      if (C && can("clips") && can("watch") && db(() => C.available() && C.signedIn(), false) && p.legislator_id) {
        apiBusy = true;
        C.member(p.legislator_id).then((r) => {
          if (!live) return;
          apiBusy = false;
          api = (r && r.moments) || [];
          page.update(["tiles", "clips"]);
          scheduleReels();
        }, () => { if (!live) return; apiBusy = false; page.update(["clips"]); scheduleReels(); });
      }
      const jumpTo = (section) => {
        const name = section === "team" ? "counts" : section;
        const box = root.querySelector(`[data-people-sec="${name}"]`);
        if (!box || box.hidden) return;
        const heading = box.querySelector("h2") || box;
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      };
      const keepFocus = (sel) => { const el = root.querySelector(sel); if (el) el.focus({ preventScroll: true }); };
      /* the control is redrawn in place, so the toast is not anchored to it (an anchor holds room open under its button) */
      const follow = (level) => {
        if (SG.actions && typeof SG.actions.follow === "function") SG.actions.follow(p.id, level, { target: p.id });
        else db(() => SG.db.follow(p.id, level), null);
        page.update(["head"]);
      };
      const onClick = (e) => {
        const t0 = e.target && e.target.closest ? e.target : null;
        if (!t0) return;
        if (t0.closest("[data-leg-print]") && root.contains(t0)) {
          e.preventDefault();
          try { window.print(); } catch (x) { /* print unavailable */ }
          return;
        }
        const fb = t0.closest("[data-leg-fol]");
        if (fb && root.contains(fb)) {
          e.preventDefault();
          follow(fb.getAttribute("aria-pressed") === "true" ? "Off" : "All", fb);
          keepFocus("[data-leg-fol]");
          return;
        }
        const rb = t0.closest("[data-leg-reel]");
        if (rb && root.contains(rb)) {
          e.preventDefault();
          const row = rb.closest(".leg-reel")?.querySelector(".leg-reel-row");
          if (row) {
            row.scrollBy({ left: Number(rb.getAttribute("data-leg-reel")) * Math.max(240, row.clientWidth * 0.8), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
            scheduleReels();
          }
          return;
        }
        const t = t0.closest("[data-leg-cms], [data-leg-jump]");
        if (!t || !(root.contains(t) || (t.closest(".sg-rail") && document.contains(t)))) return;
        e.preventDefault();
        if (t.hasAttribute("data-leg-jump")) { jumpTo(t.dataset.legJump); return; }
        const o = page.ctx.open;
        o.cms = !o.cms;
        page.update(["committees"]);
        keepFocus("[data-leg-cms]");
      };
      const onChange = (e) => {
        const t = e.target;
        if (!t || !t.matches || !root.contains(t)) return;
        if (t.matches("[data-leg-alerts]")) { follow(t.value === "Major" ? "Major" : "All", t); keepFocus("[data-leg-alerts]"); return; }
        if (t.matches("[data-leg-session]")) {
          session = t.value;
          page.update(["tiles", "bills"]);
          /* the pick rides in the address, so a reload or a shared link opens the same session */
          const q = new URLSearchParams(location.hash.split("?")[1] || "");
          if (session === L.sessionOf(page.ctx.view.sponsorship, "")) q.delete("session"); else q.set("session", session);
          try { history.replaceState(history.state, "", `#${route.path}${q.size ? "?" + q : ""}`); SG._current = location.hash; } catch (x) { /* history throttled */ }
          keepFocus("[data-leg-session]");
        }
      };
      /* W106J-C: a video still that fails to load falls back cleanly to the dark studio slate card, never a stretched face */
      const onMiss = (e) => {
        const img = e.target;
        if (!img || !img.matches || !img.matches(".leg-clipc-img")) return;
        const card = img.closest(".leg-clipc");
        const th = img.closest(".leg-clipc-th");
        if (!card || !th) { img.remove(); return; }
        const it = clipsMap.get(card.getAttribute("data-clip-key") || "");
        card.classList.add("leg-clipc--slate");
        th.classList.remove("leg-clipc-th--still");
        th.classList.add("leg-clipc-th--slate");
        if (it) {
          th.innerHTML = slateThumbInner(it, p, legExcerpt(it.text, 96), it.at ? legDay(it.at) : "");
        } else {
          img.remove();
          if (!th.querySelector(".leg-clipc-slide")) th.insertAdjacentHTML("afterbegin", '<span class="leg-clipc-slide" aria-hidden="true"></span>');
        }
      };
      const onReelScroll = (e) => {
        const row = e.target;
        if (row && row.classList && row.classList.contains("leg-reel-row")) syncReel(row);
      };
      let ro = null;
      if (window.ResizeObserver) {
        ro = new ResizeObserver(scheduleReels);
        ro.observe(root);
      }
      root.addEventListener("error", onMiss, true);
      root.addEventListener("scroll", onReelScroll, true);
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      onRail = (e) => {
        const t = e.target && e.target.closest ? e.target.closest(".sg-rail [data-leg-jump]") : null;
        if (!t) return;
        e.preventDefault();
        jumpTo(t.dataset.legJump);
      };
      document.addEventListener("click", onRail);
      /* paper carries every seat: printing opens the committees fold, and it closes again after the dialog */
      let prior = null;
      const onBeforePrint = () => {
        if (prior) return;
        const o = page.ctx.open;
        prior = { cms: !!o.cms };
        if (prior.cms) return;
        o.cms = true;
        page.update(["committees"]);
      };
      const onAfterPrint = () => {
        if (!prior) return;
        const o = page.ctx.open, was = prior;
        prior = null;
        if (!!o.cms === was.cms) return;
        o.cms = was.cms;
        page.update(["committees"]);
      };
      window.addEventListener("beforeprint", onBeforePrint);
      window.addEventListener("afterprint", onAfterPrint);
      /* a mark set on a count elsewhere shows in this page's trail; a follow changed elsewhere (Undo, the sidebar) shows in the head */
      const offCount = SG.on("count:change", () => page.update(["counts"]));
      const offFollow = SG.on("follows", () => page.update(["head"]));
      const cleanup = () => {
        live = false;
        if (reelRaf) cancelAnimationFrame(reelRaf);
        if (ro) ro.disconnect();
        root.removeEventListener("error", onMiss, true);
        root.removeEventListener("scroll", onReelScroll, true);
        root.removeEventListener("click", onClick);
        root.removeEventListener("change", onChange);
        document.removeEventListener("click", onRail);
        window.removeEventListener("beforeprint", onBeforePrint);
        window.removeEventListener("afterprint", onAfterPrint);
        if (typeof offCount === "function") offCount();
        if (typeof offFollow === "function") offFollow();
        if (page.cleanup) page.cleanup();
      };
      const shown = (L.bare && L.bare(p)) || p.name;
      /* a pushed page: Back sits in the phone header (SG.shell.back); the sidebar carries the way out on desktop */
      if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/people");
      /* rule 45: the phone bar names the member with their title ("Sen. Fredrick Love"); the page h1 keeps the bare name */
      if (SG.shell && typeof SG.shell.title === "function") SG.shell.title(p.display_name || shown, p.src);
      return { title: shown, tab: "people", cleanup };
    },
  });
})();
