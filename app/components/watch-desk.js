/* The queue owns its filter and scroll position. Selecting a row only replaces the theater. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  SG.lane.watchDesk = {
    render(root, entries, { thumb, select, selected }) {
      const groups = new Map();
      for (const item of entries) {
        const label = item.bill ? item.bill.split(":").pop() : item.room;
        const key = item.bill || "room:" + label.trim().replace(/\s+/g, " ").toLowerCase();
        if (!groups.has(key)) groups.set(key, { label, src: item.bill || item.roomSrc, items: [] });
        groups.get(key).items.push(item);
      }
      const chips = [...groups.values()];
      const chip = (label, index, src) => `<button type="button" class="sg-chip" data-wd-chip="${index}" aria-pressed="${index === -1}"${src ? ` data-src="${SG.esc(ui.ids(src).join(" "))}"` : " data-ui"}>${SG.esc(label)}</button>`;
      root.innerHTML = '<h2 data-ui>Up next</h2>' + (chips.length > 1 ? '<div class="wt-chipline" role="group" aria-label="Filter queue">' +
        chip("All", -1) + chips.map((g, i) => chip(g.label, i, g.src)).join("") + '</div>' : '') +
        '<div class="wt-queue-scroll"><div class="wt-queue-list"></div></div>';
      const list = root.querySelector(".wt-queue-list");
      let rows = entries, count = 0;
      const append = () => {
        list.querySelector("[data-next-page]")?.remove();
        const end = Math.min(rows.length, count + 8);
        list.insertAdjacentHTML("beforeend", rows.slice(count, end).map(item => thumb(item, item === selected)).join(""));
        count = end;
        if (count < rows.length) list.insertAdjacentHTML("beforeend", ui.button("Show more", { kind: "quiet", attrs: "data-next-page" }));
      };
      append();
      root.onclick = (event) => {
        const b = event.target.closest("button");
        if (!b) return;
        if (b.hasAttribute("data-wd-chip")) {
          const group = chips[Number(b.dataset.wdChip)];
          rows = group ? group.items : entries;
          root.querySelectorAll("[data-wd-chip]").forEach(chip => chip.setAttribute("aria-pressed", String(chip === b)));
          count = 0;
          list.replaceChildren();
          list.parentElement.scrollTop = 0;
          append();
        } else if (b.hasAttribute("data-next-page")) append();
        else if (b.dataset.pick) {
          const item = rows.find(x => x.id === b.dataset.pick);
          if (!item) return;
          list.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
          b.setAttribute("aria-current", "true");
          selected = item;
          select(item);
        }
      };
    },
  };
})();
