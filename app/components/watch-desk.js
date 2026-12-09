/* The Watch Up Next queue: owns its filter chips, scroll position, and auto-advance cursor. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui;
  SG.lane.watchDesk = {
    render(root, entries, { thumb, select, selected, autoAdvance, onAutoToggle }) {
      const groups = new Map();
      for (const item of entries) {
        const label = item.bill ? item.bill.split(":").pop() : item.room;
        const key = item.bill || "room:" + label.trim().replace(/\s+/g, " ").toLowerCase();
        if (!groups.has(key)) groups.set(key, { label, src: item.bill || item.roomSrc, items: [] });
        groups.get(key).items.push(item);
      }
      const chips = [...groups.values()];
      const chip = (label, index, src) => `<button type="button" class="sg-chip" data-wd-chip="${index}" aria-pressed="${index === -1}"${src ? ` data-src="${SG.esc(ui.ids(src).join(" "))}"` : " data-ui"}>${SG.esc(label)}</button>`;
      const autoHtml = typeof onAutoToggle === "function"
        ? ui.switch({ label: "Autoplay next", on: !!autoAdvance, manual: true, attrs: "data-wd-auto" })
        : "";
      root.innerHTML = `<div class="wt-queue-h"><h2 data-ui>Up next</h2>${autoHtml}</div>` +
        (chips.length > 1 ? '<div class="wt-chipline sg-scroll-x" role="group" aria-label="Filter queue">' +
        chip("All", -1) + chips.map((g, i) => chip(g.label, i, g.src)).join("") + '</div>' : '') +
        '<div class="wt-queue-scroll"><div class="wt-queue-list"></div></div>';
      const list = root.querySelector(".wt-queue-list");
      let rows = entries, count = 0;
      const append = (limit) => {
        list.querySelector("[data-next-page]")?.remove();
        const end = Math.min(rows.length, limit || count + 8);
        list.insertAdjacentHTML("beforeend", rows.slice(count, end).map((item) => thumb(item, item === selected)).join(""));
        count = end;
        if (count < rows.length) list.insertAdjacentHTML("beforeend", ui.button("Show more", { kind: "quiet", attrs: "data-next-page" }));
      };
      append();
      const setSelected = (item, trigger) => {
        if (!item) return false;
        const idx = rows.indexOf(item);
        if (idx >= count) append(idx + 4);
        selected = item;
        list.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
        const btn = list.querySelector(`[data-pick="${CSS.escape(item.id)}"]`);
        if (btn) btn.setAttribute("aria-current", "true");
        if (trigger) select(item);
        return true;
      };
      root.onclick = (event) => {
        const b = event.target.closest("button");
        if (!b) return;
        if (b.hasAttribute("data-wd-auto")) {
          const nextOn = b.getAttribute("aria-checked") !== "true";
          b.setAttribute("aria-checked", String(nextOn));
          if (onAutoToggle) onAutoToggle(nextOn);
          return;
        }
        if (b.hasAttribute("data-wd-chip")) {
          const group = chips[Number(b.dataset.wdChip)];
          rows = group ? group.items : entries;
          root.querySelectorAll("[data-wd-chip]").forEach((c) => c.setAttribute("aria-pressed", String(c === b)));
          count = 0;
          list.replaceChildren();
          list.parentElement.scrollTop = 0;
          append();
        } else if (b.hasAttribute("data-next-page")) append();
        else if (b.dataset.pick) {
          const item = rows.find((x) => x.id === b.dataset.pick);
          if (item) setSelected(item, true);
        }
      };
      return {
        next() {
          const idx = rows.indexOf(selected);
          if (idx < 0 || idx + 1 >= rows.length) return false;
          return setSelected(rows[idx + 1], true);
        },
      };
    },
  };
})();
