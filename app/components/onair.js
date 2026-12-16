/* On air: a meeting in session before its recording lands (SG.onair, the platform's live feed).
   SG.ui.onAirCard(hearing): the Live now entry on Hearings and Today. The room, when it was called to order, the agenda
     item the room is on and how far through the agenda it is, and Watch.
   SG.ui.onAirAgenda(onAir): the agenda as the clerk marks it, each reached item with its time, the current one marked.
   SG.ui.onAirTranscript(transcript): the live transcript, final lines and the line still being heard.
   SG.ui.onAirPage(root, id): #/hearing/:id while the meeting is on air. The legislature's stream, what is up, the live
     transcript when a capture feed is named, and the agenda. Updates in place as the feed moves; when the meeting leaves
     the feed the route renders again (the recorded hearing, or not found until the recording lands). */
(function () {
  "use strict";
  const SG = window.SG;
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("onair:", e && e.message); return fallback; }
  };
  const tag = (...xs) => { const l = ui.ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const clock = (t) => SG.time.clock(SG.time.ms(t));
  const roomOf = (x) => (SG.say && SG.say("room", x.hearing_id || x.id)) || esc(x.short || x.title || "");
  const place = (x) => (SG.lane && SG.lane.hearing && SG.lane.hearing.place ? SG.lane.hearing.place(x.location_record || x.location) : x.location);
  const sep = `<i class="hearing-sep" aria-hidden="true"></i>`;

  /* the live mark: dot and "Live" in the live colour */
  const liveMark = (src) => `<span class="onair-live sg-live-t"${tag(src)}>${ui.dot()}<span>Live</span></span>`;
  const pending = (oa) => oa.status && oa.status !== "live";
  const mark = (oa) => pending(oa)
    ? `<span class="onair-live"${tag(oa.src)}>${oa.status === "ended" ? "Ended · Recording pending" : oa.status === "likely_ended" ? "Likely ended" : "Status uncertain"}</span>`
    : liveMark(oa.src);
  /* "Since 1:38 PM" (the call to order) and the room where the record spells one out */
  const metaLine = (x, o = {}) => {
    /* o.called: the kit's specimen, a meeting shown on air away from the clock, prints its call to order itself */
    const c = o.called && x.on_air && x.on_air.called;
    const oa = x.on_air;
    const last = oa && oa.last_speech_at;
    const since = oa && pending(oa)
      ? (last && Number.isFinite(Date.parse(last)) ? `<span${tag(oa.src)}>Last words ${esc(clock(last))}</span>` : "")
      : c ? `<span${tag(c.src)}>Since ${esc(SG.time.clock(c.at))}</span>` : SG.say("met", x.hearing_id || x.id) || "";
    const where = place(x) ? `<span${tag(x.src)}>${esc(place(x))}</span>` : "";
    return [since, where].filter(Boolean).join(sep);
  };
  /* one tick a posted item: reached, current, still ahead */
  const progress = (oa) => {
    const a = oa.agenda || [];
    if (pending(oa) || a.length < 2) return "";
    const cur = a.findIndex((it) => it.current), n = cur + 1;
    const ticks = a.map((it, i) => `<i data-state="${i === cur ? "now" : it.at || i < cur ? "done" : "next"}"></i>`).join("");
    return `<span class="onair-prog" role="img" aria-label="${esc(n ? `Agenda item ${n} of ${a.length}` : `${a.length} agenda items`)}"${tag(oa.src)}>${ticks}</span>`;
  };
  /* what is up: the agenda item the room is on, with the time the clerk marked it */
  const nowRow = (oa) => {
    const c = oa && oa.current;
    if (!c) return "";
    const billHref = c.bill_ref ? `#/bill/${c.bill_ref.split(":").slice(1).join(":")}` : "";
    const bill = c.bill ? (c.bill_ref && allow(billHref) ? `<a class="onair-bill" href="${esc(`#/bill/${c.bill_ref.split(":").slice(1).join(":")}`)}"${tag(c.bill_ref)}>${esc(c.bill)}</a>` : `<span class="onair-bill"${tag(c.src)}>${esc(c.bill)}</span>`) : "";
    return `<div class="onair-now"><span class="onair-now-k" data-ui>${pending(oa) ? "Last agenda item" : "Now"}</span><p class="onair-now-t"><span${tag(c.src)}>${esc(c.label)}</span>${bill}</p>` +
      `${c.at ? `<span class="onair-now-at"${tag(c.src)}>${esc(clock(c.at))}</span>` : ""}</div>`;
  };

  ui.onAirCard = (x, o = {}) => {
    const oa = x && x.on_air;
    if (!oa) return "";
    const href = o.href || x.route;
    const open = allow(href);
    const CV = SG.lane && SG.lane.coverage;
    const recapPill = CV ? CV.pillHtml(x) : "";
    return `<article class="onair-card" data-item data-ref="${esc(x.id)}"${o.attrs ? " " + o.attrs : ""}>` +
      `<div class="onair-card-h">${mark(oa)}${progress(oa)}</div>` +
      (open ? `<a class="onair-card-t" href="${esc(href)}"${tag(x.src)}>${roomOf(x)}</a>` : `<span class="onair-card-t"${tag(x.src)}>${roomOf(x)}</span>`) +
      `<p class="hearing-card-m">${metaLine(x, o)}</p>${nowRow(oa)}` +
      ((open && can("watch")) || recapPill ? `<div class="onair-card-acts">${open && can("watch") ? ui.button(pending(oa) ? "Open hearing" : "Watch", { kind: "spruce", live: !pending(oa), href }) : ""}${recapPill}</div>` : "") + `</article>`;
  };

  ui.onAirAgenda = (oa) => {
    const a = (oa && oa.agenda) || [];
    if (!a.length) return "";
    return `<ol class="onair-agenda">` + a.map((it) => {
      const state = it.current ? "now" : it.at ? "done" : "next";
      return `<li class="onair-ag" data-state="${state}"${it.current ? ' aria-current="step"' : ""}>` +
        `<span class="onair-ag-at"${it.at ? tag(it.src) : " data-ui"}>${it.at ? esc(clock(it.at)) : ""}</span>` +
        `<span class="onair-ag-b"><span class="onair-ag-t"${tag(it.src)}>${esc(it.label)}${it.bill ? ` <span class="onair-bill">${esc(it.bill)}</span>` : ""}</span>` +
        `${it.who ? `<span class="onair-ag-who"${tag(it.src)}>${esc(it.who)}</span>` : ""}</span></li>`;
    }).join("") + `</ol>`;
  };

  ui.onAirTranscript = (tx, inactive = false) => {
    const lines = (tx && tx.lines) || [];
    if (!lines.length) return `<div class="onair-tx-empty">${ui.empty({ icon: "sound", title: inactive ? "Transcript unavailable" : "Listening" })}</div>`;
    const body = lines.map((l) => `<p class="onair-tx-l"${l.final ? "" : " data-partial"}${tag(l.src)}>${esc(l.text)}</p>`).join("");
    return `<div class="onair-tx-lines" tabindex="0" role="group" aria-label="Transcript text" aria-live="off">${body}</div>`;
  };

  /* ---------- the stream ---------- */
  const HLS = "core/vendor/hls/hls.light.min.js";
  let hlsLib = null;
  const loadHls = () => hlsLib || (hlsLib = new Promise((res, rej) => {
    if (window.Hls) { res(window.Hls); return; }
    const s = document.createElement("script");
    s.src = HLS;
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
  /* Play the legislature's HLS stream in a <video>:
     - Apple Safari & iOS WebKit: native <video src> first (preserves AirPlay and avoids SLIQ CORS), falling back once to hls.js on error.
     - Chrome, Edge 159+, Firefox, Android: hls.js first with bounded retries, falling back to native only if hls.js fails to load or is unsupported.
     onFail runs once after all recovery paths fail. */
  const attach = (video, url, onFail) => {
    let hls = null, stopped = false, failed = false, retryTimer = null, nativeErr = null;
    const clearRetry = () => { if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; } };
    const clearNativeErr = () => { if (nativeErr) { video.removeEventListener("error", nativeErr); nativeErr = null; } };
    const fail = () => {
      if (failed || stopped) return;
      failed = true;
      clearRetry();
      clearNativeErr();
      if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
      onFail();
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
      if (video.play) video.play().catch(() => {});
    };
    const attachHlsJs = (onUnsupported) => {
      if (stopped || failed) return;
      loadHls().then((Hls) => {
        if (stopped || failed) return;
        if (!Hls || !Hls.isSupported()) { onUnsupported(); return; }
        let netRetries = 0, mediaRetries = 0;
        hls = new Hls({ liveDurationInfinity: true, backBufferLength: 60 });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!stopped && !failed && video.play) video.play().catch(() => {});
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
      }).catch(() => {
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
      video.removeAttribute("src");
      if (video.load) video.load();
    };
  };

  ui.onAirPage = (root, id) => {
    const h0 = db(() => SG.db.hearing(id), null);
    const oa0 = h0 && h0.on_air;
    if (!oa0) return null;
    const offs = [];
    const name = (SG.say && SG.say.text && SG.say.text("room", id)) || h0.short || h0.title;
    const feed = SG.onair && SG.onair.feed && SG.onair.feed();
    const stream = oa0.stream;
    const safePageUrl = (s) => (s && /^https:\/\//i.test(String(s.page_url || "")) ? s.page_url : null);
    const pageUrl = safePageUrl(stream);
    const player = stream?.hls_url && !["likely_ended", "ended"].includes(oa0.status)
      ? `<div class="onair-stage"><video class="onair-video" playsinline muted autoplay controls preload="none" aria-label="${esc(pending(oa0) ? name : `${name}, live`)}"${tag(oa0.src)}></video></div>`
      : "";
    const srcLink = pageUrl ? `<a class="onair-out" href="${esc(pageUrl)}" target="_blank" rel="noopener"${tag(oa0.src)}>${ui.icon("link")}<span>Legislature's stream</span></a>` : "";
    const CV = SG.lane && SG.lane.coverage;
    const onAirPingsHtml = () => {
      if (pending(oa0) || !CV || typeof CV.livePings !== "function" || typeof CV.pingCardHtml !== "function") return "";
      const all = CV.livePings({ activeOnly: true });
      const here = all.filter((p) => p.hearing_key === id);
      const list = here.length ? here : all.slice(0, 2);
      if (!list.length) return "";
      return ui.section({
        title: "Live pings",
        body: `<div class="cv-pings-deck-grid">${list.map((p) => CV.pingCardHtml(p, { compact: true })).join("")}</div>`,
      });
    };
    const headerActs = CV && !pending(oa0)
      ? (typeof CV.statusPillHtml === "function" ? CV.statusPillHtml() : "") + CV.heroControlHtml(h0, { compact: true })
      : "";
    root.innerHTML = ui.page({
      title: name, titleSrc: h0.src, cls: "onair-pg", wide: true,
      facts: [mark(oa0), `<span data-onair="meta">${metaLine(h0)}</span>`],
      actions: headerActs,
      body: `<div class="onair-grid"><div class="onair-main">${player}<div data-onair="now">${nowRow(oa0)}</div>` +
        (feed ? ui.section({ title: pending(oa0) ? "Transcript" : "Live transcript", cls: "onair-tx", body: `<div data-onair="tx">${ui.onAirTranscript(SG.onair.transcript(oa0.sliq_content_id), pending(oa0))}</div>` }) : "") +
        `</div><aside class="onair-side"><div data-onair="pings">${onAirPingsHtml()}</div>${ui.section({ title: "Agenda", body: `<div data-onair="agenda">${ui.onAirAgenda(oa0)}</div>` })}${srcLink}</aside></div>`,
    });
    const q = (k) => root.querySelector(`[data-onair="${k}"]`);
    let stopStream = null;
    offs.push(() => { if (stopStream) { stopStream(); stopStream = null; } });
    const videoMarkup = `<video class="onair-video" playsinline muted autoplay controls preload="none" aria-label="${esc(pending(oa0) ? name : `${name}, live`)}"${tag(oa0.src)}></video>`;
    const mountStream = (remount) => {
      if (stopStream) { stopStream(); stopStream = null; }
      const stage = root.querySelector(".onair-stage");
      if (!stage || !stream?.hls_url) return;
      if (remount) {
        stage.classList.remove("onair-stage--off");
        stage.innerHTML = videoMarkup;
      }
      const v = stage.querySelector(".onair-video");
      if (!v) return;
      let failedSync = false;
      const stop = attach(v, stream.hls_url, () => {
        failedSync = true;
        stopStream = null;
        const cur = root.querySelector(".onair-stage");
        if (!cur) return;
        cur.classList.add("onair-stage--off");
        const actions = [{ label: "Retry stream", icon: "again", attrs: 'data-onair="retry"' }];
        if (pageUrl) actions.push({ label: "Open the legislature's stream", href: pageUrl, attrs: 'target="_blank" rel="noopener"' });
        cur.innerHTML = ui.empty({ icon: "record", title: "The stream did not load", actions });
        const retryBtn = cur.querySelector('[data-onair="retry"]');
        if (retryBtn) retryBtn.addEventListener("click", () => mountStream(true), { once: true });
      });
      if (!failedSync) stopStream = stop;
    };
    if (root.querySelector(".onair-video") && stream) mountStream(false);
    /* the transcript follows the newest line unless the reader has scrolled back */
    const pinned = () => { const el = q("tx"), l = el && el.querySelector(".onair-tx-lines"); return !l || l.scrollHeight - l.scrollTop - l.clientHeight < 48; };
    const toEnd = () => { const l = q("tx") && q("tx").querySelector(".onair-tx-lines"); if (l) l.scrollTop = l.scrollHeight; };
    if (feed) {
      offs.push(SG.onair.follow(oa0.sliq_content_id, (tx) => {
        const el = q("tx");
        if (!el) return;
        const keep = pinned(), was = el.querySelector(".onair-tx-lines"), top = was ? was.scrollTop : 0;
        const focused = was && was === document.activeElement;
        el.innerHTML = ui.onAirTranscript(tx, pending(oa0));
        const lines = el.querySelector(".onair-tx-lines");
        if (focused && lines) lines.focus({ preventScroll: true });
        if (keep) toEnd();
        else if (lines) lines.scrollTop = top;
      }));
    }
    offs.push(SG.on("coverage:pings", () => {
      const el = q("pings");
      if (el) el.innerHTML = onAirPingsHtml();
    }));
    offs.push(SG.on("onair", () => {
      const h = db(() => SG.db.hearing(id), null);
      if (!h || !h.on_air || h.on_air.status !== oa0.status ||
          h.on_air.sliq_content_id !== oa0.sliq_content_id ||
          (h.on_air.stream?.hls_url || null) !== (stream?.hls_url || null) ||
          safePageUrl(h.on_air.stream) !== pageUrl) {
        SG.render();
        return;
      }
      const set = (k, html) => { const el = q(k); if (el && el.innerHTML !== html) el.innerHTML = html; };
      set("meta", metaLine(h));
      set("now", nowRow(h.on_air));
      set("agenda", ui.onAirAgenda(h.on_air));
    }));
    if (SG.shell && SG.shell.title) SG.shell.title(name, h0.src);
    if (SG.shell && SG.shell.back) SG.shell.back("#/hearings");
    return { title: name, tab: "hearings", cleanup() { offs.forEach((f) => { try { f(); } catch (e) { /* gone */ } }); } };
  };

  /* ---------- kit entries ----------
     The kit runs on the replay, where nothing is on the live feed: the specimens dress a recorded meeting in the feed's
     shape. */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const JBC = "80bcc764-286c-4aec-b9fd-e43b141e8378";
    /* a room live at the kit's clock with a posted agenda (else Joint Budget), its posted agenda with the call to order reached at the
       meeting's own start and the next item current; no other time is made up */
    const sample = () => {
      const lids = ((db(() => SG.db.live(), null) || {}).hearings || []).map((x) => x.hearing_id);
      const h = [...lids, JBC].map((id) => db(() => SG.db.hearing(id), null)).find((x) => x && x.agenda && (x.agenda.items || []).length > 1);
      if (!h) return null;
      const at = h.started_at || (h.t0 && h.t0.at), items = ((h.agenda && h.agenda.items) || []).slice(0, 6);
      const agenda = items.map((it, i) => ({ idx: i, label: it.text || it.label || "", who: (it.sub_items || [])[0] || null, bill: null, bill_ref: null,
        at: i === 0 && at ? at : null, current: i === 1, src: ui.ids(h.agenda && h.agenda.id, h.src) }));
      return { ...h, on_air: { hearing_id: h.hearing_id, called: at ? { at, src: h.src } : null, current: agenda[1] || null, agenda, stream: null, src: ui.ids(h.src) } };
    };
    const page = (html) => `<div class="hearing-kit">${html}</div>`;
    kit.add({ id: "onair", group: "Blocks", name: "On air: card, agenda and live transcript", frame: "phone",
      helper: "SG.ui.onAirCard(hearing) · SG.ui.onAirAgenda(hearing.on_air) · SG.ui.onAirTranscript(SG.onair.transcript(sliq)) · SG.ui.onAirPage(root, id) · SG.onair.poll() · SG.db.setOnAir(feed)",
      variants: ["Live now card: called to order, the item the room is on, agenda progress, Watch", "agenda: reached items with the clerk's time, the current item marked, items ahead", "live transcript: final lines, the line still being heard"],
      demo: () => {
        const x = sample();
        if (!x) return page("");
        /* the transcript specimen is the meeting's own first passages, the last one shown as still being heard */
        const segs = ((db(() => SG.db.transcript(x.hearing_id), null) || db(() => SG.db.transcript(JBC), null) || {}).segments || []).filter((sg) => !sg.future).slice(0, 3);
        const tx = { lines: segs.map((sg, i) => ({ id: sg.id, text: sg.text, final: i < segs.length - 1, at: sg.at, src: ui.ids(sg.src || sg.id) })), src: ui.ids(segs.map((sg) => sg.src || sg.id)) };
        return page(`<div style="display:grid;gap:var(--s-4)">${ui.onAirCard(x, { called: true })}${ui.panel({ title: "Agenda", body: ui.onAirAgenda(x.on_air) })}<div class="onair-tx">${ui.onAirTranscript(tx)}</div></div>`);
      } });
  }
})();
