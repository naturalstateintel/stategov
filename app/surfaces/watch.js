/* Watch Hub (#/watch): unified media hub with 3 non-overlapping tabs:
   - Hearings (what is on air today, then every recorded hearing: searchable by name and spoken words, filtered by
     chamber, committee and session; absorbs #/hearings)
   - Highlights (ranked moments + API picks with Following/All, chamber, kind, and committee filters, synced transcript, auto-advance)
   - My Clips (saved clip renders + legislator picks, with Free plan gate on the tab and browseable highlights fallback) */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, L = SG.lane.watch;
  const esc = SG.esc;
  const tag = (...src) => {
    const ids = ui.ids(...src);
    return ids.length ? ` data-src="${esc(ids.join(" "))}"` : " data-ui";
  };
  const db = (fn, fb) => { try { const v = fn(); return v == null ? fb : v; } catch (e) { return fb; } };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const allowed = (href) => href && SG.features.routeAllowed(href);
  const canClip = () => SG.can("clips");
  const clipGate = () => SG.features.isCommercialGate("clips");

  /* HLS loader shared with onair.js for live rooms inside Watch */
  const HLS_SRC = "core/vendor/hls/hls.light.min.js";
  let hlsLib = null;
  const loadHls = () => hlsLib || (hlsLib = new Promise((res, rej) => {
    if (window.Hls) return res(window.Hls);
    const s = document.createElement("script");
    s.src = HLS_SRC;
    s.onload = () => (window.Hls ? res(window.Hls) : rej(new Error("hls.js did not load")));
    s.onerror = () => { hlsLib = null; rej(new Error("hls.js did not load")); };
    document.head.appendChild(s);
  }));
  /* True only for real Apple Safari / iOS WebKit with native HLS support.
     Chromium/Edge 159+ include "Safari/537.36" in UA and report canPlayType === "maybe" while failing native SLIQ HLS,
     so non-Safari engines must prefer hls.js. Meanwhile hls.js 1.5.20 detects ManagedMediaSource on iOS 17.1+ and MediaSource
     on macOS Safari, which breaks AirPlay (disableRemotePlayback = true) and requires SLIQ CORS if hls.js runs first. */
  const preferNativeHls = (video) => {
    if (!video || !video.canPlayType || !video.canPlayType("application/vnd.apple.mpegurl")) return false;
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    const touch = (typeof navigator !== "undefined" && navigator.maxTouchPoints) || 0;
    if (/iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1 && !/Chrome|Chromium|Edg\/|Firefox|OPR\//i.test(ua))) return true;
    return /AppleWebKit/i.test(ua) && /Safari/i.test(ua) &&
      !/Chrome|Chromium|CriOS|Edg|EdgiOS|EdgA|FxiOS|Firefox|OPR|OPiOS|Android|HeadlessChrome/i.test(ua);
  };
  const attachHls = (video, url, onFail, autoplay) => {
    let hls = null, stopped = false, failed = false, retryTimer = null, nativeErr = null;
    const shouldPlay = () => (typeof autoplay === "function" ? !!autoplay() : !!autoplay);
    const clearRetry = () => { if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; } };
    const clearNativeErr = () => { if (nativeErr) { video.removeEventListener("error", nativeErr); nativeErr = null; } };
    const fail = () => {
      if (failed || stopped) return;
      failed = true;
      clearRetry();
      clearNativeErr();
      if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
      if (onFail) onFail();
    };
    const attachNative = (onNativeError) => {
      if (stopped || failed) return;
      if (!video.canPlayType || !video.canPlayType("application/vnd.apple.mpegurl")) { onNativeError(); return; }
      clearNativeErr();
      nativeErr = () => {
        nativeErr = null;
        if (stopped || failed) return;
        onNativeError();
      };
      video.addEventListener("error", nativeErr, { once: true });
      video.src = url;
      if (shouldPlay() && video.play) video.play().catch(() => {});
    };
    const attachHlsJs = (onUnsupported) => {
      if (stopped || failed) return;
      loadHls().then((Hls) => {
        if (stopped || failed) return;
        if (!Hls || !Hls.isSupported()) { onUnsupported(); return; }
        let netRetries = 0, mediaRetries = 0;
        hls = new Hls({ liveDurationInfinity: true, backBufferLength: 60 });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (shouldPlay() && !stopped && !failed && video.play) video.play().catch(() => {});
        });
        hls.on(Hls.Events.FRAG_LOADED, () => { netRetries = 0; });
        hls.on(Hls.Events.ERROR, (ev, d) => {
          if (!d || !d.fatal || stopped || failed) return;
          if (d.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 1) {
            netRetries += 1;
            clearRetry();
            const manifestErr = d.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR || d.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT;
            retryTimer = setTimeout(() => {
              if (stopped || failed || !hls) return;
              if (manifestErr) hls.loadSource(url);
              else hls.startLoad();
            }, 1000 * netRetries);
            return;
          }
          if (d.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
            mediaRetries += 1;
            try { hls.recoverMediaError(); return; } catch (e) { /* fall through to fail */ }
          }
          fail();
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      }, () => {
        if (!stopped && !failed) onUnsupported();
      });
    };
    if (preferNativeHls(video)) {
      attachNative(() => {
        video.removeAttribute("src");
        if (video.load) video.load();
        attachHlsJs(fail);
      });
    } else {
      attachHlsJs(() => attachNative(fail));
    }
    return () => {
      stopped = true;
      clearRetry();
      clearNativeErr();
      if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
    };
  };

  const action = (icon, label, href, attrs = "", o = {}) => {
    const body = ui.icon(icon) + `<span>${esc(label)}</span>`;
    const cls = o.feed ? `wt-action wt-action--${o.kind || "plain"}` : `sg-btn sg-btn--s sg-btn--${o.kind || "quiet"} wt-btn`;
    return href ? `<a class="${cls}" href="${esc(href)}" ${attrs}>${body}</a>` :
      `<button type="button" class="${cls}" ${attrs}>${body}</button>`;
  };

  /* Clean intentional fallback thumbnail (replaces ugly green SCY/LJA letter boxes) */
  /* W106J: no still on file: a dark editorial frame with the committee's name and when it was said, never a blank box */
  const fallbackTile = (room, statusText, when) =>
    `<span class="wt-fallback" aria-hidden="true">${ui.icon("record")}` +
    (room ? `<span class="wt-fallback-lbl">${esc(room)}</span>` : "") +
    (when ? `<span class="wt-fallback-at">${esc(when)}</span>` : "") +
    (statusText ? `<span class="wt-fallback-st">${esc(statusText)}</span>` : "") + `</span>`;

  const isBrokenFrame = (file) => /^\/?media\/frames\/present\//i.test(String(file || "").trim());
  const image = (still, lazy, o = {}) => {
    if (!still?.file || isBrokenFrame(still.file)) return fallbackTile(o.room, o.status, o.when);
    return `<span class="sg-photo sg-still sg-still--fill wt-still${o.cls ? " " + o.cls : ""}" style="--crop:var(--crop-room);--pos:${esc(still.pos || "50% 0%")}"` +
      ` data-room="${esc(o.room || "")}" data-status="${esc(o.status || "")}"><img src="${esc(still.file)}" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}${tag(still.src)}></span>`;
  };

  /* Clean topic-based headline when available, else cleaned sentence excerpt without raw mid-sentence fragments */
  const cleanHeadline = (m, roomShort) => {
    const topic = String(m.topic || m.chapter_title || m.headline || m.summary || "").trim();
    if (topic) return { headline: topic, isTopic: true, excerpt: "" };
    const hook = L.hookExcerpt(m).replace(/^(?:\.\.\.|…)\s*/, "").trim();
    const sentences = L.sentences(hook);
    /* W106J: the first sentence with something in it: room chatter ("Yeah, sure.", "Okay.", "Can you hear me?") and
       thanks never lead a headline */
    const FILLER = /^(?:(?:yeah|yes|yep|okay|ok|sure|so|well|um+|uh+|oh|all right|alright|right|thank you[^.?!]*|thanks[^.?!]*|good (?:morning|afternoon|evening)[^.?!]*|mr\.? chair(?:man)?|madam chair)[,.!?\s]*)+$|hear me|still can't hear|is (?:this|my mic) on/i;
    const lead = sentences.findIndex((x) => x && x.text && !FILLER.test(x.text.trim()) && x.text.trim().length >= 12);
    const from = lead > 0 ? sentences[lead] : null;
    const body = from ? hook.slice(from.at).trim() : hook;
    const ss = from ? sentences.slice(lead).map((x) => ({ ...x, at: x.at - from.at })) : sentences;
    let pick = ss[0]?.text || body;
    if (pick.length < 36 && ss[1]) pick = body.slice(0, ss[1].at + ss[1].text.length);
    /* Trim trailing ellipsis and capitalize cleanly if starting mid-clause */
    pick = pick.replace(/\s*(?:\.\.\.|…)+$/, "").trim();
    if (/^[a-z]/.test(pick)) pick = pick.charAt(0).toUpperCase() + pick.slice(1);
    const bill = m.bills?.[0] ? String(m.bills[0]).split(":").pop() : "";
    const headline = pick || (bill ? `${bill} in ${roomShort}` : roomShort || "Hearing highlight");
    return { headline, isTopic: false, excerpt: "" };
  };

  /* Resolve speaker: confirmed speaker -> m.voice speaker guess -> room name */
  const speakerOf = (m, roomShort) => {
    const sp = m.speaker;
    if (sp && (sp.display_name || sp.name)) return { who: sp.display_name || sp.name, sp, src: sp.src || sp.id };
    const v = m.voice;
    if (v) {
      const vsp = v.speaker || (v.leg ? db(() => SG.db.person(v.leg), null) : null);
      const nm = (vsp && (vsp.display_name || vsp.name)) || v.name;
      if (nm) return { who: nm, sp: vsp || null, src: v.src || (vsp && vsp.src) || m.id };
    }
    return { who: roomShort, sp: null, src: null };
  };

  function momentEntry(row) {
    const m = row.m;
    const roomObj = row.room || L.room(m);
    const spInfo = speakerOf(m, roomObj.short);
    const hl = cleanHeadline(m, roomObj.short);
    const kind = row.kind || L.kindOf(m);
    const chamber = roomObj.chamber || m.chamber || "";
    const hasVideo = !!(m && !m.pointer ? m.video : L.fullVideo(m)?.url);
    return {
      id: m.id, hid: m.hearing_id, m, sp: spInfo.sp, spSrc: spInfo.src,
      room: roomObj.short, roomSrc: roomObj.src, chamber, kind,
      bill: m.bills?.[0], who: spInfo.who, src: m.id,
      title: hl.headline, isTopic: hl.isTopic,
      excerpt: hl.isTopic ? L.hookExcerpt(m).replace(/^(?:\.\.\.|…)\s*/, "").trim() : "",
      titleSrc: [m.id, m.excerpt_src, m.caption_src],
      get meta() { return m.pointer ? esc(SG.time.dateTime(m.at)) : L.say("moment-time", m); },
      metaSrc: L.atSrc(m),
      duration: m.dur_ms,
      pendingStatus: hasVideo ? "" : "Video processing",
      get full() { return L.fullHref(m); },
      get share() { return L.link(m.id); },
      get still() { return this.poster || (this.poster = L.poster(m)); },
    };
  }

  function hearingEntry(it, day, recording, onAir) {
    const full = allowed(it.route) ? it.route + "?t=0" : "";
    const h = db(() => SG.db.hearing(it.hid), null);
    return {
      id: it.id, hid: it.hid, src: it.src, roomSrc: it.src, room: it.title, title: it.title,
      chamber: (h && h.chamber) || "", kind: it.live ? "live" : "recording",
      titleSrc: it.src, who: day.label, meta: it.met || esc(it.when), metaSrc: it.whenSrc,
      still: it.still, duration: recording?.duration, live: it.live, onAir,
      pendingStatus: !it.live && !recording ? "Video processing" : "",
      full, share: full, day: day.label,
    };
  }

  /* the moment's (or meeting's) time as plain text for the fallback frame */
  const whenText = (item) => {
    const at = item.m && item.m.at;
    if (at) return `${SG.time.date(at).replace(/^\w+, /, "")} \u00b7 ${SG.time.clock(at)}`;
    return String(item.meta || "").replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").trim();
  };
  const lengthTag = (item) => item.duration ? `<span class="wt-length"${tag(item.m?.timing_src, item.src)}>${esc(SG.time.mmss(item.duration))}</span>` : "";
  const thumb = (item, selected) => `<button class="wt-next" type="button" data-pick="${esc(item.id)}"${selected ? ' aria-current="true"' : ""}>` +
    `<span class="wt-thumb">${image(item.still, true, { room: item.room, status: item.pendingStatus, when: whenText(item) })}${lengthTag(item)}</span>` +
    `<span class="wt-next-copy"><strong${tag(item.titleSrc)}>${esc(item.title)}</strong>` +
    `<small${tag(item.spSrc, item.roomSrc)}>${esc(item.who)}</small></span></button>`;
  const metaHtml = (item) => `<span${tag(item.metaSrc)}>${item.meta || ""}</span>`;
  const billHtml = (item) => item.bill ? `<span class="wt-bill"${tag(item.bill, item.m && item.m.bill_src)}>${esc(item.bill.split(":").pop())}</span>` : "";

  /* Synced transcript segments surrounding a moment or hearing */
  const txSegmentsFor = (item) => {
    const hid = item.hid || (item.m && item.m.hearing_id);
    if (!hid) return [];
    const tr = db(() => SG.db.transcript(hid), null);
    const segs = (tr && tr.segments) || [];
    if (!segs.length) return [];
    if (item.m && item.m.start_ms != null) {
      const s0 = Math.max(0, item.m.start_ms - 15000);
      const e0 = (item.m.end_ms || item.m.start_ms + 60000) + 15000;
      const win = segs.filter((s) => !s.future && !s.partial && (s.end_ms || s.start_ms) >= s0 && s.start_ms <= e0);
      if (win.length) return win.slice(0, 12);
    }
    return segs.filter((s) => !s.future && !s.partial).slice(0, 8);
  };
  const mmss = (ms) => {
    const t = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
  };
  const transcriptPaneHtml = (item) => {
    const segs = txSegmentsFor(item);
    if (!segs.length) return "";
    return `<div class="wt-tx" data-wt-tx><div class="wt-tx-h"><h3 data-ui>Transcript</h3>` +
      (item.full ? `<a class="sg-btn sg-btn--s sg-btn--quiet" href="${esc(item.full)}" data-ui>Full transcript</a>` : "") + `</div>` +
      `<ol class="wt-tx-list">${segs.map((s) =>
        `<li><button type="button" class="wt-tx-row" data-wt-seek="${s.start_ms}" data-wt-end="${s.end_ms || s.start_ms + 5000}"${tag(s.src)}>` +
        `<span class="wt-tx-t">${esc(mmss(s.start_ms))}</span><span>${esc(s.text || "")}</span></button></li>`
      ).join("")}</ol></div>`;
  };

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
      '</div>';
  }

  function card(item, phone, latest, lazy) {
    const still = item.still;
    const name = item.sp ? ui.portrait(item.sp, { size: "s", alt: "" }) : "";
    const durLabel = item.duration ? SG.time.mmss(item.duration) : "0:00";
    return `<article class="wt-card" data-id="${esc(item.id)}"${latest ? ' role="region" aria-label="Latest on video"' : ""}>` +
      (phone && still?.file && !isBrokenFrame(still.file) ? `<div class="wt-ambient" aria-hidden="true"><img src="${esc(still.file)}" alt="" decoding="async"${lazy ? ' loading="lazy"' : ""}></div>` : "") +
      `<div class="wt-screen">${image(still, lazy, { cls: "wt-poster", room: item.room, status: item.pendingStatus, when: whenText(item) })}<button type="button" class="wt-play" aria-label="Play" data-play>${ui.icon("play")}</button></div>` +
      (phone ? `<div class="wt-scrub-bar" data-ui><span data-wt-cur>0:00</span><input type="range" class="wt-scrub" min="0" max="1000" value="0" step="1" data-wt-scrub aria-label="Seek video"><span data-wt-dur>${esc(durLabel)}</span></div>` : "") +
      `<div class="wt-info"><div class="wt-byline">${item.live ? `<span class="wt-live-badge" data-ui>${ui.dot()}Live</span>` : ""}${name}<span${tag(item.spSrc, item.roomSrc)}>${esc(item.who)}</span>${billHtml(item)}</div>` +
      `<h2${tag(item.titleSrc)}>${esc(item.title)}</h2>` +
      (item.excerpt ? `<p class="wt-excerpt"${tag(item.titleSrc)}>${esc(item.excerpt)}</p>` : "") +
      `<p class="wt-context">${item.who !== item.room ? `<span${tag(item.roomSrc)}>${esc(item.room)}</span>` : ""}${metaHtml(item)}</p></div>` +
      controls(item, phone, latest) +
      (!phone ? transcriptPaneHtml(item) : "") + `</article>`;
  }

  const KIND_OPTS = [
    { value: "all", label: "All kinds" },
    { value: "debate", label: "Debate" },
    { value: "testimony", label: "Testimony" },
    { value: "question", label: "Questions" },
    { value: "vote", label: "Votes" },
    { value: "amendment", label: "Amendments" },
    { value: "presenting", label: "Presentations" },
  ];
  const CH_OPTS = [
    { value: "all", label: "All chambers" },
    { value: "H", label: "House" },
    { value: "S", label: "Senate" },
    { value: "J", label: "Joint" },
  ];

  SG.surface("watch", {
    routes: ["/watch"],
    /* W106H: Watch holds the hearings list (core/sg.js ALIASES): #/hearings opens the Hearings tab here */
    hosts: ["hearings"],
    render(route, root) {
      const mq = matchMedia("(width < 720px)"), phone = mq.matches, qa = route.query || {}, pin = L.parse(qa);
      const clips = canClip(), gate = clipGate();
      const clipTab = clips || gate;
      /* 3 non-overlapping tabs: live (Hearings; ?tab=live stays its address so old links hold), highlights (Highlights), clips (My Clips) */
      const rawTab = String(qa.tab || "").toLowerCase();
      const tab = pin.id ? "highlights"
        : ["highlights", "moments", "picks"].includes(rawTab) ? "highlights"
        : rawTab === "clips" && clipTab ? "clips"
        : ["live", "recent", "hearings", "archive"].includes(rawTab) ? "live"
        : "live";

      const pills = [
        ["live", "Hearings"],
        ["highlights", "Highlights"],
        ...(clipTab ? [["clips", "My Clips"]] : []),
      ];
      const tabsNav = (capsule) => `<nav class="${capsule ? "wt-pills" : "pg-tabs wt-tabs"}" aria-label="Watch">${pills.map(([id, label]) =>
        id === "clips" && gate
          ? `<button type="button"${capsule ? "" : ' class="pg-tab"'} data-clip-tab data-clip-act="upgrade">${esc(label)}</button>`
          : `<a${capsule ? "" : ' class="pg-tab"'} href="#/watch?tab=${id}"${tab === id ? ' aria-current="page"' : ""}>${esc(label)}</a>`
      ).join("")}</nav>`;

      const unscope = SG.shell.scopeSearch({ id: "said", label: "Search Watch" });
      let disposed = false, hearingsCleanup = null, observer = null, library = null, player = null, hlsCleanup = null, active = null;
      let hlsFailedEl = null, wantPlay = false;
      let muted = phone, frame = 0, deskCtrl = null;
      let autoAdvance = SG.store.get("watch_auto_advance", true) !== false;

      /* ---------- Tab 1: Hearings (absorbed #/hearings hub) ---------- */
      if (tab === "live") {
        root.innerHTML = ui.page({
          title: "Watch", wide: true, cls: "wt-channel",
          body: tabsNav(false) + `<div id="wt-live-hub" data-wt-live-hub></div>`,
        });
        const hubHost = root.querySelector("[data-wt-live-hub]");
        const HH = SG.lane && SG.lane.hearingsHub;
        if (HH && hubHost) {
          const mounted = HH.mount(route, hubHost, { embedded: true, baseHash: "#/watch", tabParam: "live", tab: "watch" });
          hearingsCleanup = mounted && mounted.cleanup;
        }
        return {
          title: "Watch", tab: "watch",
          cleanup() {
            disposed = true;
            if (hearingsCleanup) hearingsCleanup();
            unscope();
          },
        };
      }

      /* ---------- Tab 3: My Clips ---------- */
      if (tab === "clips") {
        const browseSample = L.list({ scope: "all", filters: {}, compact: true }).slice(0, 6).map(momentEntry);
        const pickStripHtml = browseSample.length
          ? `<section class="wt-pick-strip" data-wt-pick-strip hidden><div class="wt-pick-strip-h"><h3 data-ui>Start from a highlight</h3>` +
            `<a class="sg-btn sg-btn--s sg-btn--quiet" href="#/watch?tab=highlights" data-ui>Browse all highlights</a></div>` +
            `<div class="wt-pick-grid">${browseSample.map((it) =>
              `<a class="wt-pick-card" href="${esc(L.link(it.id))}"><strong${tag(it.titleSrc)}>${esc(it.title)}</strong>` +
              `<small${tag(it.spSrc, it.roomSrc)}>${esc(it.who)}${it.who !== it.room ? ` · ${esc(it.room)}` : ""}</small></a>`
            ).join("")}</div></section>`
          : "";
        const body = gate
          ? `<div data-owned-clips>${ui.empty({ icon: "clip", title: "My Clips", body: "Upgrade to clip and share hearing moments.", action: { label: "Upgrade to Pro", attrs: 'data-clip-act="upgrade"', icon: "clip" } })}</div>${pickStripHtml}`
          : `<section id="wt-clips"><div data-library></div>${pickStripHtml}</section>`;
        root.innerHTML = ui.page({ title: "Watch", wide: true, cls: "wt-channel", body: tabsNav(false) + body });
        const view = root.firstElementChild;
        const fixClipsEmpty = (host) => {
          if (!host) return;
          const empty = host.querySelector(".sg-empty");
          const strip = view.querySelector("[data-wt-pick-strip]");
          if (strip) strip.hidden = !empty;
          if (!empty) return;
          const link = empty.querySelector('a[href="#/watch"]');
          if (link) {
            link.setAttribute("href", "#/watch?tab=highlights");
            const sp = link.querySelector("span");
            if (sp && /find a moment/i.test(sp.textContent)) sp.textContent = "Browse highlights";
          }
        };
        let mo = null;
        const host = view.querySelector("[data-library]");
        if (host && SG.lane.watchClips) {
          library = SG.lane.watchClips.mount(host, "clips", route);
          fixClipsEmpty(host);
          if (typeof MutationObserver === "function") {
            mo = new MutationObserver(() => fixClipsEmpty(host));
            mo.observe(host, { childList: true, subtree: true });
          }
        }
        if (gate && SG.lane.watchClips && SG.lane.watchClips.signedIn()) {
          SG.clipapi.mine().then((result) => {
            if (disposed || !result.renders?.length) return;
            const oh = view.querySelector("[data-owned-clips]");
            if (oh) {
              oh.replaceChildren();
              library = SG.lane.watchClips.mount(oh, "clips", route);
            }
          }).catch(() => {});
        }
        return {
          title: "Watch", tab: "watch",
          cleanup() {
            disposed = true;
            if (mo) mo.disconnect();
            library?.cleanup();
            unscope();
          },
        };
      }

      /* ---------- Tab 2: Highlights (Moments + API Picks with working filters) ---------- */
      let fScope = qa.scope === "following" || qa.all === "0" ? "following" : "all";
      let fChamber = ["H", "S", "J"].includes(String(qa.ch || "").toUpperCase()) ? String(qa.ch).toUpperCase() : "all";
      let fKind = KIND_OPTS.some((k) => k.value === qa.kind) ? qa.kind : "all";
      let fRoom = String(qa.room || "all");

      const allRawRows = L.list({ scope: fScope, filters: {}, pin: pin.id });
      const allEntries = allRawRows.map(momentEntry);
      /* Distinct rooms for committee filter */
      const rooms = [...new Set(allEntries.map((e) => e.room).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      if (fRoom !== "all" && !rooms.includes(fRoom)) fRoom = "all";

      const matchesKind = (e) => {
        if (fKind === "all") return true;
        if (fKind === "question") return e.kind === "question" || e.kind === "sponsor question";
        return e.kind === fKind;
      };
      let entries = allEntries.filter((e) =>
        (fChamber === "all" || e.chamber === fChamber) &&
        matchesKind(e) &&
        (fRoom === "all" || e.room === fRoom)
      );
      const quiet = !entries.length && fScope === "all" && fChamber === "all" && fKind === "all" && fRoom === "all";
      if (quiet) {
        for (const day of L.shelf()) for (const it of day.items) {
          const recording = L.fullVideo({ hearing_id: it.hid });
          const onAir = db(() => SG.db.onAir(it.hid), null);
          if (it.live || onAir || recording) entries.push(hearingEntry(it, day, recording, onAir));
        }
      }
      const latest = quiet && entries.length && !entries.some((it) => it.live);
      const first = entries[0];
      const waitFor = pin.id && !entries.some((x) => x.id === pin.id) && L.notYet(pin.id);
      const stage = !!(first && !waitFor);

      const filterBarHtml = () => {
        const scopeSeg = ui.seg([{ value: "all", label: "All" }, { value: "following", label: "Following" }], fScope, { name: "wt-scope", aria: "Scope", attrs: "data-wt-scope" });
        const chSel = ui.select(CH_OPTS, fChamber, { label: "Chamber", cls: "wt-fbar-sel", attrs: "data-wt-ch" });
        const kindSel = ui.select(KIND_OPTS, fKind, { label: "Kind", cls: "wt-fbar-sel", attrs: "data-wt-kind" });
        const roomOpts = [{ value: "all", label: "All committees" }, ...rooms.map((r) => ({ value: r, label: r }))];
        const roomSel = rooms.length > 1 ? ui.select(roomOpts, fRoom, { label: "Committee", cls: "wt-fbar-sel", attrs: "data-wt-room" }) : "";
        return `<div class="wt-fbar" role="region" aria-label="Filter highlights">${scopeSeg}${chSel}${kindSel}${roomSel}` +
          `<span class="wt-fbar-count" data-ui>${entries.length} ${entries.length === 1 ? "highlight" : "highlights"}</span></div>`;
      };

      let body = "";
      if (waitFor) {
        body = ui.empty({ icon: "clock", title: "This moment is not on the record yet", action: { label: "Browse highlights", href: "#/watch?tab=highlights" } });
      } else if (stage) {
        body = phone
          ? '<div class="wt-feed" data-watch-live tabindex="0" aria-label="Highlights">' +
            entries.slice(0, 3).map((it, i) => card(it, true, latest && !i, i > 0)).join("") + '</div>'
          : filterBarHtml() + '<div class="wt-theater" data-watch-live><div class="wt-main">' + card(first, false, latest, false) +
            '</div><aside class="wt-queue" aria-label="Up next"></aside></div>';
      } else {
        body = (phone ? "" : filterBarHtml()) + ui.empty({
          icon: "hearings",
          title: fScope === "following" ? "No highlights from what you follow yet" : "No matching highlights",
          action: { label: "Show all highlights", href: "#/watch?tab=highlights" },
        });
      }
      /* Unify API moments/picks cleanly inside Highlights when signed in (replaces unlinked ?tab=picks) */
      if (!phone && clips && SG.lane.watchClips && SG.lane.watchClips.signedIn && SG.lane.watchClips.signedIn()) {
        body += `<section class="wt-picks-sec" data-wt-picks-wrap hidden><h2 data-ui>Featured picks</h2><div data-library></div></section>`;
      }

      root.innerHTML = ui.page({
        title: "Watch", wide: true,
        cls: "wt-channel" + (phone && stage ? " wt-shorts sg-deck" : ""),
        body: tabsNav(phone && stage) + body,
      });

      const view = root.firstElementChild, feed = view.querySelector(".wt-feed"), main = view.querySelector(".wt-main");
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

      const byId = new Map(entries.map((it) => [it.id, it]));
      const latestCard = (item) => latest && item === first;

      function release() {
        hlsFailedEl = null;
        wantPlay = false;
        if (hlsCleanup) { hlsCleanup(); hlsCleanup = null; }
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
          active.querySelector("[data-play]")?.setAttribute("aria-label", "Play");
        }
        active = null;
      }

      function syncTranscript(el, sec) {
        const tx = el && el.querySelector("[data-wt-tx]");
        if (!tx) return;
        const ms = sec * 1000;
        let hit = null;
        tx.querySelectorAll(".wt-tx-row").forEach((r) => {
          const s = Number(r.dataset.wtSeek) || 0, e = Number(r.dataset.wtEnd) || s + 5000;
          const on = ms >= s - 250 && ms <= e + 250;
          r.toggleAttribute("data-tx-on", on);
          if (on) hit = r;
        });
        if (hit && hit.scrollIntoView) {
          const list = tx.querySelector(".wt-tx-list");
          if (list) {
            const lr = list.getBoundingClientRect(), hr = hit.getBoundingClientRect();
            if (hr.top < lr.top || hr.bottom > lr.bottom) hit.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
          }
        }
      }

      function activate(el, autoplay) {
        if (!el || document.hidden || disposed) return;
        if (active === el && player) return;
        release();
        active = el;
        wantPlay = !!autoplay;
        const item = byId.get(el.dataset.id);
        if (!item) return;
        const m = item.m;
        const oa = item.onAir || (item.hid ? db(() => SG.db.onAir(item.hid), null) : null);
        const hlsUrl = oa && oa.status === "live" && oa.stream && oa.stream.hls_url ? oa.stream.hls_url : null;
        const fullVideo = m && !m.pointer ? null : L.fullVideo(m || { hearing_id: item.hid });
        const url = hlsUrl || fullVideo?.url || m?.video;
        const play = el.querySelector("[data-play]"), sound = el.querySelector("[data-sound]");
        if (sound) {
          sound.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound");
          sound.setAttribute("aria-pressed", String(!muted));
          sound.disabled = !url;
        }
        if (play) {
          play.hidden = !url;
          if (url) play.setAttribute("aria-label", "Play");
        }
        if (!url) return;
        const v = document.createElement("video");
        player = v;
        const sourceIds = ui.ids(fullVideo?.src || m?.video_src || item.src);
        if (sourceIds.length) v.dataset.src = sourceIds.join(" ");
        v.playsInline = true;
        v.muted = muted;
        v.controls = !phone;
        v.preload = "none";
        v.setAttribute("aria-label", item.title);
        const start = m?.pointer ? L.hookStart(m) / 1000 : 0;
        const offset = m && pin.id === item.id ? L.startAt(m, pin.w != null ? SG.db.moment(m.id)?.words : [], pin) / 1000 : 0;
        const end = m?.pointer ? m.end_ms / 1000 : 0;
        const spanDur = end > start ? end - start : (item.duration ? item.duration / 1000 : 0);
        const scrub = el.querySelector("[data-wt-scrub]");
        const curLbl = el.querySelector("[data-wt-cur]");
        const durLbl = el.querySelector("[data-wt-dur]");

        v.addEventListener("loadedmetadata", () => {
          if (!hlsUrl && (start || offset)) v.currentTime = Math.min(start + offset, end ? end - 0.1 : v.duration || start + offset);
          const d = spanDur || (Number.isFinite(v.duration) ? v.duration : 0);
          if (durLbl && d > 0) durLbl.textContent = SG.time.mmss(d * 1000);
        }, { once: true });
        const state = () => {
          if (player !== v) return;
          el.classList.toggle("is-playing", !v.paused);
          if (play) play.setAttribute("aria-label", v.paused ? "Play" : "Pause");
        };
        v.onplay = () => { if (player === v) { wantPlay = true; state(); } };
        v.onplaying = () => { if (player === v) v.classList.add("is-ready"); };
        v.onpause = () => { if (player === v) { if (!v.error) wantPlay = false; state(); } };
        v.onvolumechange = () => { if (player === v) muted = v.muted; };
        const drill = el.querySelector("[data-full]");
        const hearingPath = drill?.getAttribute("href").split("?")[0];
        let advanced = false;
        const onAdvance = () => {
          if (advanced || !autoAdvance || !deskCtrl || phone) return;
          advanced = true;
          deskCtrl.next();
        };
        v.onended = () => { if (player === v) onAdvance(); };
        v.ontimeupdate = () => {
          if (player !== v) return;
          const base = m && !m.pointer ? (m.cut_offset_ms ?? m.start_ms) / 1000 : 0;
          const sec = Math.max(0, Math.floor(base + v.currentTime));
          if (drill && hearingPath) drill.href = hearingPath + "?t=" + sec;
          syncTranscript(el, base + v.currentTime);
          if (scrub) {
            const d = spanDur || (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 1);
            const rel = Math.max(0, Math.min(d, v.currentTime - start));
            scrub.value = String(Math.round((rel / d) * 1000));
            if (curLbl) curLbl.textContent = SG.time.mmss(rel * 1000);
          }
          if (end && v.currentTime >= end) {
            if (autoAdvance && deskCtrl && !phone) { v.pause(); onAdvance(); }
            else { v.pause(); v.currentTime = start; }
          }
        };
        if (scrub) {
          scrub.oninput = () => {
            if (player !== v) return;
            const d = spanDur || (Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0);
            if (d > 0) {
              const target = start + (Number(scrub.value) / 1000) * d;
              try { v.currentTime = target; } catch (e) {}
            }
          };
        }
        if (!hlsUrl) {
          v.onerror = () => {
            if (player === v) {
              el.classList.remove("is-playing");
              v.classList.remove("is-ready");
              if (play) play.setAttribute("aria-label", "Retry playback");
            }
          };
        }
        el.querySelector(".wt-screen").insertBefore(v, play);
        if (hlsUrl) {
          const stopHls = attachHls(v, hlsUrl, () => {
            if (player !== v) return;
            release();
            hlsFailedEl = el;
            if (play) play.setAttribute("aria-label", "Retry live stream");
          }, () => wantPlay && player === v);
          if (player === v) hlsCleanup = stopHls;
          else stopHls();
        } else {
          v.src = url;
          if (autoplay) v.play().catch(() => {});
        }
      }

      function togglePlay(el) {
        if (!el) return;
        if (active !== el || !player) {
          activate(el, true);
          return;
        }
        if (player.error) player.load();
        if (player.paused) {
          wantPlay = true;
          player.play().catch(() => {});
        } else {
          wantPlay = false;
          player.pause();
        }
      }

      function extend(el) {
        if (!feed || !el) return;
        const count = feed.childElementCount;
        if (el !== feed.lastElementChild && el.nextElementSibling !== feed.lastElementChild) return;
        entries.slice(count, count + 3).forEach((item) => {
          feed.insertAdjacentHTML("beforeend", card(item, true, false, true));
          observer.observe(feed.lastElementChild);
        });
      }

      let visible = null;
      if (feed) {
        observer = new IntersectionObserver((changes) => {
          for (const change of changes) {
            if (change.intersectionRatio >= 0.55) visible = change.target;
            else if (visible === change.target) visible = null;
          }
          if (!visible) { release(); return; }
          if (visible !== hlsFailedEl) activate(visible, !reduced());
          extend(visible);
        }, { root: feed, threshold: [0, 0.55] });
        [...feed.children].forEach((el) => observer.observe(el));
      } else if (main && first) {
        activate(main.firstElementChild, false);
        deskCtrl = SG.lane.watchDesk.render(view.querySelector(".wt-queue"), entries, {
          thumb: (item, selected) => thumb(item, selected),
          selected: first,
          autoAdvance,
          onAutoToggle(on) { autoAdvance = on; SG.store.set("watch_auto_advance", on); },
          select(item) {
            release();
            main.innerHTML = card(item, false, latestCard(item), false);
            activate(main.firstElementChild, true);
            if (item.m) history.replaceState(history.state, "", L.link(item.id));
          },
        });
      }

      /* Filter bar URL updates for Highlights */
      const applyHighlightFilters = () => {
        const p = new URLSearchParams({ tab: "highlights" });
        if (fScope === "following") p.set("scope", "following");
        if (fChamber !== "all") p.set("ch", fChamber);
        if (fKind !== "all") p.set("kind", fKind);
        if (fRoom !== "all") p.set("room", fRoom);
        SG.go(`#/watch?${p.toString()}`);
      };
      const onChange = (e) => {
        const t = e.target;
        if (!t || !view.contains(t)) return;
        if (t.matches("[data-wt-ch]")) { fChamber = t.value; applyHighlightFilters(); }
        else if (t.matches("[data-wt-kind]")) { fKind = t.value; applyHighlightFilters(); }
        else if (t.matches("[data-wt-room]")) { fRoom = t.value; applyHighlightFilters(); }
      };
      view.addEventListener("change", onChange);
      const offSeg = SG.on("seg", (e) => {
        if (e && e.name === "wt-scope" && e.el && view.contains(e.el)) {
          fScope = e.value === "following" ? "following" : "all";
          applyHighlightFilters();
        }
      });

      /* Broken image -> clean intentional fallback (never a 404 icon or blank green monogram box) */
      view.addEventListener("error", (e) => {
        const img = e.target;
        const box = img?.tagName === "IMG" && img.parentElement?.classList.contains("wt-still") ? img.parentElement : null;
        if (box) box.outerHTML = fallbackTile(box.dataset.room || "", box.dataset.status || "");
      }, true);

      const onVisibility = () => {
        if (document.hidden) release();
        else activate(feed ? visible : main?.firstElementChild, !!feed && !reduced());
      };
      document.addEventListener("visibilitychange", onVisibility);

      /* Standard video keyboard shortcuts: Space / K (play/pause), J / L (-/+10s), Left / Right (-/+5s), M (mute).
         Captured before shell.js's global J/K row-stepper (matching clip.js). */
      const onKeydown = (e) => {
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (SG.oneKey && SG.oneKey(e))) return;
        const t = e.target;
        if (t && t.closest && t.closest("input, textarea, select, [contenteditable], dialog, [role='dialog']")) return;
        if (document.querySelector("dialog[open], [aria-modal='true'], .sg-layer:not([data-still])")) return;
        const cardEl = feed ? visible : main?.firstElementChild;
        if (!cardEl) return;
        const k = e.key;
        if (k === " " || k === "k" || k === "K") {
          if (k === " " && t && t.closest && t.closest("button, a, [role='tab']")) return;
          e.preventDefault();
          e.stopPropagation();
          togglePlay(cardEl);
        } else if (k === "j" || k === "J" || k === "l" || k === "L") {
          if (cardEl === hlsFailedEl) return;
          e.preventDefault();
          e.stopPropagation();
          activate(cardEl, false);
          if (!player) return;
          player.currentTime = Math.max(0, player.currentTime + (k.toLowerCase() === "l" ? 10 : -10));
        } else if (k === "ArrowLeft" || k === "ArrowRight") {
          if (t && t.closest && t.closest("[role='tablist'], [role='slider']")) return;
          if (cardEl === hlsFailedEl) return;
          e.preventDefault();
          e.stopPropagation();
          activate(cardEl, false);
          if (!player) return;
          player.currentTime = Math.max(0, player.currentTime + (k === "ArrowRight" ? 5 : -5));
        } else if (k === "m" || k === "M") {
          e.preventDefault();
          e.stopPropagation();
          if (cardEl === hlsFailedEl) {
            muted = !muted;
            const b = cardEl.querySelector("[data-sound]");
            if (b) { b.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound"); b.setAttribute("aria-pressed", String(!muted)); }
            return;
          }
          activate(cardEl, false);
          if (!player) return;
          muted = !player.muted;
          player.muted = muted;
          const b = cardEl.querySelector("[data-sound]");
          if (b) { b.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound"); b.setAttribute("aria-pressed", String(!muted)); }
        }
      };
      document.addEventListener("keydown", onKeydown, true);

      view.onclick = (e) => {
        const seekBtn = e.target.closest("[data-wt-seek]");
        if (seekBtn && view.contains(seekBtn)) {
          e.preventDefault();
          const el = seekBtn.closest(".wt-card");
          if (!el) return;
          activate(el, false);
          if (!player) return;
          const item = byId.get(el.dataset.id), m = item && item.m;
          const base = m && !m.pointer ? (m.cut_offset_ms ?? m.start_ms) / 1000 : 0;
          const target = Math.max(0, (Number(seekBtn.dataset.wtSeek) || 0) / 1000 - base);
          try { player.currentTime = target; player.play().catch(() => {}); } catch (err) {}
          return;
        }
        const el = e.target.closest(".wt-card");
        if (!el) return;
        if (e.target.closest("[data-sound]")) {
          if (el === hlsFailedEl) {
            muted = !muted;
            const b = el.querySelector("[data-sound]");
            if (b) { b.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound"); b.setAttribute("aria-pressed", String(!muted)); }
            return;
          }
          activate(el, false);
          if (!player) return;
          muted = !muted;
          player.muted = muted;
          const b = el.querySelector("[data-sound]");
          b.firstElementChild.outerHTML = ui.icon(muted ? "mute" : "sound");
          b.setAttribute("aria-pressed", String(!muted));
        } else if (e.target.closest("[data-play]")) {
          togglePlay(el);
        }
      };

      /* Mount API featured picks inside Highlights when signed in */
      const picksHost = view.querySelector("[data-wt-picks-wrap] [data-library]");
      if (picksHost && SG.lane.watchClips) {
        frame = requestAnimationFrame(() => {
          if (disposed) return;
          library = SG.lane.watchClips.mount(picksHost, "moments", route);
          const wrap = view.querySelector("[data-wt-picks-wrap]");
          if (wrap) wrap.hidden = false;
        });
      }

      const rerender = () => { if (!disposed) SG.render(); };
      const offAir = SG.on("onair", () => {
        if (quiet || entries.some((it) => it.live || it.onAir)) rerender();
      });
      const offTick = SG.on("tick", ({ prev, now }) => {
        if (now < prev || (waitFor && SG.clock.isPast(waitFor.ends_at)) || now - prev > 60000) {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(rerender);
        }
      });
      mq.addEventListener("change", rerender);
      return {
        title: "Watch", tab: "watch",
        cleanup() {
          disposed = true;
          observer?.disconnect();
          view.removeEventListener("change", onChange);
          document.removeEventListener("visibilitychange", onVisibility);
          document.removeEventListener("keydown", onKeydown, true);
          mq.removeEventListener("change", rerender);
          cancelAnimationFrame(frame);
          release();
          library?.cleanup();
          offSeg();
          offAir();
          offTick();
          unscope();
        },
      };
    },
  });
})();
