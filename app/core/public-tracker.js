/* Read-only entry point. B-13 serves GET {platformApi}/public/trackers/{org}/{slug}
   without a reader credential, checking the publishing organization's public_tracker
   entitlement before returning a snapshot. Unpublished/revoked trackers return 404.
   Snapshot: {organization, title, public_tracker: true, published_at, categories:
   [{name, bills: [{id, session, title, sponsor, position, stage, state, summary,
   actions: [{at, text}]}]}]}. State is open, law or dead. Dates are ISO. */
(async function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const presets = window.SG_PUBLIC_PRESETS;
  const params = new URLSearchParams(location.search);
  const parts = location.pathname.replace(/^\/|\/$/g, "").split("/");
  const demo = parts[0] === "public.html" || parts[0] === "public" && (parts.length === 1 || parts[1] === "demo");
  const preset = parts[2] || params.get("preset") || "municipal";
  const embed = params.get("embed") === "1";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const formatter = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  function date(at) {
    // A filing date has no time zone. Interpret at noon so its calendar day survives.
    const stamp = new Date(/^\d{4}-\d{2}-\d{2}$/.test(at) ? at + "T12:00:00Z" : at);
    return Number.isFinite(stamp.getTime()) ? formatter.format(stamp) : "";
  }
  const time = at => at && date(at) ? '<time datetime="' + esc(at) + '">' + date(at) + "</time>" : "";
  const slug = value => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const theme = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  root.toggleAttribute("data-embed", embed);
  function syncTheme() {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : theme.matches;
    $("theme").setAttribute("aria-pressed", String(dark));
  }
  syncTheme();
  theme.addEventListener("change", syncTheme);
  $("theme").onclick = () => {
    root.dataset.theme = $("theme").getAttribute("aria-pressed") === "true" ? "light" : "dark";
    syncTheme();
  };
  $("print").onclick = () => window.print();

  function script(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.onload = resolve;
      el.onerror = reject;
      el.src = src;
      document.head.append(el);
    });
  }
  async function dataset(selection) {
    const picks = new Set(selection.categories.flatMap(c => c.picks.map(([key]) => key)));
    const files = ["bundle.js", "bills.js"];
    if (window.SG_CONFIG.liveDataPointer !== false) await script("/d/current.js").catch(() => {});
    const pointer = window.__SG_DATA__;
    const pairs = [];
    const objects = files.map(f => pointer?.map?.["data/present/" + f]);
    if (pointer?.base && objects.every(Boolean)) pairs.push({ urls: objects.map(p => pointer.base + p), at: pointer.published_at });
    pairs.push({ urls: files.map(f => "/data/present/" + f) });
    for (const pair of pairs) {
      window.__DATA__ = window.__BILLS__ = undefined;
      const reads = await Promise.allSettled(pair.urls.map(script));
      if (reads.every(r => r.status === "fulfilled") && window.__DATA__?.state && Array.isArray(window.__BILLS__?.bills)
        && window.__BILLS__.bills.some(b => picks.has(b.key))) {
        return { bundle: window.__DATA__, index: window.__BILLS__, at: pair.at || window.__DATA__.built_at };
      }
    }
    throw new Error("Bill records could not be loaded.");
  }
  function fromRecord(record, position, bundle, index) {
    const { key, id, session, title, stage, state } = record;
    const detail = bundle.state.bills?.[id];
    const matched = detail?.session_code === session ? detail : null;
    const sponsor = record.sponsor || matched?.lead_sponsor_printed?.name || matched?.primary_sponsor?.name;
    const actions = (bundle.state.actions || []).filter(a => a.bill === id && !a.future && a.src?.includes("bill:" + key))
      .map(a => ({ at: a.at_utc || a.at, text: a.description }));
    const overlayRows = record.editorial_overlays || matched?.editorial_overlays;
    const latestOverlay = record.editorial_overlay || matched?.editorial_overlay;
    const disposition = (overlayRows?.length ? overlayRows : [latestOverlay]).find(o =>
      o?.status === "active" && o.field === "disposition" && o.value === stage);
    const officialStage = disposition ? disposition.official_value : stage;
    if (officialStage && record.last_at && !actions.some(a => Date.parse(a.at) === Date.parse(record.last_at))) {
      actions.push({ at: record.last_at, text: officialStage });
    }
    if (record.filed && !actions.some(a => /filed/i.test(a.text) && a.at.startsWith(record.filed))) {
      actions.push({ at: record.filed, text: "Filed" });
    }
    const digest = index.analysis?.[key];
    const note = window.SG_PUBLIC_DIGESTS[key];
    const summary = record.summary || record.digest || (note?.versions === record.versions ? note?.text : null);
    const sponsorRecord = matched?.sponsors?.find(p => p.name === sponsor);
    const person = bundle.people?.legislators?.find(p => p.id === sponsorRecord?.legislator_id || p.full_name === sponsor || p.plain_name === sponsor);
    return { id, session, title, stage, state, position, actions, editorial_overlay: latestOverlay, editorial_overlays: overlayRows,
      sponsor: person ? person.display_name + " · " + person.district_label : sponsor,
      summary: digest ? [digest.lead, ...(digest.does || []).map(s => s.text)].filter(Boolean).join(" ") : summary || matched?.title_official,
      plain_caption: (typeof record.plain_caption === "string" && record.plain_caption.trim()) || matched?.plain_caption, src: record.src };
  }
  async function sample() {
    if (parts.length > 3 || !Object.hasOwn(presets, preset)) throw new Error("Sample tracker not found.");
    const selection = presets[preset];
    const { bundle, index, at } = await dataset(selection);
    const byKey = new Map(index.bills.map(b => [b.key, b]));
    const categories = selection.categories.map(c => ({ ...c,
      bills: c.picks.filter(([key]) => byKey.has(key)).map(([key, pos]) => fromRecord(byKey.get(key), pos, bundle, index)) }));
    return { organization: params.get("org") || selection.organization, title: params.get("title") || selection.title,
      categories, published_at: at };
  }
  async function published() {
    if (parts.length !== 3 || !parts.slice(1).every(slug)) throw new Error("Tracker not found.");
    const response = await fetch(window.SG_CONFIG.platformApi + "/public/trackers/" + parts.slice(1).join("/"), {
      credentials: "omit", cache: "no-store", headers: { Accept: "application/json" }
    });
    if ([401, 403, 404, 410].includes(response.status)) throw new Error("This tracker is not published.");
    if (!response.ok) throw new Error("Tracker could not be loaded.");
    const snapshot = await response.json();
    if (snapshot.public_tracker !== true) throw new Error("This tracker is not published.");
    return snapshot;
  }
  const enacted = b => b.state === "law" && /^[HS]B\d+$/.test(b.id);
  const deskRows = b => (b.editorial_overlays?.length ? b.editorial_overlays : [b.editorial_overlay]).filter(o => o?.status === "active");
  function row(record) {
    const b = window.SG?.editorialOfficial ? window.SG.editorialOfficial(record) : record;
    const actions = [...(b.actions || [])].sort((a, z) => Date.parse(z.at) - Date.parse(a.at));
    const latest = actions[0];
    const stage = b.stage || latest?.text || "";
    const statusText = stage + " " + (latest?.text || "");
    let tag = "";
    if (enacted(b)) tag = "Enacted";
    else if (b.state !== "dead") {
      if (/on (?:the )?.*calendar|placed .*calendar/i.test(statusText) && !/removed|withdrawn/i.test(statusText)) tag = "On calendar";
      else if (/committee/i.test(statusText)) tag = "Committee action";
    }
    const year = Number(b.session.slice(0, 4));
    const code = b.session.slice(4);
    const session = year + " " + (code === "R" ? "regular" : code === "F" ? "fiscal" : "special " + code.slice(1));
    const query = "id=" + b.id + "&amp;ddBienniumSession=" + (year % 2 ? year : year - 1) + "%2F" + b.session;
    const action = [...new Set([stage, latest?.text])].filter(text => text && text !== tag);
    const stageBadge = tag ? `<span class="stage">${tag}</span>` : "";
    const src = esc(b.src || "bill:" + b.session + ":" + b.id);
    const caption = typeof b.plain_caption === "string" && b.plain_caption.trim();
    return `<article class="bill-row" data-src="${src}">
      <div class="bill-ref"><a href="/?go=/open/bill/${b.id}&amp;session=${b.session}" target="_blank" rel="noopener">${b.id}</a><small>${session}</small></div>
      <details><summary><span class="bill-title">${esc(b.title)}</span>${caption ? `<span class="byline" data-src="${src}">${esc(caption)}</span>` : ""}
        <span class="byline">${b.position ? `<span class="position" data-position="${esc(b.position)}" title="${demo ? "Sample position" : "Association position"}">${esc(b.position)}</span>` : ""}${esc(b.sponsor || "")}</span>
        <span class="action">${[stageBadge, time(latest?.at), ...action.map(esc)].filter(Boolean).join(" · ")}</span>
      </summary><div class="bill-detail">${b.summary ? `<h3>Bill summary</h3><p>${esc(b.summary)}</p>` : ""}
        ${actions.length ? `<h3>Action history</h3><ol>${actions.map(a => `<li>${time(a.at)} ${esc(a.text)}</li>`).join("")}</ol>` : ""}
        <a class="official" href="https://www.arkleg.state.ar.us/Bills/Detail?${query}" target="_blank" rel="noopener">Arkansas Legislature bill record</a>
      </div></details>${deskRows(b).map(o => window.SG.ui.editorialBadge(o, { src: b.src || "bill:" + b.session + ":" + b.id })).join("")}</article>`;
  }

  try {
    const tracker = await (demo ? sample() : published());
    if (!tracker.organization || !tracker.title || !Array.isArray(tracker.categories)) throw new Error();
    const groups = tracker.categories;
    for (const group of groups) {
      if (!group.name || !Array.isArray(group.bills) || group.bills.some(b => !/^[HS][A-Z]{1,4}\d+$/.test(b.id)
        || !/^20\d\d(?:R|F|S\d{1,2})$/.test(b.session) || !b.title
        || (b.actions != null && (!Array.isArray(b.actions) || b.actions.some(a => !a.text || !a.at || !date(a.at)))))) throw new Error();
    }
    if (groups.some(group => group.bills.some(b => deskRows(b).length))) {
      window.SG = { ui: {}, esc };
      const style = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/styles/bill.css" });
      document.head.append(style);
      await script("/components/bill.js");
    }
    $("organization").textContent = tracker.organization;
    $("title").textContent = document.title = tracker.title;
    const years = [...new Set(groups.flatMap(c => c.bills.map(b => b.session.slice(0, 4))))].sort();
    const sessions = tracker.session_label || (years.length ? years.join(" & ") + (years.length === 1 ? " session" : " sessions") : "");
    $("meta").innerHTML = [sessions && `<span class="badge">${esc(sessions)}</span>`,
      tracker.published_at && time(tracker.published_at) && `<span>Updated ${time(tracker.published_at)}</span>`,
      demo && '<span class="badge">Sample tracker</span>'].filter(Boolean).join("");
    if (demo && !embed && ((parts[1] === "demo" && !parts[2]) || params.get("presets") === "1")) {
      $("presets").hidden = false;
      for (const key of Object.keys(presets)) {
        const link = document.createElement("a");
        const url = new URL(location.href);
        if (parts[2]) url.pathname = "/public/demo";
        for (const field of ["q", "category", "status"]) url.searchParams.delete(field);
        url.searchParams.set("preset", key);
        link.href = url;
        link.textContent = key.charAt(0).toUpperCase() + key.slice(1);
        if (key === preset) link.setAttribute("aria-current", "page");
        $("presets").append(link);
      }
    }
    const names = ["All subjects", ...groups.map(c => c.short || c.name)];
    const categoryKeys = ["", ...groups.map(c => c.name)];
    let category = Math.max(0, categoryKeys.indexOf(params.get("category")));
    $("search").value = params.get("q") || "";
    $("status").value = params.get("status") || "All";
    if (!$("status").value) $("status").value = "All";
    const pills = names.map((label, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.append(label + " ", document.createElement("span"));
      button.onclick = () => { category = i; update(); };
      $("categories").append(button);
      return button;
    });
    function update(sync = true) {
      clearTimeout(debounce);
      const q = $("search").value.trim().toLowerCase();
      const status = $("status").value;
      const filtered = groups.map(c => c.bills.filter(b =>
        (status === "All" || status === b.position || status === "Enacted" && enacted(b)
          || status === "Active" && b.state === "open") &&
        (!q || [b.id, b.title, b.sponsor, b.session, c.name].join(" ").toLowerCase().includes(q))));
      const counts = filtered.map(bills => bills.length);
      counts.unshift(counts.reduce((sum, n) => sum + n, 0));
      pills.forEach((pill, i) => {
        pill.lastChild.textContent = counts[i];
        pill.setAttribute("aria-pressed", String(category === i));
      });
      const count = counts[category];
      $("message").classList.toggle("vh", count > 0);
      $("message").textContent = count ? count + (count === 1 ? " bill" : " bills") : (groups.some(c => c.bills.length) ? "No bills match these filters." : "No bills published.");
      $("sections").innerHTML = filtered.map((bills, i) => bills.length && (!category || category === i + 1)
        ? `<section><h2>${esc(groups[i].name)}</h2>${bills.map(row).join("")}</section>` : "").join("");
      if (sync) {
        const url = new URL(location.href);
        for (const [key, value] of Object.entries({ q: $("search").value.trim(), category: categoryKeys[category], status: status === "All" ? "" : status })) {
          if (value) url.searchParams.set(key, value);
          else url.searchParams.delete(key);
        }
        history.replaceState(null, "", url);
      }
    }
    let debounce;
    $("search").oninput = () => { clearTimeout(debounce); debounce = setTimeout(update, 160); };
    window.addEventListener("pagehide", () => clearTimeout(debounce));
    $("status").onchange = () => update();
    update(false);
    $("controls").hidden = false;
  } catch (error) {
    const known = ["Sample tracker not found.", "Tracker not found.", "This tracker is not published.", "Bill records could not be loaded."];
    $("message").textContent = (known.includes(error.message) ? error.message : "Tracker could not be loaded.") + " ";
    const retry = document.createElement("a");
    retry.href = location.href;
    retry.textContent = "Reload tracker";
    retry.className = "official";
    $("message").append(retry);
  }
})();
