/* #/legislator/:id: one member of the General Assembly on the clock.
   Head (portrait, name, seat, Follow), what they are doing now, their moments on video, roll calls with their
   position, the team layer ("On your counts", Demo), committees and sponsored bills (OWN-O49: no row for the parts this
   replay does not carry).
   Phone: a pushed page with Back. Desktop: the reading column plus the rail (their next items, then the next
   two hours); from 1024 to 1279 the rail folds in under the head. Re-renders on each clock tick in place. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const can = (k) => (SG.can ? SG.can(k) : true);
  const msOf = (at) => SG.time.ms(at);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("legislator:", e && e.message); return fallback; }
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
      let onRail = () => {};
      const page = L.page(root, {
        cls: "people-page--member",
        /* the head (portrait, name, seat) leads the page at every minute; the latest moment follows it */
        /* rule 39: from 1024 to 1279 the folded rail sits below the page's own content */
        order: ["head", "jump", "hero", "now", "railphone", "said", "votes", "counts", "committees", "fold"],
        teamSections: ["counts"],
        view: () => db(() => { const v = L.member(id); if (v) v.voice = L.voiceOf ? L.voiceOf(v.p) : []; return v; }, null),
        landed: (v, prev, cur) => {
          const out = [];
          const between = (at) => at && msOf(at) > prev && msOf(at) <= cur;
          for (const x of v.votes) if (between(x.at)) out.push([x.ref, msOf(x.at)]);
          for (const m of v.moments) if (between(m.ends_at)) out.push([m.id, msOf(m.ends_at)]);
          for (const k of v.counts) if (k.actual && between(k.actual.at)) out.push([k.ref, msOf(k.actual.at)]);
          return out;
        },
        sections: {
          /* redesign B: the person, their gavels in the byline, Follow; then a jump bar over the sections */
          head: (c) => ui.legHead(c.view),
          jump: (c) => ui.legJump(c.view, (c.view.moments || []).length + (c.view.voice || []).length),
          /* the member's latest confirmed moment on video, the quote on a scrim */
          hero: (c) => (L.hero ? L.hero(c.view) : ""),
          /* live or speaking shows at every width; the next item is phone-only (the rail carries it on desktop) */
          now: (c) => {
            const n = c.view.now;
            /* OWN-E56: a member excused from today's roll call is not shown as in the room */
            const t = SG.clock.now();
            const ex = (c.view.votes || []).find((x) => x && x.pos === "excused" && x.at && Date.parse(x.at) <= t && t - Date.parse(x.at) < 12 * 3600e3);
            if (n && n.kind !== "next") return ex && n.floor ? "" : ui.peopleNow(n, { excused: ex || null });
            return ui.peopleNow(n, { cls: "people-only-phone", empty: "", phone: true });
          },
          /* phone: the rail's next meetings and record drop in after the head (the desktop rail carries them) */
          railphone: (c) => {
            const v = c.view;
            const html = ui.legRail(v, L.nextFor(v.p, v.committees, 24 * 45), { said: (v.moments || []).length + (v.voice || []).length });
            return html ? `<div class="people-only-phone leg-rail-phone">${html}</div>` : "";
          },
          /* SG-17: confirmed moments and the passages the speaker ID matched to their voice, the unconfirmed ones badged */
          said: (c) => {
            const v = c.view;
            const hm = L.heroMoment ? L.heroMoment(v) : null;
            const moments = hm ? v.moments.filter((m) => m.id !== hm.m.id) : v.moments;
            return ui.legSaid({ ...v, moments }, { voice: v.voice, open: c.open });
          },
          votes: (c) => ui.legVotes(c.view, { landed: c.landed }),
          /* the team layer: counts, who holds them, notes (Demo) */
          counts: (c) => (can("whip") ? `<div class="leg-sec-h"><h2 class="leg-h2" data-ui>Team call</h2></div>` + ui.peopleCounts(c.view, { landed: c.landed, trail: true }) : ""),
          committees: (c) => ui.legCommittees(c.view, { open: c.open }),
        },
        rail: (c) => {
          const v = c.view;
          const mine = L.nextFor(v.p, v.committees, 24 * 45);
          return ui.legRail(v, mine, { said: (v.moments || []).length + (v.voice || []).length });
        },
      });
      const jumpTo = (section) => {
        const name = section === "team" ? "counts" : section;
        const box = [root.querySelector(`[data-people-sec="${name}"]`), name === "said" ? root.querySelector('[data-people-sec="hero"]') : null].find((b) => b && !b.hidden);
        if (!box) return;
        const heading = box.querySelector("h2") || box;
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        box.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      };
      /* row opens, Show all, committee Show all and the jump bar; open state lasts for this visit to the page */
      const onCms = (e) => {
        if (e.target && e.target.closest && e.target.closest("[data-leg-print]") && root.contains(e.target)) {
          e.preventDefault();
          try { window.print(); } catch (x) { /* print unavailable */ }
          return;
        }
        const t = e.target && e.target.closest ? e.target.closest("[data-leg-cms], [data-leg-said], [data-leg-row], [data-leg-jump]") : null;
        if (!t || !(root.contains(t) || (t.closest(".sg-rail") && document.contains(t)))) return;
        e.preventDefault();
        const o = page.ctx.open;
        if (t.hasAttribute("data-leg-jump")) {
          /* the underline tab bar marks the section it jumped to */
          t.closest(".leg-jump")?.querySelectorAll("[data-leg-jump]").forEach((x) => {
            if (x === t) x.setAttribute("aria-current", "true");
            else x.removeAttribute("aria-current");
          });
          jumpTo(t.dataset.legJump);
          return;
        }
        if (t.hasAttribute("data-leg-cms")) { o.cms = !o.cms; page.update(["committees"]); }
        else if (t.hasAttribute("data-leg-said")) { o.said = !o.said; page.update(["said"]); }
        else { const rid = t.getAttribute("data-leg-row"); o.row = o.row === rid ? null : rid; page.update(["said"]); }
        const sel = t.hasAttribute("data-leg-row") ? `[data-leg-row="${CSS.escape(t.getAttribute("data-leg-row"))}"]` : t.hasAttribute("data-leg-cms") ? "[data-leg-cms]" : "[data-leg-said]";
        const nb = root.querySelector(sel);
        if (nb) nb.focus();
      };
      root.addEventListener("click", onCms);
      onRail = (e) => {
        const t = e.target && e.target.closest ? e.target.closest(".sg-rail [data-leg-jump]") : null;
        if (!t) return;
        e.preventDefault();
        jumpTo(t.dataset.legJump);
      };
      document.addEventListener("click", onRail);
      /* paper carries every remark and every seat: printing opens both folds, and they close again after the dialog */
      let prior = null;
      const onBeforePrint = () => {
        if (prior) return;
        const o = page.ctx.open;
        prior = { cms: !!o.cms, said: !!o.said };
        if (prior.cms && prior.said) return;
        o.cms = true; o.said = true;
        page.update(["said", "committees"]);
      };
      const onAfterPrint = () => {
        if (!prior) return;
        const o = page.ctx.open, was = prior;
        prior = null;
        if (!!o.cms === was.cms && !!o.said === was.said) return;
        o.cms = was.cms; o.said = was.said;
        page.update(["said", "committees"]);
      };
      window.addEventListener("beforeprint", onBeforePrint);
      window.addEventListener("afterprint", onAfterPrint);
      /* a mark set on a count elsewhere shows in this page's trail */
      const offCount = SG.on("count:change", () => page.update(["counts"]));
      const cleanup = () => {
        root.removeEventListener("click", onCms);
        document.removeEventListener("click", onRail);
        window.removeEventListener("beforeprint", onBeforePrint);
        window.removeEventListener("afterprint", onAfterPrint);
        if (typeof offCount === "function") offCount();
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
