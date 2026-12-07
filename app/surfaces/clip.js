/* #/clip/:moment: cut a clip from one moment's own words, word timing and room video.
   #/clip/live/:hearing?s=&e=: the same stage on the live record from the clip service (core/clipapi.js), for any
   hearing the service holds: s and e are milliseconds into the hearing video, base (optional) the video's start on
   the wall clock, back the page to return to. Make clip there asks the service for the MP4, after the reader
   confirms who is speaking; the finished clip downloads, shares as a file and gets a public page.
   A focused route (no sidebar). Desktop: the card on a stage with the words panel beside it. Phone: the stage
   fills the screen and the words ride in a bottom sheet. The selection lives in memory per moment, never in
   the URL, so a replay tick, a theme change or a style change never loses the reader's place.
   Nothing posts from here: share opens the viewer's own apps, and the public page exists only once made. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const L = (SG.lane || {}).clip;
  const STATE = new Map();
  /* the reader's studio settings, kept in this browser: format (9:16, 16:9, 1:1), presentation (broadcast or editorial;
     1:1 is always editorial), theme, room video (editorial), captions (broadcast) and the source mark */
  const PREF = { layout: ["tall", "wide", "square"], style: ["broadcast", "editorial"], look: ["paper", "walnut", "slate"], video: ["on", "off"], brand: ["on", "off"], caps: ["on", "off"] };
  const pref = (k) => { const v = SG.store.get("clip_" + k, null); return PREF[k].includes(v) ? v : PREF[k][0]; };
  const savedPrefs = () => {
    const layout = pref("layout");
    return { layout, style: L ? L.styleOf(layout, pref("style")) : "editorial", look: pref("look"), video: pref("video"), brand: pref("brand"), caps: pref("caps") };
  };
  /* the room video is always in a broadcast card */
  const videoOn = (p) => p.style === "broadcast" || p.video === "on";
  const SPEEDS = [1, 1.25, 1.5];
  const haptic = (k) => { try { if (SG.native && SG.native.available) SG.native.haptic(k); } catch (e) { /* browsers get nothing */ } };
  const typing = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const srcA = (list) => (list && list.length ? ` data-src="${esc(list.join(" "))}"` : " data-ui");
  const canSave = () => location.protocol !== "file:" && !!(window.HTMLCanvasElement && HTMLCanvasElement.prototype.toBlob);
  /* a share sheet needs an http link and either the app shell or the browser's own share; otherwise Share copies */
  const canSheet = () => /^https?:/i.test(location.protocol) && !!((SG.native && SG.native.available && typeof SG.native.share === "function") || navigator.share);

  /* ---------- room framing: how the room video sits in the card's room window (live clips) ----------
     The same math as the clip service's render (clip-api render/pipeline.ts composeFilter, render/layout.ts roomCrop):
     the broadcast above its own name banner is scaled to cover the window times the zoom, then x and y (0 to 1) place
     the window in the spare width and height. The preview draws the video in that box, so what is framed is what renders. */
  const FRAME0 = { zoom: 1, x: 0.5, y: 0 }, ZMAX = 4;
  const clampN = (v, lo, hi) => Math.min(Math.max(Number.isFinite(v) ? v : lo, lo), hi);
  const fClamp = (f) => ({ zoom: clampN(f.zoom, 1, ZMAX), x: clampN(f.x, 0, 1), y: clampN(f.y, 0, 1) });
  const fPlain = (f) => !f || (f.zoom === 1 && f.x === 0.5 && f.y === 0);
  /* where the broadcast's own name banner starts, as a share of the height: the service's roomCrop */
  const chyronTop = (mm) => (/LEGISLATIVE COUNCIL|\bALC\b/i.test((mm && mm.hearing_title) || "") ? 0.72 : mm && mm.kind === "floor" ? 0.78 : 0.74);
  /* the full 16:9 picture's box inside a zw x zh window, in window pixels */
  const fPlace = (zw, zh, frame, ct) => {
    const f = fClamp(frame), aspect = 16 / (9 * ct);
    const rw = Math.max(zw * f.zoom, zh * f.zoom * aspect), rh = rw / aspect;
    return { left: -(rw - zw) * f.x, top: -(rh - zh) * f.y, width: rw, height: (rw * 9) / 16 };
  };
  /* a drag of dx, dy window pixels: dragging right shows more of the left side, like moving a photo */
  const fPan = (f0, dx, dy, zw, zh, ct) => {
    const b = fPlace(zw, zh, f0, ct), sw = b.width - zw, sh = (b.width * 9 * ct) / 16 - zh;
    return fClamp({ zoom: f0.zoom, x: sw > 0.5 ? f0.x - dx / sw : f0.x, y: sh > 0.5 ? f0.y - dy / sh : f0.y });
  };
  /* zoom to z, keeping the window's centre on the same spot of the room */
  const fZoom = (f0, z, zw, zh, ct) => {
    const a = fPlace(zw, zh, f0, ct), zoom = clampN(z, 1, ZMAX), px = zw / 2, py = zh / 2;
    const u = (px - a.left) / a.width, v = (py - a.top) / ((a.width * 9 * ct) / 16);
    const b = fPlace(zw, zh, { zoom, x: 0, y: 0 }, ct), bh = (b.width * 9 * ct) / 16, sw = b.width - zw, sh = bh - zh;
    return fClamp({ zoom, x: sw > 0.5 ? (u * b.width - px) / sw : 0.5, y: sh > 0.5 ? (v * bh - py) / sh : 0 });
  };
  const fText = (f) => `${f.zoom % 1 ? f.zoom.toFixed(2).replace(/0$/, "") : f.zoom}x`;

  SG.surface("clip", {
    routes: ["/clip/:id", "/clip/live/:id"],
    render(route, root) {
      /* desktop keeps the sidebar and top bar (B's page); the phone hides the capsule for the clip's own bottom bar */
      if (!SG.shell.isDesk(root)) SG.shell.chrome("focus");
      const view = SG.h(`<div class="clip"></div>`);
      root.appendChild(view);
      if (!L) { view.innerHTML = ui.empty({ icon: "clip", title: "Clip", body: "The clip tools did not load." }); return { title: "Clip", tab: "watch" }; }
      const live = /^\/clip\/live\//.test(route.path || "");
      const cleanup = mount(view, String(route.params.id || ""), route.query || {}, live);
      return { title: "Make a clip", tab: live ? "clips" : "watch", cleanup };
    },
  });

  function mount(view, id, query, live) {
    const demo = L.sampleAccount();
    const offs = [], timers = new Set();
    let g = live ? { state: "loading" } : L.get(id, { pastOnly: false }), m = null, st = null, video = null, ro = null, raf = 0, cardRaf = 0;
    /* live: the service's render for this selection, its public link, the MP4 for the share sheet, and the poll */
    let job = null, pub = null, pubBusy = false, pubErr = "", mp4 = null, mp4Url = "", polling = null;
    let drag = null, pan = null, suppress = false, making = false, alive = true, wasDesk = null;
    /* a passage with segment timing only has no word times to run broadcast captions on: it shows as an editorial card,
       with no Broadcast choice */
    const prefs = () => { const p = savedPrefs(); return m && m.passageOnly ? { ...p, style: "editorial", fixed: true } : p; };
    const $ = (s) => view.querySelector(s);
    const $$ = (s) => [...view.querySelectorAll(s)];
    const wait = (fn, t) => { const h = setTimeout(() => { timers.delete(h); if (alive) fn(); }, t); timers.add(h); return h; };
    const desk = () => SG.shell.isDesk(view);
    /* rule 50: the toast keeps what it confirms (the tapped control's row) in view above it */
    /* one at a time: a new toast closes the one before, so they never stack over the panel */
    let lastToast = null;
    const toast = (text, from) => {
      if (lastToast && lastToast.close) { try { lastToast.close(); } catch (e) { /* gone */ } }
      lastToast = ui.toast(text, { icon: "check", from, near: from && from.closest ? from.closest(".clip-row, .clip-foot, .clip-dbar, [data-pane]") || from : undefined }) || null;
      return lastToast;
    };

    /* ?t0=&t1= (seconds into the hearing video, as Clip keeps them) reopens the viewer's own cut */
    const cutOf = (mm) => {
      const t0 = parseFloat(query && query.t0), t1 = parseFloat(query && query.t1), ws = mm.words || [];
      if (!isFinite(t0) || !isFinite(t1) || t1 <= t0 || !ws.length) return null;
      /* word times are milliseconds into the cut; the link carries seconds into the hearing video */
      const off = mm.cut_offset_ms || 0, eps = 0.05, sec = (ms) => (off + ms) / 1000;
      let a = -1, b = -1;
      ws.forEach((w, i) => { if (sec(w.s) >= t0 - eps && sec(w.e) <= t1 + eps) { if (a < 0) a = i; b = i; } });
      return a >= 0 && b >= a ? { a, b } : null;
    };
    const stOf = (mm) => {
      let s = STATE.get(mm.id);
      const cut = cutOf(mm);
      if (cut && s && (s.a !== cut.a || s.b !== cut.b)) s = null;
      if (!s) {
        const sel = cut || (mm.live && mm.sel ? L.clamp(mm, mm.sel.a, mm.sel.b, "a") : L.defaultSel(mm)), w = L.window(mm, sel.a, sel.b);
        s = { a: sel.a, b: sel.b, lo: w.lo, hi: w.hi, pending: null, tab: "words", edits: {}, speed: 1 };
        /* a recorded moment opens framed on the speaker's own frame (the still's focus), so a 9:16 crop finds them */
        if (!mm.live) {
          let fr = null;
          try { fr = SG.lane.today && SG.lane.today.frameOf ? SG.lane.today.frameOf(mm) : null; } catch (e) { fr = null; }
          const px = fr && fr.pos ? parseFloat(String(fr.pos)) : NaN;
          if (isFinite(px)) s.frame = fClamp({ zoom: 1, x: px / 100, y: 0 });
        }
        STATE.set(mm.id, s);
      }
      s.pending = null;
      s.made = false;
      s.open = false;
      s.edit = false;
      if (!s.edits) s.edits = {};
      if (!["words", "look", "share"].includes(s.tab)) s.tab = "words";
      return s;
    };

    /* ---------- painting ---------- */
    const paint = () => {
      stopPlay();
      if (ro) { ro.disconnect(); ro = null; }
      ["data-tab", "data-open", "data-made", "data-playing", "data-who-open"].forEach((a) => view.removeAttribute(a));
      view.setAttribute("data-state", g.state);
      if (live && g.state !== "ok") paintLiveGate();
      else if (g.state === "ok") paintOk();
      else paintGap();
    };

    /* the shell's one back control: the glass circle on the phone, "‹ Watch" at the top bar's leading edge on a desktop */
    const topBack = (fallback) => {
      try { if (SG.shell && typeof SG.shell.back === "function") SG.shell.back(fallback); } catch (e) { /* no shell */ }
    };
    // Word times are relative to the cut. The public hearing recording uses
    // the same timeline plus the cut's offset.
    let videoOffset = 0;
    const atWord = (i) => (videoOffset + m.words[i].s) / 1000;
    const withinCut = () => video.currentTime * 1000 - videoOffset;
    const playing = () => !!(video && !video.paused && !video.ended);

    const paintOk = () => {
      m = g.m;
      st = stOf(m);
      /* the reader's wording lives with the selection; the record's own words never change */
      m.edits = m.live ? st.edits : null;
      if (m.live) L.liveSpeaker(m, st.a);
      view.className = "clip";
      view.setAttribute("data-tab", st.tab);
      topBack(m.route);
      /* the studio: the head (kicker, "Make a clip", actions), then the dark stage on the left (format pill, the card,
         the transport and timeline) and the inspector on the right (speaker, then Transcript, Look, Share & Export).
         The phone stacks the inspector under the stage, with a bottom bar for Make clip. */
      const acts = `<span data-make class="clip-hmake">${makeBtn("head")}</span>` +
        (!demo && !m.live && canSave() ? ui.button("Download card", { kind: "secondary", icon: "download", cls: "clip-dl", attrs: 'data-clip="card"' }) : "");
      const TABS = [["words", "Transcript"], ["look", "Look"], ["share", "Share & Export"]];
      const tabs = `<div class="cs-tabs" role="tablist" aria-label="Clip editor">` + TABS.map(([k, l]) =>
        `<button class="cs-tab" type="button" role="tab" id="cs-tab-${k}" aria-controls="cs-panel-${k}" data-clip="tab" data-val="${k}" aria-selected="${st.tab === k}" tabindex="${st.tab === k ? 0 : -1}">${esc(l)}</button>`).join("") + `</div>`;
      const panel = (k, body) => `<div class="cs-pane" id="cs-panel-${k}" role="tabpanel" aria-labelledby="cs-tab-${k}" data-panel="${k}">${body}</div>`;
      const trim = m.passageOnly ? "" : `<div class="cs-trim" role="group" aria-label="Quick trim">` +
        `<button class="cs-pill" type="button" data-clip="sentence">${ui.icon("doc")}<span>Sentence</span></button>` +
        `<button class="cs-pill" type="button" data-clip="grow-a">${ui.icon("plus")}<span>Earlier</span></button>` +
        `<button class="cs-pill" type="button" data-clip="grow-b">${ui.icon("plus")}<span>Later</span></button>` +
        `<button class="cs-pill" type="button" data-clip="snap30">${ui.icon("clock")}<span data-ui>30s snap</span></button>` +
        `<span data-wording></span></div>`;
      const words = m.passageOnly
        ? `<blockquote class="clip-passage"${srcA(L.ids(m).words)}>${esc(m.caption)}</blockquote>${ui.machineLabel()}`
        : trim + `<div class="cs-meter" data-meter aria-live="polite"></div>` +
          `<div class="clip-scroll"><div class="clip-pane" data-pane="words"><div data-words></div></div></div>` +
          `<p class="clip-hint" data-hint data-ui></p>` +
          ui.clipNudge() +
          `<div class="clip-words-f">${ui.machineLabel ? ui.machineLabel() : ""}</div>`;
      view.innerHTML = ui.page({
        title: "Make a clip", flag: demo, attrs: demo ? "data-mark-scope" : "", kicker: kickerOf(m), actions: acts, wide: true, cls: "clip-pg",
        body:
        `<section class="clip-stage cs-stage sg-field sg-field--ink" aria-label="Clip preview">` +
          `<div class="cs-top" data-fmt></div>` +
          `<div class="clip-room"><div class="clip-fit"></div></div>` +
          `<div class="cs-deck" data-deck></div>` +
        `</section>` +
        `<aside class="clip-panel cs-insp" aria-label="Clip editor">` +
          (m.passageOnly && !m.speaker ? "" : `<div class="cs-who" data-who></div>`) +
          tabs +
          panel("words", words) +
          panel("look", `<div data-style="rows"></div>`) +
          panel("share", `<section class="clip-sec clip-sec--done" data-pane="done"></section><div class="cs-x" data-export></div>`) +
          `<div class="clip-foot"><span class="clip-foot-t" data-foot-t></span><span data-make>${makeBtn()}</span></div>` +
          `<div class="clip-dbar" data-dbar></div>` +
        `</aside>`,
      });
      const who = $("[data-who]");
      if (who) who.innerHTML = ui.clipWho(m);
      if (m.passageOnly) drawFootT(); else drawMeter();
      drawWords();
      drawHint();
      drawStyle();
      drawFmt();
      drawExport();
      paintCard();
      drawDeck(true);
      wasDesk = desk();
      if (window.ResizeObserver) {
        ro = new ResizeObserver(() => {
          sizeFit();
          applyFrame();
          const d = desk();
          if (d !== wasDesk) { wasDesk = d; drawHint(); }
        });
        ro.observe($(".clip-room"));
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (alive && g.state === "ok") { L.fitQuote($(".clip-card")); sizeFit(); } });
      requestAnimationFrame(() => { if (alive && st) reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")); });
    };
    /* the inspector's tabs: Transcript, Look, Share & Export */
    const setTab = (t, focus) => {
      if (!st || !["words", "look", "share"].includes(t)) return;
      st.tab = t;
      view.setAttribute("data-tab", t);
      $$(".cs-tab").forEach((b) => { const on = b.getAttribute("data-val") === t; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus({ preventScroll: true }); });
      if (t === "words") requestAnimationFrame(() => { if (alive && st) reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")); });
    };
    const drawFmt = () => { const box = $("[data-fmt]"); if (box) box.innerHTML = ui.clipFormat(prefs()); };
    /* the deck: drawn once, then moved in place (handles keep the pointer and focus) */
    const deckO = (t) => ({ a: st.a, b: st.b, lo: st.lo, hi: st.hi, t, playing: playing(), speed: st.speed || 1 });
    const headT = () => (video && video.readyState >= 1 ? Math.max(m.words[st.a].s, Math.min(m.words[st.b].e, withinCut())) : m.words[st.a].s);
    const drawDeck = (full) => {
      const box = $("[data-deck]");
      if (!box || !m || !st) return;
      if (full) box.innerHTML = ui.clipDeck(m, deckO(headT()));
      else L.deckSet(box, m, deckO(headT()));
    };
    /* Share & Export: the clip (an MP4 on a live clip), the card as a PNG, and the quote with its citation */
    const drawExport = () => {
      const box = $("[data-export]");
      if (!box || !m || !st) return;
      const p = prefs(), f = L.fmt(p.layout), len = L.span(L.dur(m, st.a, st.b));
      const look = p.style === "broadcast" ? "Broadcast" : L.lookName(p.look);
      const q = L.saidQuote(m, st.a, st.b);
      const row = (title, meta, act, cls) => `<div class="cs-x-row${cls ? " " + cls : ""}"><div class="cs-x-t"><h3 class="cs-x-h" data-ui>${esc(title)}</h3><p class="cs-x-m">${meta}</p></div>${act}</div>`;
      box.innerHTML =
        row(m.live ? "Video" : "Clip", `<span class="clip-num"${srcA(L.ids(m).time)}>${esc(len)}</span><span data-ui> · ${esc([m.live ? "MP4" : "", f.ratio, look].filter(Boolean).join(" · "))}</span>`, `<span data-make>${makeBtn()}</span>`, "cs-x-row--main") +
        (canSave() ? row("Card", `<span data-ui>PNG · ${esc(f.ratio)} · ${f.png} px wide</span>`, ui.button("Download card", { kind: "secondary", size: "s", icon: "download", attrs: 'data-clip="card"' })) : "") +
        row("Quote", `<span class="cs-x-q" data-quote${srcA(L.ids(m).words)}>${esc(q.length > 120 ? q.slice(0, 117).replace(/\s+\S*$/, "") + "…" : q)}</span>`, ui.button("Copy quote + citation", { kind: "secondary", size: "s", icon: "copy", attrs: 'data-clip="quote"' }));
    };
    const appUrl = ((window.SG_CONFIG && window.SG_CONFIG.appUrl) || "").replace(/\/+$/, "");
    const makeBtn = (at) => demo ? (SG.auth && SG.auth.available() ? ui.button("Sign in to save", {
      kind: "primary", icon: "person", cls: "clip-make", act: "signin",
    }) : appUrl ? ui.button("Sign in to save", {
      kind: "primary", icon: "person", cls: "clip-make",
      href: appUrl + "/signin.html?back=" + encodeURIComponent(appUrl + "/" + location.hash),
    }) : "") : ui.button("Make clip", { kind: "clip", size: at === "head" ? undefined : "lg", icon: "clip", cls: "clip-make", attrs: 'data-clip="make"' });
    /* the kicker: the room, then the day and time the moment was said */
    const kickerOf = (mm) => {
      const parts = [];
      try { parts.push(L.hearingName(mm)); } catch (e) { /* no room */ }
      try { if (mm.at) parts.push(`${SG.time.date(mm.at)}, ${SG.time.clock(mm.at)}`); } catch (e) { /* no time */ }
      return parts.filter(Boolean).map((t, i) => `<span class="${i ? "pg-kick-i" : "pg-kick-n"}"${srcA(L.ids(mm).time)}>${esc(t)}</span>`).join("");
    };
    /* the phone's bottom bar: the length and the card's layout and look */
    const drawFootT = () => {
      const box = $("[data-foot-t]");
      if (!box || !m || !st) return;
      const p = prefs();
      box.innerHTML = `<b class="clip-num"${srcA(L.ids(m).time)}>${esc(L.span(L.dur(m, st.a, st.b)))} selected</b><span data-ui>${L.fmt(p.layout).ratio} · ${p.style === "broadcast" ? "Broadcast" : L.lookName(p.look)}</span>`;
    };

    const paintCard = () => {
      cancelAnimationFrame(cardRaf);
      cardRaf = 0;
      const fit = $(".clip-fit");
      if (!fit || !m) return;
      const p = prefs();
      fit.setAttribute("data-layout", p.layout);
      const stage = $(".cs-stage");
      if (stage) stage.setAttribute("data-layout", p.layout);
      fit.innerHTML = ui.clipCard(m, { a: st.a, b: st.b, layout: p.layout, style: p.style, look: p.look, video: videoOn(p), brand: p.brand === "on", caps: p.caps === "on", tap: true });
      const slot = fit.querySelector(".clip-vid");
      if (!video) video = makeVideo();
      if (slot) {
        slot.insertBefore(video, slot.firstChild);
        if (video.paused) seek(st.a);
      }
      L.fitQuote(fit.querySelector(".clip-card"));
      sizeFit();
      applyFrame();
      /* the captions pick up where the playhead stands */
      if (video && video.readyState >= 1) paintAt(withinCut(), true);
    };
    /* ---------- room framing (live clips, room video on): drag the room, zoom up to 4x ---------- */
    const canFrame = () => !!(m && st && videoOn(prefs()));
    const frameOf = () => (st && st.frame) || FRAME0;
    const applyFrame = () => {
      const slot = $(".clip-vid");
      if (!slot || !video) return;
      if (!canFrame()) { ["left", "top", "width", "height"].forEach((k) => video.style.removeProperty(k)); slot.removeAttribute("data-frame"); return; }
      const zw = slot.clientWidth, zh = slot.clientHeight;
      if (!zw || !zh) return;
      const b = fPlace(zw, zh, frameOf(), chyronTop(m));
      video.style.left = `${b.left.toFixed(1)}px`;
      video.style.top = `${b.top.toFixed(1)}px`;
      video.style.width = `${b.width.toFixed(1)}px`;
      video.style.height = `${b.height.toFixed(1)}px`;
      slot.setAttribute("data-frame", "");
      slot.setAttribute("aria-description", "Drag the room video, or use the arrow keys, to frame it.");
    };
    /* the zoom controls follow the frame in place, so the slider keeps focus while it moves */
    const drawFrame = () => {
      const f = frameOf(), t = fText(f);
      $$("[data-clip-zoom]").forEach((r) => { if (+r.value !== f.zoom) r.value = String(f.zoom); r.setAttribute("aria-valuetext", t); });
      $$("[data-clip-zv]").forEach((o) => { o.textContent = t; });
      $$('[data-clip="frame-reset"]').forEach((b) => { b.disabled = fPlain(f); });
    };
    const setFrame = (f, done) => {
      if (!st) return;
      st.frame = fClamp(f);
      applyFrame();
      drawFrame();
      /* a live clip already made no longer matches the new framing: back to the preview, ready to make again */
      if (done && st.made) unmake();
    };
    const slotSize = () => { const slot = $(".clip-vid"); return slot ? { zw: slot.clientWidth, zh: slot.clientHeight, k: slot.getBoundingClientRect().width / (slot.clientWidth || 1) || 1 } : null; };
    const cardSoon = () => { if (!cardRaf) cardRaf = requestAnimationFrame(() => { cardRaf = 0; paintCard(); }); };

    const sizeFit = () => {
      const room = $(".clip-room"), fit = $(".clip-fit");
      if (!room || !fit) return;
      const f = L.fmt(fit.getAttribute("data-layout")), W = f.w, H = f.h;
      const cw = room.clientWidth, ch = room.clientHeight;
      if (!cw || !ch) return;
      const k = Math.max(0.2, Math.min(cw / W, ch / H, 1.3));
      fit.style.setProperty("--clip-k", k.toFixed(4));
    };

    const drawMeter = (over) => {
      const box = $("[data-meter]");
      if (!box) return;
      box.innerHTML = ui.clipMeter(m, { a: st.a, b: st.b, pending: st.pending });
      drawFootT();
      view.toggleAttribute("data-pending", st.pending != null);
      if (over) {
        const el = box.firstElementChild;
        el.classList.add("is-over");
        wait(() => el.classList.remove("is-over"), 1600);
      }
    };
    const drawWords = () => {
      const box = $("[data-words]");
      if (box) box.innerHTML = ui.clipWords(m, { a: st.a, b: st.b, lo: st.lo, hi: st.hi, pending: st.pending, edit: st.edit });
      drawWording();
    };
    /* the wording step, on a clip the clip service makes: change a word or leave it out of the captions */
    const edits = () => (m && m.live ? Object.keys(st.edits).filter((k) => L.isEdited(m, +k)).length : 0);
    const drawWording = () => {
      const box = $("[data-wording]");
      if (!box) return;
      if (!m || !m.live) { box.innerHTML = ""; return; }
      view.toggleAttribute("data-editing", !!st.edit);
      box.innerHTML = `<span class="clip-wording">` +
        (edits() ? `<button class="clip-textbtn" type="button" data-clip="unedit">Undo changes</button>` : "") +
        `<button class="cs-pill" type="button" data-clip="wording" aria-pressed="${st.edit ? "true" : "false"}">${ui.icon(st.edit ? "check" : "amend")}<span>${st.edit ? "Done" : "Edit wording"}</span></button>` +
        `</span>`;
    };
    /* one word at a time, in place: Enter or leaving the box keeps it, Escape puts it back, an empty box leaves it out */
    const editWord = (i) => {
      const el = $(`.clip-w[data-clip-w="${i}"]`);
      if (!el || el.querySelector("input")) return;
      const was = L.isEdited(m, i) ? String(st.edits[i]) : L.said(m, i);
      const box = document.createElement("input");
      box.className = "sg-input clip-wed";
      box.type = "text";
      box.value = was;
      box.maxLength = L.EDIT_CHARS;
      box.setAttribute("enterkeyhint", "done");
      box.setAttribute("autocomplete", "off");
      box.setAttribute("aria-label", `Change the word ${L.said(m, i)}. Leave it empty to leave the word out.`);
      box.style.setProperty("--clip-wed-ch", String(Math.max(3, was.length + 1)));
      el.textContent = "";
      el.appendChild(box);
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        const v = box.value.replace(/\s+/g, " ").trim();
        if (keep && v.split(" ").filter(Boolean).length > L.EDIT_WORDS) {
          done = false;
          drawHint(`Up to ${L.EDIT_WORDS} words in place of one.`);
          box.focus();
          return;
        }
        if (keep) {
          if (v === L.said(m, i)) delete st.edits[i]; else st.edits[i] = v;
          if (st.made) unmake();
        }
        drawWords();
        drawHint();
        cardSoon();
        const next = $(`.clip-w[data-clip-w="${i}"]`);
        if (next) next.focus({ preventScroll: true });
      };
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
      });
      box.addEventListener("input", () => box.style.setProperty("--clip-wed-ch", String(Math.max(3, box.value.length + 1))));
      box.addEventListener("blur", () => finish(true));
      box.focus();
      box.select();
    };
    const drawHint = (msg) => {
      const h = $("[data-hint]");
      if (!h) return;
      const pend = st.pending != null;
      h.toggleAttribute("data-pending", !!msg);
      /* the meter head asks for the end word (OWN-O26); the pane says it once, so it stays quiet while pending */
      /* it keeps its line box, so nothing in the Words list moves under the pointer on the first tap */
      h.hidden = false;
      h.style.visibility = pend && !msg ? "hidden" : "";
      h.textContent = msg || (st.edit ? "Tap a word to change it or leave it out." : "Pick the first and last word.");
    };
    const drawStyle = () => {
      const p = prefs();
      const rows = $('[data-style="rows"]');
      const frame = canFrame() ? frameOf() : null;
      if (rows) rows.innerHTML = ui.clipStyle({ ...p, frame, rows: true });
    };
    const drawDone = () => {
      if (m && m.live) { drawReady(); return; }
      const box = $('[data-pane="done"]'), bar = $("[data-dbar]");
      const p = prefs(), o = { a: st.a, b: st.b, layout: p.layout, style: p.style, look: p.look, video: p.video, download: canSave() };
      if (box) box.innerHTML = ui.clipDone(m, o);
      if (bar) bar.innerHTML = ui.clipDone(m, { ...o, compact: true });
      prepFile();
    };

    /* the words: classes change in place so the panel never jumps */
    const markWords = () => {
      const pend = st.pending;
      const inSel = (i) => (pend != null ? i === pend : i >= st.a && i <= st.b);
      $$(".clip-w").forEach((el) => {
        const i = +el.dataset.clipW, on = inSel(i);
        el.classList.toggle("is-in", on);
        el.classList.toggle("is-pend", pend === i);
        el.classList.toggle("is-a", pend != null ? pend === i : i === st.a);
        el.classList.toggle("is-b", pend != null ? pend === i : i === st.b);
        const sp = el.previousElementSibling;
        if (sp && sp.classList.contains("clip-sp")) sp.classList.toggle("is-in", on && inSel(i - 1));
      });
    };
    /* the window rests with the whole selection in view, clear of both soft edges (clip-select: the phone rested on its
       end, 1100 cut its last line); a selection taller than the window shows the end in hand (el) */
    const reveal = (el, smooth, other) => {
      const sc = $(".clip-scroll");
      if (!sc || !el || !sc.clientHeight) return;
      const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect(), pad = 56;
      const o2 = other && other !== el ? other.getBoundingClientRect() : r;
      const whole = Math.max(r.bottom, o2.bottom) - Math.min(r.top, o2.top) <= s.height - 2 * pad;
      const top = whole ? Math.min(r.top, o2.top) : r.top, bot = whole ? Math.max(r.bottom, o2.bottom) : r.bottom;
      let d = 0;
      if (top < s.top + pad) d = top - s.top - pad;
      else if (bot > s.bottom - pad) d = bot - s.bottom + pad;
      if (d) sc.scrollTo({ top: sc.scrollTop + d, behavior: smooth && ui.motion("dur-2") ? "smooth" : "auto" });
    };

    /* ---------- selection ---------- */
    const setSel = (a, b, o = {}) => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const c = L.clamp(m, lo, hi, o.keep || "a");
      const capped = c.b - c.a < hi - lo;
      st.a = c.a;
      st.b = c.b;
      st.pending = null;
      if (st.made) unmake();
      if (m.live && L.liveSpeaker(m, st.a)) { const who = $("[data-who]"); if (who) who.innerHTML = ui.clipWho(m); }
      let grew = false;
      if (st.a < st.lo) { st.lo = L.sentenceStart(m, st.a); grew = true; }
      if (st.b > st.hi) { st.hi = L.sentenceEnd(m, st.b); grew = true; }
      if (grew) drawWords(); else markWords();
      drawHint(capped ? "Clips stop at 1:30." : "");
      if (capped) wait(() => { if (st.pending == null) drawHint(); }, 1800);
      drawMeter(capped);
      if (playing()) { const t = withinCut(); if (t < m.words[st.a].s || t >= m.words[st.b].e) video.currentTime = atWord(st.a); }
      drawDeck();
      drawExport();
      if (o.now) paintCard(); else cardSoon();
      if (o.scroll) reveal($(`.clip-w.is-${o.scroll}`), true, $(`.clip-w.is-${o.scroll === "a" ? "b" : "a"}`));
      haptic("selection");
    };
    const tap = (i) => {
      if (st.pending == null) {
        st.pending = i;
        markWords();
        drawHint();
        drawMeter();
        haptic("selection");
        return;
      }
      const p = st.pending;
      setSel(p, i, { keep: p <= i ? "a" : "b" });
    };
    const nudge = (end, dir) => {
      if (st.made) return;
      st.pending = null;
      let a = st.a, b = st.b;
      if (end === "a") a = Math.max(0, Math.min(b, a + dir)); else b = Math.min(m.words.length - 1, Math.max(a, b + dir));
      if (a === st.a && b === st.b) { markWords(); drawHint(); drawMeter(); return; }
      if (L.dur(m, a, b) > L.CAP) { drawMeter(true); drawHint("Clips stop at 1:30."); wait(() => drawHint(), 1800); return; }
      setSel(a, b, { keep: end === "a" ? "b" : "a", scroll: end });
    };

    /* the quick trims: the whole sentence(s), a sentence more either side, or about 30 seconds from the start,
       ending on a sentence end when one gives at least 15 seconds */
    const quickTrim = (act) => {
      if (!st || st.made || !m) return;
      st.pending = null;
      const n = m.words.length;
      if (act === "sentence") { setSel(L.sentenceStart(m, st.a), L.sentenceEnd(m, st.b), { keep: "a", scroll: "a" }); return; }
      if (act === "grow-a") { if (st.a > 0) setSel(L.sentenceStart(m, st.a - 1), st.b, { keep: "b", scroll: "a" }); return; }
      if (act === "grow-b") { if (st.b < n - 1) setSel(st.a, L.sentenceEnd(m, st.b + 1), { keep: "a", scroll: "b" }); return; }
      const t0 = m.words[st.a].s;
      let b = st.a;
      while (b + 1 < n && m.words[b + 1].e - t0 <= 30000) b++;
      let e = b;
      while (e > st.a && !L.isEnd(m.words[e])) e--;
      if (e > st.a && m.words[e].e - t0 >= 15000) b = e;
      setSel(st.a, b, { keep: "a", scroll: "b" });
    };
    /* drag across words with a mouse or pen; on touch, drag from either end so the panel still scrolls */
    /* the timeline: drag In or Out (snapping to word boundaries, under the 1:30 cap), or press the track to move the
       playhead inside the selection; paused, the room video follows the handle so the reader sees the cut */
    let tl = null;
    const tlTime = (x) => {
      const tr = $("[data-tl-track]");
      if (!tr) return null;
      const r = tr.getBoundingClientRect(), d = L.domain(m, st.lo, st.hi);
      return d.s + Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * (d.e - d.s);
    };
    const tlMove = (x) => {
      const t = tlTime(x);
      if (t == null || !tl) return;
      if (tl.end === "ph") {
        const lo = m.words[st.a].s, hi = m.words[st.b].e - 40, at = Math.max(lo, Math.min(hi, t));
        if (video) { try { video.currentTime = (videoOffset + at) / 1000; } catch (e) { /* loading */ } }
        paintAt(at, !playing());
        L.deckSet($("[data-deck]"), m, deckO(at));
        return;
      }
      const n = m.words.length;
      if (tl.end === "a") {
        const i = L.wordAt(m, t, "a", 0, st.b);
        if (i !== st.a) { setSel(i, st.b, { keep: "b", now: false }); tl.moved = true; }
        if (!playing()) seek(st.a);
      } else {
        const i = L.wordAt(m, t, "b", st.a, n - 1);
        if (i !== st.b) { setSel(st.a, i, { keep: "a", now: false }); tl.moved = true; }
        if (!playing() && video && video.readyState >= 1) { try { video.currentTime = (videoOffset + m.words[st.b].s) / 1000; } catch (e) { /* loading */ } }
      }
    };
    const onDown = (e) => {
      if (st && m && e.button <= 0) {
        const hd = e.target.closest && e.target.closest(".cs-tl-h");
        const tr = !hd && e.target.closest && e.target.closest("[data-tl-track]");
        if ((hd || tr) && view.contains(hd || tr)) {
          if (hd && st.made) return;
          tl = { id: e.pointerId, end: hd ? hd.getAttribute("data-tl-h") : "ph", moved: false };
          e.preventDefault();
          if (hd) hd.focus({ preventScroll: true });
          view.setAttribute("data-scrub", "");
          if (!hd) tlMove(e.clientX);
          return;
        }
      }
      const fv = e.target.closest && e.target.closest(".clip-vid[data-frame]");
      if (fv && view.contains(fv) && e.button <= 0 && canFrame()) {
        pan = { id: e.pointerId, x: e.clientX, y: e.clientY, f: frameOf(), moved: false };
        if (e.pointerType !== "touch") e.preventDefault();
        return;
      }
      const w = e.target.closest && e.target.closest(".clip-w");
      if (!w || !view.contains(w) || e.button > 0 || st.made || st.edit) return;
      const i = +w.dataset.clipW;
      const grip = st.pending != null ? null : i === st.a ? "a" : i === st.b ? "b" : null;
      if (e.pointerType === "touch" && !grip) return;
      drag = { id: e.pointerId, anchor: grip === "a" ? st.b : grip === "b" ? st.a : i, last: i, moved: false };
      if (e.pointerType !== "touch") e.preventDefault();
    };
    const onMove = (e) => {
      if (tl && e.pointerId === tl.id) { tlMove(e.clientX); return; }
      if (pan && e.pointerId === pan.id) {
        const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
        if (!pan.moved && Math.hypot(dx, dy) < 6) return;
        pan.moved = true;
        const z = slotSize();
        if (z) setFrame(fPan(pan.f, dx / z.k, dy / z.k, z.zw, z.zh, chyronTop(m)), false);
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const w = el && el.closest && el.closest(".clip-w");
      if (!w || !view.contains(w)) return;
      const i = +w.dataset.clipW;
      if (i === drag.last) return;
      drag.last = i;
      drag.moved = true;
      setSel(drag.anchor, i, { keep: drag.anchor <= i ? "a" : "b" });
    };
    const onUp = (e) => {
      if (tl && e.pointerId === tl.id) {
        const end = tl.end, moved = tl.moved;
        tl = null;
        view.removeAttribute("data-scrub");
        if (moved && end !== "ph") { paintCard(); reveal($(`.clip-w.is-${end}`), true, $(`.clip-w.is-${end === "a" ? "b" : "a"}`)); }
        return;
      }
      if (pan && e.pointerId === pan.id) {
        /* a drag frames the room; only a plain tap plays */
        if (pan.moved) { suppress = true; wait(() => { suppress = false; }, 0); setFrame(frameOf(), true); }
        pan = null;
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) { suppress = true; wait(() => { suppress = false; }, 0); }
      drag = null;
    };

    /* ---------- room video: plays only inside the selection ---------- */
    const makeVideo = () => {
      const v = document.createElement("video");
      v.className = "clip-v";
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.preload = "auto";
      v.setAttribute("aria-label", "Room video");
      const frame = SG.lane.today?.frameOf?.(m);
      if (frame?.file || m.poster) v.poster = frame?.file || m.poster;
      const full = !m.live && m.full_hearing?.url;
      const hasFull = !!full && /^https:\/\//i.test(full) && full !== m.video;
      const loadSource = (useFull) => {
        videoOffset = useFull ? m.cut_offset_ms || 0 : 0;
        v.src = `${useFull ? full : m.video}#t=${atWord(st.a).toFixed(2)}`;
      };
      loadSource(demo && hasFull);
      if (hasFull) v.addEventListener("error", () => {
        if (alive) loadSource(!demo);
      }, { once: true });
      v.addEventListener("loadedmetadata", () => { if (v.paused && st) seek(st.a); });
      v.addEventListener("ended", () => stopPlay(true));
      return v;
    };
    const seek = (i) => { if (video && video.readyState >= 1) { try { video.currentTime = atWord(i); } catch (e) { /* not seekable yet */ } } };
    const syncPlay = () => {
      const on = playing();
      $$('.sg-btn[data-clip="play"]').forEach((b) => { b.innerHTML = `${ui.icon(on ? "pause" : "play")}<span>${on ? "Pause" : "Play"}</span>`; });
      $$(".cs-tp-play").forEach((b) => { b.innerHTML = ui.icon(on ? "pause" : "play"); b.setAttribute("aria-label", on ? "Pause" : "Play"); });
      $$(".clip-vid[data-tap]").forEach((el) => el.setAttribute("aria-label", on ? "Pause" : "Play the selection"));
      view.toggleAttribute("data-playing", on);
    };
    const startPlay = () => {
      if (!video || !m) return;
      const a = atWord(st.a), b = (videoOffset + m.words[st.b].e) / 1000;
      if (video.currentTime < a - 0.05 || video.currentTime >= b - 0.05) { try { video.currentTime = a; } catch (e) { /* loading */ } }
      video.muted = false;
      video.playbackRate = st.speed || 1;
      const pr = video.play();
      if (pr && pr.catch) pr.catch(() => { if (!alive || !video) return; video.muted = true; video.play().then(syncPlay, () => { cancelAnimationFrame(raf); raf = 0; syncPlay(); }); });
      view.setAttribute("data-playing", "");
      wait(syncPlay, 0);
      loop();
    };
    const stopPlay = (rewind) => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (video && !video.paused) video.pause();
      if (rewind && st && m) { seek(st.a); paintAt(-1, true); const q = $(".clip-quote"); if (q) q.scrollTop = 0; drawDeck(); }
      if (st) syncPlay();
    };
    const togglePlay = () => { if (playing()) stopPlay(); else startPlay(); };
    /* OWN-O4: the speaker's card hangs from the row that opened it: the row's own left edge and width (so it stays inside
       the editor panel at 1440 and 1100), its top just under the row (else just above it, else under it with its own
       scroll), never over the row, so the name and "Confirmed speaker" never show twice */
    const pinWho = (row, rec) => {
      const pane = rec && rec.panel;
      if (!pane || !row || !row.getBoundingClientRect) return;
      const host = pane.offsetParent;
      const hr = host ? host.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth };
      const k = host && host.offsetWidth ? hr.width / host.offsetWidth : 1;
      const H = host ? host.clientHeight : window.innerHeight;
      const rr = row.getBoundingClientRect();
      const ax = (rr.left - hr.left) / k, ay = (rr.top - hr.top) / k, aw = rr.width / k, ah = rr.height / k;
      pane.style.boxSizing = "border-box";
      pane.style.width = `${Math.round(aw)}px`;
      pane.style.maxHeight = ""; pane.style.overflowY = "";
      /* OWN-O4, rule 66: the popover opens in place of the row (same left, width and top), so its head
         is the row grown and "Rep. Les Eaves, Confirmed speaker" shows once; too tall for the room
         below, it ends at the row's bottom instead, still covering the row. */
      const ph = pane.offsetHeight, edge = 8;
      const below = H - edge - ay, above = ay + ah - edge;
      let top = ay, up = false, maxH = 0;
      if (ph > below) {
        if (ph <= above) { top = ay + ah - ph; up = true; }
        else if (above > below) { top = edge; maxH = above; up = true; }
        else maxH = below;
      }
      pane.style.left = `${Math.round(ax)}px`;
      pane.style.top = `${Math.round(top)}px`;
      if (maxH > 0) { pane.style.maxHeight = `${Math.round(maxH)}px`; pane.style.overflowY = "auto"; }
      pane.style.transformOrigin = up ? "50% 100%" : "50% 0";
    };
    /* the card at time t (ms on the moment's word clock): words said so far, the word being said, and in a broadcast
       card the caption run that holds it. t below the first word puts the card back at rest. */
    const paintAt = (t, rest) => {
      const card = $(".clip-card");
      if (!card || !m) return;
      const ws = [...card.querySelectorAll(".clip-quote .clip-cw")];
      let last = null, now = null;
      ws.forEach((el) => {
        const w = m.words[+el.dataset.i], said = t >= 0 && w.s <= t;
        el.classList.toggle("is-said", said);
        if (said) { last = el; if (t < w.e + 220) now = el; }
      });
      ws.forEach((el) => el.classList.toggle("is-now", el === now && !rest));
      if (card.dataset.style === "broadcast") {
        const k = last ? last.dataset.k : "0";
        if (card.getAttribute("data-k") !== k) {
          card.setAttribute("data-k", k);
          card.querySelectorAll(".clip-quote [data-k]").forEach((el) => el.classList.toggle("is-k", el.dataset.k === k));
        }
        return;
      }
      const q = card.querySelector(".clip-quote");
      if (q && last && q.hasAttribute("data-over")) {
        const want = Math.max(0, last.offsetTop - q.offsetTop - q.clientHeight * 0.55);
        if (want > q.scrollTop) q.scrollTop = want;
      }
    };
    const loop = () => {
      cancelAnimationFrame(raf);
      const step = () => {
        raf = 0;
        if (!alive || !video || !st) return;
        const t = withinCut();
        if (!video.paused && t >= m.words[st.b].e) { stopPlay(true); return; }
        paintAt(t);
        drawDeck();
        if (!video.paused) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    /* J and L, and the deck's buttons: five seconds back or on, inside the selection */
    const skip = (d) => {
      if (!video || !st || !m) return;
      const lo = m.words[st.a].s, hi = m.words[st.b].e - 40;
      const t = Math.max(lo, Math.min(hi, (video.readyState >= 1 ? withinCut() : lo) + d));
      try { video.currentTime = (videoOffset + t) / 1000; } catch (e) { /* not seekable yet */ }
      paintAt(t, !playing());
      drawDeck();
    };
    const cycleSpeed = (btn) => {
      const i = SPEEDS.indexOf(st.speed || 1);
      st.speed = SPEEDS[(i + 1) % SPEEDS.length];
      if (video) video.playbackRate = st.speed;
      $$(".cs-tp-sp").forEach((b) => { b.textContent = `${st.speed}x`; b.setAttribute("aria-label", `Playback speed ${st.speed}x`); });
    };

    /* ---------- the phone sheet ---------- */
    const setOpen = (open) => {
      if (!st || st.open === !!open) return;
      const panel = $(".clip-panel");
      const h0 = panel ? panel.getBoundingClientRect().height : 0;
      st.open = !!open;
      view.toggleAttribute("data-open", st.open);
      const grab = $(".clip-grab");
      if (grab) { grab.setAttribute("aria-expanded", String(st.open)); grab.setAttribute("aria-label", st.open ? "Hide the words" : "Show the words"); }
      if (panel && !desk()) {
        const h1 = panel.getBoundingClientRect().height;
        if (Math.abs(h1 - h0) > 1) ui.anim(panel, [{ flexBasis: `${h0}px` }, { flexBasis: `${h1}px` }], { dur: "dur-3", fill: "none" });
      }
      if (st.open && !st.made) requestAnimationFrame(() => reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")));
    };

    /* ---------- make, share, download, copy ---------- */
    const unmake = () => {
      st.made = false;
      view.removeAttribute("data-made");
      $$("[data-make]").forEach((mk) => { mk.innerHTML = makeBtn(mk.classList.contains("clip-hmake") ? "head" : ""); });
      if (m && m.live && job) { stopPoll(); job = null; pub = null; pubErr = ""; dropMp4(); paintCard(); }
    };
    /* the finished clip is kept in this browser under "clips" so Team's "Your clips" shows it:
       {moment, t0, t1, words, ratio, at}; t0 and t1 are seconds into the hearing video, words the
       verbatim text, at the current time it was made. The same cut made twice is kept once. */
    const keep = () => {
      try {
        const mid = String(m.id || "").replace(/^moment:/, "");
        const rec = {
          moment: mid,
          t0: (m.cut_offset_ms + m.words[st.a].s) / 1000,
          t1: (m.cut_offset_ms + m.words[st.b].e) / 1000,
          words: L.saidQuote(m, st.a, st.b),
          ratio: L.fmt(pref("layout")).ratio,
          at: new Date(SG.clock.now()).toISOString(),
        };
        const list = (SG.store.get("clips", []) || []).filter((c) => c && !(c.moment === rec.moment && c.t0 === rec.t0 && c.t1 === rec.t1));
        SG.store.set("clips", [rec, ...list].slice(0, 60));
        SG.emit("clips", rec);
      } catch (e) { /* storage blocked: the clip still shows */ }
    };
    const make = (btn) => {
      if (m && m.live) { makeLive(btn); return; }
      if (making || st.made) return;
      making = true;
      stopPlay(true);
      btn.disabled = true;
      const lab = btn.querySelector("span");
      if (lab) lab.textContent = "Making clip…";
      const fit = $(".clip-fit"), card = $(".clip-card");
      const step = +ui.motion("lamp-step") || 0, d2 = +ui.motion("dur-2") || 0, dl = +ui.motion("dur-lamps") || 0;
      const words = card ? [...card.querySelectorAll(".clip-cw")] : [];
      if (card) {
        const prog = SG.h(`<span class="clip-prog" aria-hidden="true"><i></i></span>`);
        card.appendChild(prog);
        ui.anim(prog.firstChild, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { dur: "dur-lamps", ease: "ease-linear" });
        words.forEach((w, k) => ui.anim(w, [{ opacity: 0.25 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out", delay: k * step }));
        if (fit) ui.anim(fit, [{ transform: "scale(.985)" }, { transform: "none" }], { dur: "dur-2", delay: dl });
      }
      wait(() => {
        making = false;
        const p = $(".clip-prog");
        if (p) p.remove();
        st.made = true;
        view.setAttribute("data-made", "");
        keep();
        drawDone();
        setTab("share");
        haptic("success");
        /* phone: the sheet folds to the ready bar so the finished card stays the hero */
        if (!desk()) setOpen(false);
        const sc = $(".clip-scroll");
        if (sc) sc.scrollTop = 0;
        const sh = $(desk() ? '[data-pane="done"] [data-clip="share"]' : '[data-dbar] [data-clip="share"]');
        if (sh) sh.focus({ preventScroll: true });
      }, Math.max(dl, words.length * step + d2, dl + d2) + 40);
    };
    const copyText = (s) => {
      const fallback = () => {
        try {
          const ta = document.createElement("textarea");
          ta.value = s;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          return ok;
        } catch (e) { return false; }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(s).then(() => true, () => fallback());
      return Promise.resolve(fallback());
    };
    /* Share hands the post text to the viewer's own apps (the app shell or the browser's share sheet), with the card
       image attached where the browser's sheet takes files; with neither it copies the post text. It never shares this
       page's address or a video host's. Nothing posts from here. */
    let cardFile = null, cardKey = "";
    const fileKey = () => [st.a, st.b, ...Object.values(prefs())].join("|");
    /* the card is drawn once the clip is made, so the share sheet opens straight from the tap with the file ready */
    const prepFile = () => {
      if (!canSave() || !window.File || typeof navigator.canShare !== "function" || (SG.native && SG.native.available)) return;
      const key = fileKey(), card = $(".clip-card");
      if (!card || key === cardKey) return;
      cardKey = key;
      cardFile = null;
      L.png(card).then((blob) => {
        if (!alive || !blob || key !== cardKey) return;
        try { const f = new File([blob], L.fileName(m), { type: "image/png" }); if (navigator.canShare({ files: [f] })) cardFile = f; } catch (e) { /* this sheet takes no files */ }
      }, () => {});
    };
    const share = (btn) => {
      if (m && m.live) { shareLive(btn); return; }
      const post = L.postText(m, st.a, st.b);
      const sp = m.speaker || {};
      const title = `${sp.display_name || m.speaker_name || "Clip"}, ${L.place(m)}`;
      const nat = SG.native;
      const viaCopy = () => copyText(post).then((ok) => toast(ok ? "Post text copied" : "Copy is blocked in this browser", btn));
      const textOnly = () => {
        if (!nat || typeof nat.share !== "function") { viaCopy(); return; }
        nat.share({ title, text: post }).then((r) => {
          if (r === "native" || r === "shared") haptic("success");
          else if (r === "copied") toast("Post text copied", btn);
          else if (!canSheet()) viaCopy();
        }, viaCopy);
      };
      const file = cardFile && cardKey === fileKey() ? cardFile : null;
      if (file && typeof navigator.share === "function" && !(nat && nat.available)) {
        navigator.share({ title, text: post, files: [file] }).then(() => haptic("success"), (e) => { if (!e || e.name !== "AbortError") textOnly(); });
        return;
      }
      textOnly();
    };
    const download = (btn) => {
      if (m && m.live) { downloadLive(btn); return; }
      downloadCard(btn);
    };
    const downloadCard = (btn) => {
      if (st && st.made && m && m.live && job && job.status === "done" && mp4Url) paintCard();
      const card = $(".clip-fit > .clip-card:not(.clip-mp4)");
      if (!card || btn.disabled) return;
      btn.disabled = true;
      const name = L.fileName(m);
      const fail = () => { btn.disabled = false; toast("This browser cannot save the card", btn); };
      L.png(card).then((blob) => {
        if (!blob) { fail(); return; }
        btn.disabled = false;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        wait(() => URL.revokeObjectURL(a.href), 4000);
        toast("Card downloaded", btn);
      }, fail);
    };

    /* ---------- live: the clip service (core/clipapi.js) ---------- */
    const C = SG.clipapi;
    let jobErr = "";
    const safeBack = (h) => (typeof h === "string" && /^#\/[\w\/:.?=&%~-]*$/.test(h) ? h : "");
    const backTo = () => [m && m.route, safeBack(query && query.back), "#/watch?tab=moments"].find((h) => h && allow(h)) || "#/today";
    const loadLive = () => {
      const s = Math.max(0, Math.round(+(query && query.s) || 0)), e0 = Math.round(+(query && query.e) || 0);
      /* the service gives words for at most ten minutes at a time, padded a minute each side */
      const e = Math.min(e0 > s + 1000 ? e0 : s + 60000, s + 10 * 60000);
      if (demo) {
        g = L.previewPassage(id, s, e, safeBack(query.back));
        paint();
        return;
      }
      if (!C || !C.available()) { g = { state: "unavailable" }; paint(); return; }
      if (!C.signedIn()) { g = { state: "signin" }; paint(); return; }
      g = { state: "loading" };
      paint();
      C.window(id, s, e).then((w) => {
        if (!alive) return;
        const mm = C.toMoment(w, { startMs: s, endMs: e, base: +(query && query.base) || 0, back: safeBack(query && query.back), pick: query && query.pick === "1" });
        g = mm.words.length ? { state: "ok", m: mm } : { state: "nowords", m: mm };
        paint();
      }, (err) => {
        if (!alive) return;
        g = { state: C.isDenied(err) ? "denied" : err && err.status === 401 ? "signin" : "error", err };
        paint();
      });
    };
    const paintLiveGate = () => {
      m = null;
      st = null;
      view.className = "clip clip--gap";
      topBack(backTo());
      const acts = (html) => `<div class="clip-gap-acts">${html}</div>`;
      let html;
      if (g.state === "loading") html = `<div class="clip-loading" role="status"><span class="clip-spin" aria-hidden="true"></span><p class="clip-loading-t" data-ui>Loading the words…</p></div>`;
      else if (g.state === "noPreview") html = ui.empty({ icon: "clip", title: "No recorded preview for this passage",
        action: { label: "Back to Watch", href: backTo(), icon: "back" } });
      else if (g.state === "signin") html = ui.empty({ icon: "clip", title: "Sign in to make clips" }) + acts(ui.button("Sign in", { kind: "clip", icon: "person", act: "signin" }));
      else if (g.state === "unavailable") {
        const cfg = window.SG_CONFIG || {};
        html = cfg.edition === "community" || !appUrl
          ? ui.empty({ icon: "clip", title: "Clip rendering is not configured", body: "Configure clipApi and authentication in config.js to render and share video clips." })
          : ui.empty({ icon: "clip", title: "Clips are made on app.stategov.io", body: "Open StateGov at app.stategov.io to make and share clips.", action: { label: "Open StateGov", href: `${appUrl}/#/watch?tab=moments`, icon: "link" } });
      }
      else if (g.state === "denied") html = ui.empty({ icon: "clip", title: C.say(g.err), action: { label: "Back to Watch", href: backTo(), icon: "back" } });
      else if (g.state === "nowords") html = ui.empty({ icon: "clip", title: "No words here yet", body: "The transcript for this stretch is not ready. Try again in a few minutes." }) + acts(ui.button("Try again", { kind: "secondary", icon: "back", attrs: 'data-clip="retry"' }));
      else html = ui.empty({ icon: "clip", title: "The words did not load", body: C ? C.say(g.err) : "The clip tools did not load." }) + acts(ui.button("Try again", { kind: "secondary", icon: "back", attrs: 'data-clip="retry"' }) + ui.button("Your clips", { kind: "quiet", icon: "clip", href: "#/watch?tab=clips" }));
      view.innerHTML = `<div class="clip-gap">${html}</div>`;
    };

    /* who is speaking: the reader confirms the speaker of every segment the clip touches before the service makes it.
       Resolves {legislatorId, person} or null when the reader backs out. */
    const pickRow = (sp, o = {}) => {
      const p = C.person(sp) || {};
      const name = p.display_name || sp.name || "";
      const meta = p.district_label || "";
      const ids = ui.ids(p.src);
      return `<button class="clip-pick${o.guess ? " is-guess" : ""}" type="button" data-who-pick="${esc(sp.legislatorId)}">` +
        ui.portrait(p, { size: o.guess ? "m" : "s", alt: "" }) +
        `<span class="clip-pick-t"><span class="clip-pick-n"${srcA(ids)}>${esc(name)}</span>` +
        (meta ? `<span class="clip-pick-d"${srcA(ids)}>${esc(meta)}</span>` : "") +
        (o.note ? `<span class="clip-pick-s" data-ui>${esc(o.note)}</span>` : "") + `</span>` +
        (o.guess ? `<span class="clip-pick-yes" data-ui>${ui.icon("check")}<span>Yes, this is them</span></span>` : "") + `</button>`;
    };
    const askWho = (from, w, idxs, legId) => new Promise((resolve) => {
      let settled = false, rec = null, found = new Map(), timer = 0, seq = 0;
      const fin = (v) => { if (settled) return; settled = true; resolve(v); if (rec) ui.closeLayer(rec); };
      const segs = (w.segments || []).filter((s) => idxs.includes(s.idx));
      const guess = ((legId && segs.find((s) => s.speaker && s.speaker.legislatorId === legId)) || segs.find((s) => s.speaker && s.speaker.legislatorId) || {}).speaker || null;
      if (guess) found.set(guess.legislatorId, guess);
      const q = String((w.review && w.review.quote) || "").trim();
      const quote = q ? `<blockquote class="clip-confirm-q" data-quote${srcA(ui.ids(idxs.map((i) => C.segSrc(w.hearingId, i))))}>“${esc(q.length > 240 ? q.slice(0, 237).replace(/\s+\S*$/, "") + "…" : q)}”</blockquote>` : "";
      const html = `<div class="clip-confirm">` +
        quote +
        (guess ? pickRow(guess, { guess: true, note: guess.status === "confirmed" ? "Confirmed speaker" : "The transcript's best guess" }) : `<p class="clip-confirm-none" data-ui>The transcript does not name this speaker.</p>`) +
        `<div class="clip-confirm-more">` +
          `<label class="clip-confirm-l" data-ui for="clip-who-q">${guess ? "Someone else?" : "Who is it?"}</label>` +
          `<input class="sg-input clip-confirm-in" id="clip-who-q" type="search" autocomplete="off" placeholder="Find a member by name" aria-label="Find a member by name">` +
          `<div class="clip-confirm-res" data-who-results aria-live="polite"></div>` +
          `<button class="clip-textbtn" type="button" data-who-pick="none">Not a legislator: a witness, staff or the public</button>` +
        `</div></div>`;
      rec = ui.sheet(html, { title: "Who is speaking?", label: "Confirm who is speaking", from, dialog: true, onClose: () => fin(null), focus: guess ? ".clip-pick" : ".clip-confirm-in" });
      const panel = rec && rec.panel;
      if (!panel) { fin(null); return; }
      panel.addEventListener("click", (e) => {
        const b = e.target && e.target.closest && e.target.closest("[data-who-pick]");
        if (!b) return;
        const k = b.getAttribute("data-who-pick");
        if (k === "none") fin({ legislatorId: null, person: null });
        else if (found.has(k)) fin({ legislatorId: k, person: C.person({ ...found.get(k), status: "confirmed" }) });
      });
      const box = panel.querySelector("[data-who-results]"), input = panel.querySelector(".clip-confirm-in");
      if (input) input.addEventListener("input", () => {
        clearTimeout(timer);
        const text = input.value.trim();
        if (text.length < 2) { box.innerHTML = ""; return; }
        timer = setTimeout(() => {
          const mine = ++seq;
          C.members(text).then((r) => {
            if (settled || mine !== seq) return;
            const list = (r.members || []).slice(0, 6);
            list.forEach((x) => found.set(x.legislatorId, x));
            box.innerHTML = list.length ? list.map((x) => pickRow(x)).join("") : `<p class="clip-confirm-none" data-ui>No member by that name.</p>`;
          }, () => { if (!settled && mine === seq) box.innerHTML = `<p class="clip-confirm-none" data-ui>The member list did not load.</p>`; });
        }, 220);
      });
    });

    const makeLabel = (btn, text) => { const lab = btn && btn.querySelector("span"); if (lab) lab.textContent = text; };
    const makeLive = async (btn) => {
      if (making || !m || !st) return;
      if (st.made && job && job.status !== "failed") return;
      making = true;
      stopPlay(true);
      const mk = (btn && btn.matches && btn.matches('[data-make] [data-clip="make"]') ? btn : null) || $('[data-make] [data-clip="make"]') || btn;
      mk.disabled = true;
      makeLabel(mk, "Checking the words…");
      const p = prefs(), hid = m.hearing_id;
      /* a pick the member confirmed is cut at its own times while the selection is untouched, so their yes holds */
      const asked = m.ask && m.ask.pick && m.sel && st.a === m.sel.a && st.b === m.sel.b;
      const s = asked ? m.ask.s : Math.floor(m.words[st.a].s);
      const e = asked ? m.ask.e : Math.max(Math.ceil(m.words[st.b].e), Math.floor(m.words[st.a].s) + 1000);
      const body = {
        hearingId: hid, startMs: s, endMs: e, legislatorId: (m.speaker && m.speaker.legislatorId) || null,
        layout: L.fmt(p.layout).api, roomVideo: videoOn(p), theme: `sg1-${p.look}`, branding: p.brand === "on",
        style: p.style, captions: p.caps === "on",
      };
      /* the reader's wording rides on the captions only; the clip's page still links the words as said */
      const ce = L.captionEdits(m, st.a, st.b);
      if (Object.keys(ce).length) body.captionEdits = ce;
      /* the room's framing rides only when the room video is in the clip and the reader moved it */
      if (body.roomVideo && !fPlain(st.frame)) { const f = fClamp(st.frame); body.frame = { zoom: +f.zoom.toFixed(3), x: +f.x.toFixed(4), y: +f.y.toFixed(4) }; }
      const reset = (msg) => {
        making = false;
        mk.disabled = false;
        makeLabel(mk, "Make clip");
        if (msg) { drawHint(msg); wait(() => { if (st && st.pending == null) drawHint(); }, 5000); toast(msg, mk); }
      };
      try {
        /* a review token bound to exactly this passage, this reader and their firm */
        const w = await C.window(hid, s, e);
        if (!alive) return;
        body.reviewToken = w.review && w.review.token;
        let r = null;
        for (let round = 0; round < 4 && !r; round++) {
          try {
            makeLabel(mk, "Starting the clip…");
            r = await C.render(body);
          } catch (err) {
            /* the service has not learned this app's looks yet: make it in its own default look */
            if (err && err.code === "theme invalid" && body.theme) { delete body.theme; continue; }
            /* a clip service without 16:9 yet: make it 9:16 rather than fail */
            if (err && err.code === "layout invalid" && body.layout !== "9x16") { body.layout = "9x16"; continue; }
            if (!err || err.code !== "speaker_not_confirmed") throw err;
            const idxs = (err.body && err.body.segmentIdxs) || (w.review && w.review.segmentIdxs) || [];
            makeLabel(mk, "Confirm who is speaking");
            const who = await askWho(mk, w, idxs, body.legislatorId);
            if (!alive) return;
            if (!who) { reset(""); return; }
            makeLabel(mk, "Saving who is speaking…");
            await C.confirm({ hearingId: hid, segmentIdxs: idxs, legislatorId: who.legislatorId, startMs: s, endMs: e, reviewToken: body.reviewToken });
            body.legislatorId = who.legislatorId;
            m.speaker = who.person || { display_name: "", status: "confirmed", legislatorId: null };
            m.speaker_name = m.speaker.display_name || "";
            m.speaker_status = "confirmed";
            m.speaker_src = (m.speaker && m.speaker.src) || [];
            const whoBox = $("[data-who]");
            if (whoBox) whoBox.innerHTML = ui.clipWho(m);
          }
        }
        if (!alive) return;
        if (!r) throw Object.assign(new Error("speaker_not_confirmed"), { code: "speaker_not_confirmed" });
        job = r;
        jobErr = "";
        pub = null;
        pubErr = "";
        reset("");
        st.made = true;
        view.setAttribute("data-made", "");
        drawReady();
        setTab("share");
        if (!desk()) setOpen(false);
        const sc = $(".clip-scroll");
        if (sc) sc.scrollTop = 0;
        startPoll();
      } catch (err) {
        if (!alive) return;
        reset(C.isDenied(err) ? "" : C.say(err));
      }
    };
    const stopPoll = () => { if (polling) { try { polling.abort(); } catch (e) { /* done */ } polling = null; } };
    const startPoll = () => {
      stopPoll();
      if (!job) return;
      const ctl = (polling = new AbortController());
      C.poll(job.id, (r) => { if (alive && polling === ctl && r.status !== "done") { job = r; drawReady(); } }, { signal: ctl.signal }).then((r) => {
        if (!alive || polling !== ctl) return;
        polling = null;
        job = r;
        if (r.status === "done") finished();
        else { jobErr = r.error ? "The clip service stopped while making it. Try again." : ""; drawReady(); }
      }, (err) => {
        if (!alive || polling !== ctl) return;
        polling = null;
        job = { ...job, status: "failed" };
        jobErr = C.say(err);
        drawReady();
      });
    };
    /* done: the MP4 replaces the preview on the stage, the public link is made, and the file waits for Share */
    const finished = () => {
      haptic("success");
      drawReady();
      fetchMp4().then(() => { if (alive && job && job.status === "done") showMp4(); }, () => { /* Download fetches again */ });
      publish();
      const sh = $(desk() ? '[data-pane="done"] [data-clip="share"]' : '[data-dbar] [data-clip="share"]');
      if (sh) sh.focus({ preventScroll: true });
    };
    const dropMp4 = () => { if (mp4Url) { try { URL.revokeObjectURL(mp4Url); } catch (e) { /* gone */ } } mp4Url = ""; mp4 = null; };
    const fetchMp4 = () => {
      const rid = job && job.id;
      return C.file(rid).then((blob) => {
        if (!alive || !job || job.id !== rid) return null;
        dropMp4();
        mp4Url = URL.createObjectURL(blob);
        try { mp4 = new File([blob], L.fileName(m, "mp4"), { type: "video/mp4" }); } catch (e) { mp4 = null; }
        return blob;
      });
    };
    const showMp4 = () => {
      const fit = $(".clip-fit");
      if (!fit || !mp4Url) return;
      stopPlay(true);
      const lay = L.layoutOf(job && job.layout);
      fit.setAttribute("data-layout", lay);
      fit.innerHTML = `<div class="clip-card clip-mp4" data-layout="${lay}"${srcA(ui.ids(C.renderSrc(job.id)))}>` +
        `<video class="clip-mp4-v" src="${esc(mp4Url)}" controls playsinline preload="metadata" aria-label="Your clip"></video></div>`;
      sizeFit();
    };
    const livePost = () => {
      if (!m || !st) return "";
      const url = pub && pub.publicUrl;
      return L.postText(m, st.a, st.b) + (url ? `\n${url}` : "");
    };
    const drawReady = () => {
      if (!job) return;
      const box = $('[data-pane="done"]'), bar = $("[data-dbar]");
      const o = { pub, publishing: pubBusy, pubError: pubErr, post: livePost(), edit: true, error: jobErr };
      if (box) box.innerHTML = ui.clipReady(job, o);
      if (bar) bar.innerHTML = ui.clipReady(job, { ...o, compact: job.status === "done" });
    };
    /* resolves to the public link, or "" when there is none (yet) */
    let pubP = null;
    const publish = () => {
      if (pub && pub.publicUrl) return Promise.resolve(pub.publicUrl);
      if (pubBusy && pubP) return pubP;
      if (!job || job.status !== "done") return Promise.resolve("");
      pubBusy = true;
      pubErr = "";
      drawReady();
      const rid = job.id;
      pubP = C.publish(rid).then((p) => {
        if (!alive || !job || job.id !== rid) return "";
        pubBusy = false;
        pub = p;
        job.publicUrl = p.publicUrl;
        drawReady();
        return p.publicUrl || "";
      }, (err) => {
        if (!alive || !job || job.id !== rid) return "";
        pubBusy = false;
        pubErr = err && err.status === 404 ? "Public links are not turned on yet. Download the video or share the file." : C.say(err);
        drawReady();
        return "";
      });
      return pubP;
    };
    const unpublish = (btn) => {
      if (!job || !pub) return;
      C.unpublish(job.id).then(() => {
        if (!alive) return;
        pub = null;
        job.publicUrl = null;
        pubErr = "The link is off.";
        drawReady();
        toast("Link turned off", btn);
      }, (err) => { if (!C.isDenied(err)) toast(C.say(err), btn); });
    };
    /* Share: on a phone, the MP4 itself goes to the share sheet (Save Video, Messages, X, Instagram); elsewhere the
       public link goes to the browser's share sheet, or is copied */
    const shareLive = (btn) => {
      if (!job || job.status !== "done") return;
      const url = pub && pub.publicUrl, post = livePost();
      const sp = m.speaker || {};
      const title = `${sp.display_name || "Clip"}, ${L.hearingName(m)}`;
      const copyLink = () => copyText(url || post).then((ok) => toast(ok ? (url ? "Link copied" : "Post text copied") : "Copy is blocked in this browser", btn));
      let fileOk = false;
      try { fileOk = !!(mp4 && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [mp4] })); } catch (e) { fileOk = false; }
      if (fileOk && !desk()) {
        navigator.share({ files: [mp4], title, text: post }).then(() => haptic("success"), (e) => { if (!e || e.name !== "AbortError") copyLink(); });
        return;
      }
      if (url && typeof navigator.share === "function") {
        navigator.share({ title, text: L.postText(m, st.a, st.b), url }).then(() => haptic("success"), (e) => { if (!e || e.name !== "AbortError") copyLink(); });
        return;
      }
      const nat = SG.native;
      if (nat && nat.available && typeof nat.share === "function") { nat.share({ title, text: post }).then((r) => { if (r === "copied") toast("Post text copied", btn); }, copyLink); return; }
      copyLink();
    };
    const downloadLive = (btn) => {
      if (!job || job.status !== "done" || btn.disabled) return;
      const save = (href, name) => {
        const a = document.createElement("a");
        a.href = href;
        if (name) a.download = name;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast(desk() ? "Video downloaded" : "Downloading. To save it to Photos, use Share, then Save Video.", btn);
      };
      if (mp4Url) { save(mp4Url, L.fileName(m, "mp4")); return; }
      if (pub && pub.downloadUrl) { save(pub.downloadUrl, ""); return; }
      btn.disabled = true;
      fetchMp4().then(() => { btn.disabled = false; if (mp4Url) save(mp4Url, L.fileName(m, "mp4")); }, (err) => { btn.disabled = false; if (!C.isDenied(err)) toast(C.say(err), btn); });
    };

    /* ---------- the wait view and the gaps ---------- */
    const paintGap = () => {
      m = null;
      st = null;
      view.className = "clip clip--gap";
      topBack("#/today");
      let html;
      if (g.state === "missing") html = ui.empty({ icon: "clip", title: "No such moment", body: "This link does not match a moment in the record.", action: { label: "Back to Today", href: "#/today", icon: "back" } });
      else if (g.state === "denied") html = ui.empty({ icon: "clip", title: C.say(g.err), action: { label: "Back to Watch", href: backTo(), icon: "back" } });
      else if (g.state === "nowords") html = ui.empty({ icon: "clip", title: "No word timing", body: "This moment has no word timing, so it cannot be clipped.", action: allow(g.m.route) ? { label: "Open the moment", href: g.m.route, icon: "play" } : null });
      else html = ui.clipWho(g.m, { sheet: true });
      view.innerHTML = `<div class="clip-gap">${html}</div>`;
    };

    /* ---------- events ---------- */
    const onClick = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const w = t.closest(".clip-w");
      if (w && view.contains(w)) {
        if (t.closest("input")) return;
        if (st && st.edit) { const i = +w.dataset.clipW; if (i >= st.a && i <= st.b) editWord(i); return; }
        if (!suppress && st && !st.made) tap(+w.dataset.clipW);
        return;
      }
      const c = t.closest("[data-clip]");
      if (!c || !view.contains(c)) {
        if (st && st.open && !desk() && t.closest(".clip-stage") && !t.closest("a, button, .sg-seg")) setOpen(false);
        return;
      }
      const act = c.getAttribute("data-clip");
      if (act === "back") { e.preventDefault(); SG.back(m ? m.route : (g.wait && g.wait.hearing && g.wait.hearing.route) || "#/today"); return; }
      if (act === "retry" && live) { loadLive(); return; }
      if (!st) return;
      switch (act) {
        case "earlier": {
          const lo = L.earlier(m, st.lo);
          if (lo === st.lo) return;
          const old = st.lo;
          st.lo = lo;
          drawWords();
          const sc = $(".clip-scroll");
          if (sc) sc.scrollTop = 0;
          $$(".clip-para").forEach((p) => { const f = p.querySelector(".clip-w"); if (f && +f.dataset.clipW < old) ui.anim(p, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out" }); });
          const nb = $('[data-clip="earlier"]');
          if (nb) nb.focus({ preventScroll: true });
          return;
        }
        case "later": {
          const hi = L.later(m, st.hi);
          if (hi === st.hi) return;
          const old = st.hi, sc = $(".clip-scroll"), top = sc ? sc.scrollTop : 0;
          st.hi = hi;
          drawWords();
          if (sc) sc.scrollTop = top;
          const fresh = $$(".clip-para").filter((p) => { const f = p.querySelector(".clip-w"); return f && +f.dataset.clipW > old; });
          fresh.forEach((p) => ui.anim(p, [{ opacity: 0 }, { opacity: 1 }], { dur: "dur-2", ease: "ease-out" }));
          if (fresh[0]) reveal(fresh[0], true);
          const nb = $('[data-clip="later"]');
          if (nb) nb.focus({ preventScroll: true });
          return;
        }
        case "nudge": nudge(c.getAttribute("data-end"), +c.getAttribute("data-dir") || 0); return;
        case "tab": setTab(c.getAttribute("data-val")); return;
        case "layout": setPref("layout", c.getAttribute("data-val")); return;
        case "style": setPref("style", c.getAttribute("data-val")); return;
        case "caps": setPref("caps", pref("caps") === "on" ? "off" : "on"); return;
        case "back5": skip(-5000); return;
        case "fwd5": skip(5000); return;
        case "speed": cycleSpeed(c); return;
        case "sentence": case "grow-a": case "grow-b": case "snap30": quickTrim(act); return;
        case "card": downloadCard(c); return;
        case "quote": copyText(L.postText(m, st.a, st.b)).then((ok) => toast(ok ? "Quote and citation copied" : "Copy is blocked in this browser", c)); return;
        case "play": if (suppress && c.closest(".clip-vid")) return; togglePlay(); return;
        case "frame-reset": setFrame(FRAME0, true); return;
        case "look": setPref("look", c.getAttribute("data-val")); return;
        case "video": setPref("video", pref("video") === "on" ? "off" : "on"); return;
        case "brand": setPref("brand", pref("brand") === "on" ? "off" : "on"); return;
        /* OWN-O17 (rule 59): on desktop the speaker's card hangs from the speaker row that opened it (kit-ui's popPlace
           through ui.popover), never centred over the stage; the phone keeps its sheet */
        case "who": {
          const row = (c.closest && c.closest(".clip-whobtn")) || c;
          if (desk() && typeof ui.popover === "function") pinWho(row, ui.popover(row, ui.clipWho(m, { sheet: true }), { label: "Who is speaking", align: "start" }));
          else {
            /* OWN-O18: the glass sheet shows what lies under it, so Clip's own panel steps out of sight while it is open
               (its top edge read as a grey band across the sheet's last row) */
            view.setAttribute("data-who-open", "");
            ui.sheet(ui.clipWho(m, { sheet: true }), { title: "Who is speaking", label: "Who is speaking", from: c, dialog: true, onClose: () => view.removeAttribute("data-who-open") });
          }
          return;
        }
        case "make": make(c); return;
        case "share": share(c); return;
        case "download": download(c); return;
        case "copy": copyText(m.live ? livePost() : L.postText(m, st.a, st.b)).then((ok) => toast(ok ? "Post text copied" : "Copy is blocked in this browser", c)); return;
        case "copylink": publish().then((url) => { if (url && alive) copyText(url).then((ok) => toast(ok ? "Link copied" : "Copy is blocked in this browser", c)); }); return;
        case "publish": publish(); return;
        case "unpublish": unpublish(c); return;
        case "edit": {
          unmake();
          setTab("words");
          const mk = $('[data-clip="make"]');
          if (mk) mk.focus({ preventScroll: true });
          requestAnimationFrame(() => reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")));
          return;
        }
        case "sheet": setOpen(!st.open); return;
        case "wording": {
          st.edit = !st.edit;
          st.pending = null;
          drawWords();
          drawHint();
          drawMeter();
          const nb = $('[data-clip="wording"]');
          if (nb) nb.focus({ preventScroll: true });
          /* the phone's speaker row steps aside while editing, so the window moves; keep the selection in view */
          requestAnimationFrame(() => { if (st) reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")); });
          return;
        }
        case "unedit": {
          Object.keys(st.edits).forEach((k) => delete st.edits[k]);
          if (st.made) unmake();
          drawWords();
          drawHint();
          paintCard();
          toast("Wording put back as said", c);
          return;
        }
        default: return;
      }
    };
    const setPref = (k, v) => {
      if (!PREF[k] || !PREF[k].includes(v) || pref(k) === v) return;
      SG.store.set("clip_" + k, v);
      if (!videoOn(prefs())) stopPlay(true);
      /* a live clip already made no longer matches the new look: back to the preview, ready to make again */
      if (m && m.live && st && st.made) unmake();
      paintCard();
      drawStyle();
      drawFmt();
      drawFootT();
      drawExport();
      if (st && st.made) drawDone();
      /* OWN-O27: the row just chosen stays in view above Make clip's fade (Look sat under it after Walnut) */
      const rows = $('[data-style="rows"]');
      const hit = rows && st && st.tab === "look" && rows.querySelector(`[data-clip="${k}"], [data-seg="clip-${k}"]`);
      if (hit) reveal(hit.closest(".clip-row") || hit, true);
      haptic("selection");
    };
    const onKey = (e) => {
      if (!st || g.state !== "ok" || e.defaultPrevented) return;
      if (typing(e.target) || e.metaKey || e.ctrlKey || SG.oneKey(e)) return;
      if (document.querySelector(".sg-layer:not([data-still])")) return;
      const k = e.key;
      const tapEl = e.target && e.target.closest && e.target.closest(".clip-vid[data-tap]");
      if ((k === " " || k === "Enter") && tapEl) { e.preventDefault(); togglePlay(); return; }
      if (tapEl && canFrame() && !e.altKey && !e.shiftKey && /^Arrow(Left|Right|Up|Down)$/.test(k)) {
        e.preventDefault();
        /* an arrow moves the room the way a drag in that direction would, and only along an edge it can still move */
        const f = frameOf(), z = slotSize(), d = 12;
        if (!z) return;
        const n = fPan(f, k === "ArrowLeft" ? -d : k === "ArrowRight" ? d : 0, k === "ArrowUp" ? -d : k === "ArrowDown" ? d : 0, z.zw, z.zh, chyronTop(m));
        if (n.x !== f.x || n.y !== f.y) setFrame(n, true);
        return;
      }
      const hd = e.target && e.target.closest && e.target.closest(".cs-tl-h");
      if (hd && (k === "ArrowLeft" || k === "ArrowRight") && !e.altKey) {
        e.preventDefault();
        if (!st.made) nudge(hd.getAttribute("data-tl-h"), k === "ArrowLeft" ? -1 : 1);
        return;
      }
      /* the tabs: arrows move between them */
      const tb = e.target && e.target.closest && e.target.closest(".cs-tab");
      if (tb && (k === "ArrowLeft" || k === "ArrowRight")) {
        e.preventDefault();
        const all = $$(".cs-tab"), i = all.indexOf(tb), nx = all[(i + (k === "ArrowLeft" ? all.length - 1 : 1)) % all.length];
        if (nx) setTab(nx.getAttribute("data-val"), true);
        return;
      }
      if (k === " " && !(e.target && e.target.closest && e.target.closest("button, a, [role=button], [role=slider], [role=tab], .sg-seg"))) { e.preventDefault(); togglePlay(); return; }
      if (k === "Escape" && st.pending != null) { st.pending = null; markWords(); drawHint(); drawMeter(); return; }
      const wd = st.edit && (k === "Enter" || k === " ") && e.target && e.target.closest && e.target.closest(".clip-w[role=button]");
      if (wd) { e.preventDefault(); editWord(+wd.dataset.clipW); return; }
      let end = null, dir = 0;
      if (k === "[" || k === "]") { end = "a"; dir = k === "[" ? -1 : 1; }
      else if (k === "{" || k === "}") { end = "b"; dir = k === "{" ? -1 : 1; }
      else if ((k === "ArrowLeft" || k === "ArrowRight") && (e.altKey || e.shiftKey)) { end = e.altKey ? "a" : "b"; dir = k === "ArrowLeft" ? -1 : 1; }
      if (!end || st.made) return;
      e.preventDefault();
      nudge(end, dir);
    };
    /* J, K and L (back 5 s, play or pause, on 5 s), caught before the shell's own J and K row steps */
    const onKeyCap = (e) => {
      if (!alive || !st || g.state !== "ok" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const k = String(e.key || "").toLowerCase();
      if (k !== "j" && k !== "k" && k !== "l") return;
      if (!SG.singleKeys() || document.querySelector(".sg-layer:not([data-still])")) return;
      e.preventDefault();
      e.stopPropagation();
      if (k === "k") togglePlay(); else skip(k === "j" ? -5000 : 5000);
    };
    const onZoom = (e) => {
      const r = e.target && e.target.closest && e.target.closest("[data-clip-zoom]");
      if (!r || !view.contains(r) || !canFrame()) return;
      const z = slotSize();
      if (z) setFrame(fZoom(frameOf(), +r.value, z.zw, z.zh, chyronTop(m)), e.type === "change");
    };

    view.addEventListener("click", onClick);
    view.addEventListener("input", onZoom);
    view.addEventListener("change", onZoom);
    view.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onKeyCap, true);
    offs.push(SG.on("seg", (d) => {
      if (!d || !d.el || !view.contains(d.el) || !st) return;
      if (d.name === "clip-layout") setPref("layout", d.value);
      else if (d.name === "clip-style") setPref("style", d.value);
      else if (d.name === "clip-video") setPref("video", d.value);
      else if (d.name === "clip-brand") setPref("brand", d.value);
      else if (d.name === "clip-tab") setTab(d.value === "style" ? "look" : d.value);
    }));

    if (live) loadLive(); else paint();

    return () => {
      alive = false;
      if (lastToast && lastToast.close) { try { lastToast.close(); } catch (e) { /* gone */ } }
      stopPoll();
      dropMp4();
      view.removeEventListener("click", onClick);
      view.removeEventListener("input", onZoom);
      view.removeEventListener("change", onZoom);
      view.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onKeyCap, true);
      offs.forEach((f) => { try { if (typeof f === "function") f(); } catch (e) { /* already gone */ } });
      if (ro) ro.disconnect();
      cancelAnimationFrame(raf);
      cancelAnimationFrame(cardRaf);
      timers.forEach((h) => clearTimeout(h));
      timers.clear();
      if (video) { try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* gone */ } video = null; }
    };
  }
})();
