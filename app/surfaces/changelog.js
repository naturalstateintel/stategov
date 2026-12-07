/* #/changelog: "What's new". Every release note, newest first, laid out like a product changelog: the date in a left
   column (above the title on a phone), then the kind, the title, a one-line summary, one main screenshot and a bulleted
   list, each line opening with a bold lead and some carrying a small cropped screenshot. Entries are data (app/data/changelog/<id>/entry.json plus PNGs, built into
   data/changelog/index.js by scripts/changelog/build.mjs); the email digest reads the same files.

   "New" is device-local: SG.store "changelog_seen" holds the newest entry id this reader has opened the page on. With
   nothing stored yet, entries dated in the last 14 days (by the wall clock, not the clock) count as new. The count
   rides on What's new in the You panel and the Menu sheet ([data-changelog-n]). Opening the page marks everything seen,
   after the page has drawn its marks, so this visit still shows what was new. A synced unread state would need the
   platform to store the seen id per person; until then each device keeps its own. */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);

  const FRESH_DAYS = 14;
  const entries = () => (Array.isArray(window.__CHANGELOG__) ? window.__CHANGELOG__ : []);
  const seen = () => SG.store.get("changelog_seen", null);
  const isNew = (e, mark = seen()) => (mark ? e.id > mark : Date.now() - Date.parse(`${e.date}T12:00:00-06:00`) < FRESH_DAYS * 864e5);
  const unseen = () => entries().filter((e) => isNew(e)).length;

  /* the count beside What's new in the You panel and the Menu sheet, the same badge the Alerts count uses */
  const badge = () => {
    const n = unseen();
    return n ? `<span class="sg-nav-n" data-changelog-n data-ui aria-label="${n} new">${n}</span>` : `<span class="sg-nav-n" data-changelog-n data-ui hidden></span>`;
  };
  const paintCounts = () => {
    const n = unseen();
    document.querySelectorAll("[data-changelog-n]").forEach((el) => {
      el.hidden = !n; el.textContent = n ? String(n) : "";
      if (n) el.setAttribute("aria-label", `${n} new`); else el.removeAttribute("aria-label");
    });
  };
  const markSeen = () => {
    const top = entries()[0];
    if (!top || seen() === top.id) return;
    SG.store.set("changelog_seen", top.id);
    paintCounts();
    SG.emit("changelog", { seen: top.id });
  };
  SG.changelog = { entries, unseen, badge, paintCounts, markSeen };

  const TICK = { Feature: "spruce", Improvement: "slate", Fix: "walnut" };

  /* a cropped screenshot, shown at its own size (captured at 2x) up to the column width; the phone capture under 700px
     when the shot has one; a tap opens the full image. The main one (hero) fills the column. */
  const PHONE_SHOT = "(max-width: 700px)";
  const figure = (s, hero) => {
    const img = `<img src="${esc(s.src)}" alt="${esc(s.alt)}" width="${Math.round(s.w / 2)}" height="${Math.round(s.h / 2)}" loading="lazy" decoding="async">`;
    const pic = s.phone_src
      ? `<picture><source media="${PHONE_SHOT}" srcset="${esc(s.phone_src)}" width="${Math.round(s.phone_w / 2)}" height="${Math.round(s.phone_h / 2)}">${img}</picture>`
      : img;
    return `<figure class="cl-shot${hero ? " cl-shot--hero" : ""}${s.phone_src ? " cl-shot--dual" : ""}">` +
      `<a class="cl-shot-a" href="${esc(s.src)}" target="_blank" rel="noopener" data-cl-shot="${esc(s.name)}">${pic}</a></figure>`;
  };

  const entry = (e, fresh) => {
    const src = `changelog:${e.id}`;
    SG.prov[src] = {
      kind: "asset", title: e.title,
      url: new URL(`data/changelog/${encodeURIComponent(e.id)}/entry.json`, document.baseURI).href,
    };
    return `<article data-src="${esc(src)}" class="cl-e" id="cl-${esc(e.id)}" data-cl-entry="${esc(e.id)}"${fresh ? " data-cl-new" : ""}>` +
    `<div class="cl-e-side"><time class="cl-e-date" datetime="${esc(e.date)}">${esc(SG.time.long(`${e.date}T12:00:00-06:00`))}</time>` +
    (fresh ? `<span class="cl-new" data-ui><span class="cl-new-dot" aria-hidden="true"></span>New</span>` : "") + `</div>` +
    `<div class="cl-e-main">` +
    `<span class="sg-kind cl-e-kind"><i class="sg-tick sg-tick--${TICK[e.kind] || "slate"}" aria-hidden="true"></i><span>${esc(e.kind)}</span></span>` +
    `<h2 class="cl-e-t">${esc(e.title)}</h2>` +
    `<p class="cl-e-sum">${esc(e.summary)}</p>` +
    (e.hero ? figure(e.hero, true) : "") +
    `<ul class="cl-items">${e.items.map((it) =>
      `<li class="cl-item"><p class="cl-item-t"><strong>${esc(it.lead)}</strong> ${esc(it.text)}</p>${(it.shots || []).map((x) => figure(x)).join("")}</li>`).join("")}</ul>` +
    `</div></article>`;
  };

  SG.surface("changelog", {
    routes: ["/changelog"],
    render(route, root) {
      if (SG.shell && SG.shell.back) SG.shell.back("#/today");
      const list = entries(), mark = seen();
      const body = list.length
        ? list.map((e) => entry(e, isNew(e, mark))).join("")
        : ui.empty({ icon: "again", title: "Nothing here yet" });
      root.innerHTML = ui.page({ title: "What's new", wide: true, cls: "cl", body });
      if (ui.wire) ui.wire(root);
      const phone = matchMedia(PHONE_SHOT);
      const syncShotLinks = () => {
        for (const link of root.querySelectorAll(".cl-shot--dual .cl-shot-a")) {
          link.href = phone.matches ? link.querySelector("source").srcset : link.querySelector("img").src;
        }
      };
      syncShotLinks();
      phone.addEventListener("change", syncShotLinks);
      /* #/changelog?e=<id> opens at that entry */
      const at = route && route.query && route.query.e;
      const to = at && document.getElementById(`cl-${at}`);
      if (to) requestAnimationFrame(() => to.scrollIntoView({ block: "start" }));
      markSeen();
      return { title: "What's new", tab: "changelog", cleanup: () => phone.removeEventListener("change", syncShotLinks) };
    },
  });
})();
