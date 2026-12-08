/* One recording at a time, in a swipe feed or beside the desktop queue. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, L = SG.lane.watch;
  const esc = SG.esc;
  const tag = (...src) => {
    const ids = ui.ids(...src);
    return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui";
  };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const allowed = href => href && SG.features.routeAllowed(href);
  const canClip = () => SG.can("clips");
  const clipGate = () => SG.features.isCommercialGate("clips");
  const schedule = (feed) => allowed("#/hearings") ? action("calendar", "Hearing schedule", "#/hearings", "", { feed }) : "";
  /* one action: on the phone feed a glass circle over its label (Clip in spruce); elsewhere the shared small button, with
     Clip the one spruce fill, Full hearing secondary, Share and the schedule quiet */
  const action = (icon, label, href, attrs = "", o = {}) => {
    const body = ui.icon(icon) + `<span>${esc(label)}</span>`;
    const cls = o.feed ? `wt-action wt-action--${o.kind || "plain"}` : `sg-btn sg-btn--s sg-btn--${o.kind || "quiet"} wt-btn`;
    return href ? `<a class="${cls}" href="${esc(href)}" ${attrs}>${body}</a>` :
      `<button type="button" class="${cls}" ${attrs}>${body}</button>`;
  };
  /* a room's monogram for a frame that has no picture of its own: "Joint Performance Review" reads JPR */
  const monogram = (name) => /^(?:Arkansas )?Legislative Council\b|^ALC\b/i.test(String(name || "")) ? "ALC" :
    String(name || "").split(/[\s,/&]+/).filter((w) => /^[A-Za-z]/.test(w) && !/^(and|of|the|on|for|a|an)$/i.test(w))
      .slice(0, 3).map((w) => w[0].toUpperCase()).join("");
  const slate = (mono) => `<span class="wt-slate" aria-hidden="true">${mono ? `<b>${esc(mono)}</b>` : ui.icon("hearings")}</span>`;
  /* a still in the lower-third crop (.sg-still): the broadcast's own caption bar sits under the fold of the frame.
     A frame already shown in the same list (o.repeat) gives way to the room's monogram, so no two tiles repeat a picture */
  const image = (still, lazy, o = {}) => {
    if (o.repeat || !still?.file) return still?.file || o.mono ? slate(o.mono) : `<span class="wt-camera" aria-hidden="true">${ui.icon("hearings")}</span>`;
    return `<span class="sg-photo sg-still sg-still--fill wt-still${o.cls ? " " + o.cls : ""}" style="--crop:var(--crop-room);--pos:${esc(still.pos || "50% 0%")}"` +
      `${o.mono ? ` data-mono="${esc(o.mono)}"` : ""}><img src="${esc(still.file)}" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}${tag(still.src)}></span>`;
  };
  /* the first tile to draw a frame owns it; a later tile in the same list showing the same file is a repeat */
  const owners = () => {
    const by = new Map();
    return (file, id) => {
      if (!file) return false;
      if (!by.has(file)) by.set(file, id);
      return by.get(file) !== id;
    };
  };

  function momentEntry(row) {
    const m = row.m, sp = m.speaker;
    let title;
    return {
      id: m.id, m, sp, room: row.room.short, roomSrc: row.room.src, bill: m.bills?.[0],
      who: sp?.display_name || sp?.name || row.room.short, src: m.id,
      get title() {
        if (title === undefined) {
          const hook = L.hookExcerpt(m).replace(/^(?:\.\.\.|…)\s*/, "");
          const sentences = L.sentences(hook);
          const first = sentences[0]?.text || hook;
          title = first.length < 36 && sentences[1] ? hook.slice(0, sentences[1].at + sentences[1].text.length) : first;
        }
        return title;
      }, titleSrc: [m.id, m.excerpt_src, m.caption_src],
      get meta() { return m.pointer ? esc(SG.time.dateTime(m.at)) : L.say("moment-time", m); }, metaSrc: L.atSrc(m),
      duration: m.dur_ms, get full() { return L.fullHref(m); }, get share() { return L.link(m.id); },
      get still() { return this.poster || (this.poster = L.poster(m)); },
    };
  }
  function hearingEntry(it, day, recording) {
    const full = allowed(it.route) ? it.route + "?t=0" : "";
    return { id: it.id, hid: it.hid, src: it.src, roomSrc: it.src, room: it.title, title: it.title,
      titleSrc: it.src, who: day.label, meta: it.met || esc(it.when), metaSrc: it.whenSrc,
      still: it.still, duration: recording?.duration, live: it.live, full, share: full, day: day.label };
  }
  const length = item => item.duration ? `<span class="wt-length"${tag(item.m?.timing_src, item.src)}>${esc(SG.time.mmss(item.duration))}</span>` : "";
  const thumb = (item, selected, repeat) => `<button class="wt-next" type="button" data-pick="${esc(item.id)}"${selected ? ' aria-current="true"' : ""}>` +
    `<span class="wt-thumb">${image(item.still, true, { repeat: repeat && repeat(item.still?.file, item.id), mono: monogram(item.room) })}${length(item)}</span><span class="wt-next-copy"><strong${tag(item.titleSrc)}>${esc(item.title)}</strong>` +
    `<small${tag(item.sp?.src, item.roomSrc)}>${esc(item.who)}</small></span></button>`;
  const meta = item => `<span${tag(item.metaSrc)}>${item.meta || ""}</span>`;
  const bill = item => item.bill ? `<span class="wt-bill"${tag(item.bill, item.m.bill_src)}>${esc(item.bill.split(":").pop())}</span>` : "";
  function controls(item, phone, latest) {
    const m = item.m;
    const clip = canClip() ? (m && !m.pointer ? L.clipHref(m) : L.liveClipHref(m || { hearing_id: item.hid, start_ms: 0 }) ||
      `#/clip/live/${encodeURIComponent(m?.hearing_id || item.hid)}?s=${m?.start_ms || 0}&e=${m?.end_ms || 60000}`) : "";
    const feed = phone;
    return '<div class="wt-actions">' +
      (phone ? action("mute", "Sound", "", 'data-sound aria-pressed="false"', { feed }) : "") +
      (clip ? action("clip", "Clip", clip, "", { feed, kind: "clip" }) : clipGate() ? action("clip", "Clip", "", 'data-clip-act="upgrade"', { feed, kind: "clip" }) : "") +
      (item.full ? action("hearings", latest ? "Watch hearing" : "Full hearing", item.full, "data-full", { feed, kind: "secondary" }) : "") +
      (item.share ? action("share", "Share", "", `data-clip-act="share" data-url="${esc(item.share)}" data-title="${esc(item.title)}"`, { feed }) : "") +
      (phone ? "" : schedule()) + '</div>';
  }
  function card(item, phone, latest, lazy) {
    const still = item.still, m = item.m;
    const kind = m ? L.kindLabel(L.kindOf(m)) : item.live ? "Live now" : "Recorded hearing";
    const name = item.sp ? ui.portrait(item.sp, { size: "s", alt: "" }) : "";
    const label = latest ? "Latest on video" : kind;
    return `<article class="wt-card" data-id="${esc(item.id)}"${latest ? ' role="region" aria-label="Latest on video"' : ""}>` +
      (phone && still?.file ? `<div class="wt-ambient" aria-hidden="true"><img src="${esc(still.file)}" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}></div>` : "") +
      `<div class="wt-screen">${image(still, lazy, { cls: "wt-poster", mono: monogram(item.room) })}<button type="button" class="wt-play" aria-label="Play" data-play>${ui.icon("play")}</button></div>` +
      `<div class="wt-info"><div class="wt-byline">${name}<span${tag(item.sp?.src, item.roomSrc)}>${esc(item.who)}</span>${bill(item)}</div>` +
      `<h2${tag(item.titleSrc)}>${m ? "“" + esc(item.title.replace(/\s*(?:\.\.\.|…)$/, "")) + "”" : esc(item.title)}</h2>` +
      `<p class="wt-context">${item.sp ? `<span${tag(item.roomSrc)}>${esc(item.room)}</span>` : ""}${meta(item)}</p>` +
      (m ? ui.machineLabel({ field: phone }) : "") + '</div>' +
      `<div class="wt-marker"${tag(item.src)}>${esc(label)}</div>${controls(item, phone, latest)}</article>`;
  }
  function archive(days) {
    const repeat = owners();
    const group = (title, items) => items.length ? `<section class="wt-archive-section"><h2 data-ui>${title}</h2><div class="wt-grid">` +
      items.map(item => `<a class="wt-archive-card" href="${esc(item.route)}"><span class="wt-thumb">${image(item.still, true, { repeat: repeat(item.still?.file, item.id), mono: monogram(item.title) })}</span>` +
        `<strong${tag(item.src)}>${esc(item.title)}</strong><small${tag(item.whenSrc, item.src)}>${esc(item.day)} · ${item.met || esc(item.when)}</small></a>`).join("") + '</div></section>' : "";
    const items = days.flatMap(day => day.items.filter(it => allowed(it.route)).map(it => ({ ...it, day: day.label })));
    return group("Live rooms", items.filter(x => x.live)) + group("Recent hearings", items.filter(x => !x.live)) +
      (!items.length ? ui.empty({ icon: "hearings", title: "No hearings yet" }) : "");
  }

  SG.surface("watch", { routes: ["/watch"], render(route, root) {
    const mq = matchMedia("(width < 720px)"), phone = mq.matches, qa = route.query || {}, pin = L.parse(qa);
    const clips = canClip(), gate = clipGate();
    const clipTab = clips || gate;
    const tab = ["recent", "hearings"].includes(qa.tab) ? "recent" : qa.tab === "clips" && clipTab ? "clips" :
      qa.tab === "picks" && clips ? "picks" : "moments";
    const pills = [["moments", "Moments"], ["recent", "Hearings"], ...(clipTab ? [["clips", "Clips"]] : [])];
    /* the page's underline tabs (.pg-tabs); the phone's swipe feed floats them as one glass capsule over the frame (.wt-pills) */
    const tabsNav = (capsule) => `<nav class="${capsule ? "wt-pills" : "pg-tabs wt-tabs"}" aria-label="Watch">${pills.map(([id, label]) =>
      id === "clips" && gate ? `<button type="button"${capsule ? "" : ' class="pg-tab"'} data-clip-tab data-clip-act="upgrade">Clips</button>` :
        `<a${capsule ? "" : ' class="pg-tab"'} href="#/watch?tab=${id}"${tab === id ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
    let shelf;
    const days = () => shelf || (shelf = L.shelf());
    const rows = tab === "moments" ? L.list({ scope: qa.all === "0" ? "following" : "all", filters: {}, pin: pin.id, compact: true }) : [];
    const quiet = tab === "moments" && !rows.length;
    const entries = rows.map(momentEntry);
    if (quiet) {
      for (const day of days()) for (const it of day.items) {
        const recording = L.fullVideo({ hearing_id: it.hid });
        if (it.live || recording) entries.push(hearingEntry(it, day, recording));
      }
    }
    const latest = quiet && entries.length && !entries.some(it => it.live);
    const first = entries[0];
    const waitFor = tab === "moments" && pin.id && !entries.some(x => x.id === pin.id) && L.notYet(pin.id);
    const stage = first && !waitFor && tab === "moments";
    const clipsSection = '<section id="wt-clips"><h2 data-ui>Your clips</h2><div data-library></div></section>';
    let body = "";
    if (waitFor) body = `<div class="watch">${ui.watchStage(waitFor, { layout: "desk", notYet: true })}</div>`;
    else if (stage) body = phone ? '<div class="wt-feed" data-watch-live tabindex="0" aria-label="Moments">' +
      entries.slice(0, 3).map((it, i) => card(it, true, latest && !i, i > 0)).join("") + '</div>' :
      '<div class="wt-theater" data-watch-live><div class="wt-main">' + card(first, false, latest, false) +
      '</div><aside class="wt-queue" aria-label="Up next"></aside></div>';
    if (tab === "recent" || (!phone && tab === "moments") || (!stage && tab === "moments" && !waitFor)) body += '<div id="wt-recent"></div>';
    if ((tab === "clips" || (!phone && tab === "moments")) && clips) body += clipsSection;
    if (tab === "picks") body += '<div data-library></div>';
    if (tab === "clips" && gate) body += '<div data-owned-clips>' + action("clip", "Your clips", "", 'data-clip-act="upgrade"', { kind: "clip" }) + "</div>";
    root.innerHTML = ui.page({ title: "Watch", wide: true, cls: "wt-channel" + (phone && stage ? " wt-shorts sg-deck" : ""), body: tabsNav(phone && stage) + body });
    const view = root.firstElementChild, feed = view.querySelector(".wt-feed"), main = view.querySelector(".wt-main");
    // Today keeps a picture and a page copy above the route until the incoming player is ready.
    const handoff = document.querySelector("[data-shell-stage] > [data-handoff]");
    if (handoff) {
      const layers = [handoff, ...handoff.parentElement.querySelectorAll(":scope > [data-ghost]:not(.sg-ghost)")];
      SG.shell.handoff?.out();
      for (const layer of layers) {
        const fade = ui.anim(layer, [{ opacity: 1 }, { opacity: 0 }], { dur: "dur-1", ease: "ease-out" });
        if (fade) fade.finished.then(() => layer.remove(), () => layer.remove());
        else layer.remove();
      }
    }
    const unscope = SG.shell.scopeSearch({ id: "said", label: "Search Watch" });
    let observer, library, player, active, muted = phone, frame, disposed = false;
    const byId = new Map(entries.map(it => [it.id, it]));
    const latestCard = item => latest && item === first;
    function release() {
      if (player) {
        const old = player;
        player = null;
        old.pause();
        old.removeAttribute("src");
        old.load();
        old.remove();
      }
      if (active) {
        active.classList.remove("is-playing");
        active.querySelector("[data-play]").setAttribute("aria-label", "Play");
      }
      active = null;
    }
    function activate(el, autoplay) {
      if (!el || document.hidden || disposed) return;
      if (active === el && player) return;
      release();
      active = el;
      const item = byId.get(el.dataset.id), m = item.m;
      const fullVideo = m && !m.pointer ? null : L.fullVideo(m || { hearing_id: item.hid });
      const url = fullVideo?.url || m?.video;
      const play = el.querySelector("[data-play]"), sound = el.querySelector("[data-sound]");
      if (sound) {
        sound.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound");
        sound.setAttribute("aria-pressed", String(!muted));
        sound.disabled = !url;
      }
      if (!url) { play.hidden = true; return; }
      const v = document.createElement("video");
      player = v;
      const sourceIds = ui.ids(fullVideo?.src || m?.video_src);
      if (sourceIds.length) v.dataset.src = sourceIds.join(" ");
      v.playsInline = true;
      v.muted = muted;
      v.controls = !phone;
      v.preload = "none";
      v.setAttribute("aria-label", item.title);
      const start = m?.pointer ? L.hookStart(m) / 1000 : 0;
      const offset = m && pin.id === item.id ? L.startAt(m, pin.w != null ? SG.db.moment(m.id)?.words : [], pin) / 1000 : 0;
      const end = m?.pointer ? m.end_ms / 1000 : 0;
      v.addEventListener("loadedmetadata", () => { if (start || offset) v.currentTime = Math.min(start + offset, end ? end - 0.1 : v.duration); }, { once: true });
      const state = () => {
        if (player !== v) return;
        el.classList.toggle("is-playing", !v.paused);
        play.setAttribute("aria-label", v.paused ? "Play" : "Pause");
      };
      v.onplay = state;
      v.onplaying = () => { if (player === v) v.classList.add("is-ready"); };
      v.onpause = state;
      v.onvolumechange = () => { if (player === v) muted = v.muted; };
      const drill = el.querySelector("[data-full]");
      const hearingPath = drill?.getAttribute("href").split("?")[0];
      v.ontimeupdate = () => {
        if (player !== v) return;
        if (end && v.currentTime >= end) { v.pause(); v.currentTime = start; }
        if (drill) {
          const base = m && !m.pointer ? (m.cut_offset_ms ?? m.start_ms) / 1000 : 0;
          const sec = Math.max(0, Math.floor(base + v.currentTime));
          drill.href = hearingPath + "?t=" + sec;
        }
      };
      v.onerror = () => { if (player === v) { el.classList.remove("is-playing"); v.classList.remove("is-ready"); play.setAttribute("aria-label", "Retry playback"); } };
      v.src = url;
      el.querySelector(".wt-screen").insertBefore(v, play);
      if (autoplay) v.play().catch(() => {});
    }
    function extend(el) {
      if (!feed || !el) return;
      const count = feed.childElementCount;
      if (el !== feed.lastElementChild && el.nextElementSibling !== feed.lastElementChild) return;
      entries.slice(count, count + 3).forEach(item => {
        feed.insertAdjacentHTML("beforeend", card(item, true, false, true));
        observer.observe(feed.lastElementChild);
      });
    }
    let visible;
    if (feed) {
      observer = new IntersectionObserver(changes => {
        for (const change of changes) {
          if (change.intersectionRatio >= 0.55) visible = change.target;
          else if (visible === change.target) visible = null;
        }
        if (!visible) { release(); return; }
        activate(visible, !reduced());
        extend(visible);
      }, { root: feed, threshold: [0, 0.55] });
      [...feed.children].forEach(el => observer.observe(el));
    } else if (main) {
      activate(main.firstElementChild, false);
      const repeat = owners();
      SG.lane.watchDesk.render(view.querySelector(".wt-queue"), entries, { thumb: (item, selected) => thumb(item, selected, repeat), selected: first, select(item) {
        release();
        main.innerHTML = card(item, false, latestCard(item), false);
        activate(main.firstElementChild, true);
        if (item.m) history.replaceState(history.state, "", L.link(item.id));
      } });
      /* the queue's filter chips fade at the edge they can still scroll toward (.sg-scroll-x), never a cut word */
      view.querySelector(".wt-chipline")?.classList.add("sg-scroll-x");
    }
    /* a frame that fails to load gives way to its room's monogram, never a broken picture */
    view.addEventListener("error", (e) => {
      const img = e.target;
      const box = img?.tagName === "IMG" && img.parentElement?.classList.contains("wt-still") ? img.parentElement : null;
      if (box) box.outerHTML = slate(box.dataset.mono || "");
    }, true);
    const onVisibility = () => {
      if (document.hidden) release();
      else activate(feed ? visible : main?.firstElementChild, !!feed && !reduced());
    };
    document.addEventListener("visibilitychange", onVisibility);
    view.onclick = e => {
      const el = e.target.closest(".wt-card");
      if (!el) return;
      if (e.target.closest("[data-sound]")) {
        activate(el, false);
        if (!player) return;
        muted = !muted;
        player.muted = muted;
        const b = el.querySelector("[data-sound]");
        b.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound");
        b.setAttribute("aria-pressed", String(!muted));
      } else if (e.target.closest("[data-play]")) {
        activate(el, false);
        if (player?.error) player.load();
        if (player?.paused) player.play().catch(() => {}); else player?.pause();
      }
    };
    function loadLibrary() {
      if (disposed) return;
      const section = view.querySelector("#wt-recent");
      if (section) section.innerHTML = (tab === "recent" || !stage ? `<div class="wt-sched">${schedule()}</div>` : "") + archive(days());
      const host = view.querySelector("[data-library]");
      if (host) library = SG.lane.watchClips.mount(host, tab === "picks" ? "moments" : "clips", route);
    }
    // A reader who downgraded can still open the saved library when the service returns their own clips.
    if (gate && SG.lane.watchClips.signedIn()) {
      SG.clipapi.mine().then(result => {
        if (disposed || !result.renders?.length) return;
        const button = view.querySelector("[data-clip-tab]");
        if (button) {
          const link = document.createElement("a");
          if (button.classList.contains("pg-tab")) link.className = "pg-tab";
          link.href = "#/watch?tab=clips";
          link.textContent = "Clips";
          if (tab === "clips") link.setAttribute("aria-current", "page");
          button.replaceWith(link);
        }
        const host = view.querySelector("[data-owned-clips]");
        if (host) {
          host.replaceChildren();
          library = SG.lane.watchClips.mount(host, "clips", route);
        }
      }).catch(() => {});
    }
    // Give the theater its first paint before constructing the archive or starting clip-service work.
    if (tab !== "moments" || !stage) loadLibrary();
    else if (!phone) frame = requestAnimationFrame(() => { frame = requestAnimationFrame(loadLibrary); });
    const rerender = () => { if (!disposed) SG.render(); };
    const offTick = SG.on("tick", ({ prev, now }) => {
      if (now < prev || (waitFor && SG.clock.isPast(waitFor.ends_at)) || now - prev > 60000) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(rerender);
      }
    });
    mq.addEventListener("change", rerender);
    return { title: "Watch", tab: "watch", cleanup() {
      disposed = true;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      mq.removeEventListener("change", rerender);
      cancelAnimationFrame(frame);
      release();
      library?.cleanup();
      offTick();
      unscope();
    } };
  } });
})();
