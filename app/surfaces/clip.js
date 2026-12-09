/* #/clip/:moment: cut a clip from one moment's own words, word timing and room video.
   #/clip/live/:hearing?s=&e=: the same stage on the live record from the clip service (core/clipapi.js), for any
   hearing the service holds: s and e are milliseconds into the hearing video, base (optional) the video's start on
   the wall clock, back the page to return to. Make clip there asks the service for the MP4, after the reader
   confirms who is speaking; the finished clip downloads, shares as a file and gets a public page.
   Desktop: the card on a stage with the editor beside it. Phone: the stage, then the editor under it, with a bottom
   bar for Export (and, once the clip is made, the ready bar). The selection lives in memory per moment, never in
   the URL, so a replay tick, a theme change or a style change never loses the reader's place.
   W106D: three named caption styles (Clean Editorial, Bold Highlight, Broadcast Lower-Third), a Nameplate switch that
   stays locked until a person confirms the speaker, Reframe, and quick trims by turn and sentence. Every clip is a real
   MP4 (made on this device where the browser can, by the clip service otherwise).
   Nothing posts from here: share opens the viewer's own apps, and a public link exists only once the reader turns it on. */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, esc = SG.esc;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  const L = (SG.lane || {}).clip;
  const STATE = new Map();
  /* the reader's studio settings, kept in this browser: format (9:16, 16:9, 1:1), caption style (Broadcast Lower-Third,
     Bold Highlight, Clean Editorial; 1:1 is always Clean Editorial), nameplate, theme, room video (Clean Editorial),
     captions (the two video styles) and the source mark. style is the engine behind the caption style (broadcast or
     editorial), which the clip service and the on-device exporter both read */
  const PREF = { layout: ["tall", "wide", "square"], cap: ["l3", "bold", "clean"], look: ["paper", "walnut", "slate"], video: ["on", "off"], brand: ["on", "off"], caps: ["on", "off"], plate: ["on", "off"] };
  const pref = (k) => { const v = SG.store.get("clip_" + k, null); return PREF[k].includes(v) ? v : PREF[k][0]; };
  /* a browser that only ever chose Broadcast or Editorial keeps its choice under the new names */
  const capPref = () => { const v = SG.store.get("clip_cap", null); return PREF.cap.includes(v) ? v : SG.store.get("clip_style", null) === "editorial" ? "clean" : "l3"; };
  const savedPrefs = () => {
    const layout = pref("layout"), cap = L ? L.capOf(layout, capPref()) : "clean";
    return { layout, cap, style: L ? L.engineOf(cap) : "editorial", look: pref("look"), video: pref("video"), brand: pref("brand"), caps: pref("caps"), plate: pref("plate") };
  };
  /* the room video is always in a broadcast card */
  const videoOn = (p) => p.style === "broadcast" || p.video === "on";
  const SPEEDS = [1, 1.25, 1.5];
  const haptic = (k) => { try { if (SG.native && SG.native.available) SG.native.haptic(k); } catch (e) { /* browsers get nothing */ } };
  const typing = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  const srcA = (list) => (list && list.length ? ` data-src="${esc(list.join(" "))}"` : " data-ui");
  const canSave = () => location.protocol !== "file:" && !!(window.HTMLCanvasElement && HTMLCanvasElement.prototype.toBlob);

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
    let job = null, pub = null, pubBusy = false, pubErr = "", mp4 = null, mp4Blob = null, mp4Url = "", polling = null, renderCtl = null;
    let exportSnap = null, pubCtl = null, pubToken = 0, makeSeq = 0;
    let pop = null, drag = null, pan = null, suppress = false, making = false, alive = true, wasDesk = null;
    /* a passage with segment timing only has no word times to run video captions on: it shows as a Clean Editorial card,
       with the two video styles off */
    const prefs = () => { const p = savedPrefs(); return m && m.passageOnly ? { ...p, cap: "clean", style: "editorial", fixed: true } : p; };
    /* the nameplate shows only for a speaker a person confirmed, while the reader keeps it on */
    const hasName = () => !!(m && ((m.speaker && m.speaker.display_name) || m.speaker_name));
    const plateLock = () => (!hasName() ? "No speaker is named on this passage" : !L.confirmed(m) ? "Confirm the speaker to add a nameplate" : "");
    const plateOn = () => !plateLock() && pref("plate") === "on";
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
        const emptyLive = !cut && mm.live && mm.sel === null && mm.ask;
        const nav = Math.max(0, Math.min(Math.max(0, mm.words.length - 1), mm.navIdx != null ? mm.navIdx : 0));
        const sel = emptyLive ? { a: 0, b: -1 } : (cut || (mm.live && mm.sel ? L.clamp(mm, mm.sel.a, mm.sel.b, "a") : L.defaultSel(mm)));
        const w = emptyLive ? L.window(mm, nav, nav) : L.window(mm, sel.a, sel.b);
        const exactAsk = emptyLive || (!cut && mm.live && mm.ask && mm.sel && sel.a === mm.sel.a && sel.b === mm.sel.b);
        const initS = exactAsk ? Math.max(0, Math.round(mm.ask.s)) : Math.floor(mm.words[sel.a].s);
        const initE = exactAsk ? Math.max(initS + 1000, Math.round(mm.ask.e)) : Math.ceil(mm.words[sel.b].e);
        s = { a: sel.a, b: sel.b, nav, startMs: initS, endMs: initE, lo: w.lo, hi: w.hi, pending: null, fine: false, edits: {}, speed: 1, confirmedRange: null, confirmedToken: null, confirmedLegislatorId: null };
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
      s.edit = false;
      if (!s.edits) s.edits = {};
      delete s.open;
      return s;
    };

    /* ---------- painting ---------- */
    const paint = () => {
      stopPlay();
      if (ro) { ro.disconnect(); ro = null; }
      pop = null;
      ["data-made", "data-playing", "data-who-open"].forEach((a) => view.removeAttribute(a));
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
    const selMs = () => {
      if (!m || !st || !m.words || !m.words.length) return { s: 0, e: 0 };
      const s = st.startMs != null ? st.startMs : Math.floor(m.words[st.a].s);
      const e = st.endMs != null ? st.endMs : Math.ceil(m.words[st.b].e);
      return { s, e: Math.max(s, e) };
    };
    const selDur = () => { const r = selMs(); return Math.max(0, r.e - r.s); };
    const midpointWords = (mm, startMs, endMs) => {
      const ws = (mm && mm.words) || [];
      const out = [];
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        if (!w) continue;
        if (mm && mm.segs && w.seg != null) {
          const seg = mm.segs.get(w.seg);
          if (seg && !(seg.s < endMs && seg.e > startMs)) continue;
        }
        const mid = (w.s + w.e) / 2;
        if (mid >= startMs && mid <= endMs) out.push({ idx: i, w });
      }
      return out;
    };
    const collectCaptionEdits = (mm, startMs, endMs) => {
      const out = {};
      for (const { idx, w } of midpointWords(mm, startMs, endMs)) {
        if (L.isEdited(mm, idx) && w.k) out[w.k] = String(mm.edits[idx]).trim();
      }
      return out;
    };
    const wordsInRange = (mm, startMs, endMs) => {
      const ws = (mm && mm.words) || [];
      if (!ws.length) return { a: 0, b: -1 };
      const kept = midpointWords(mm, startMs, endMs);
      if (kept.length) return { a: kept[0].idx, b: kept[kept.length - 1].idx };
      return { a: 0, b: -1 };
    };
    const atWord = (i) => (videoOffset + m.words[i].s) / 1000;
    const atStart = () => (videoOffset + selMs().s) / 1000;
    const withinCut = () => video.currentTime * 1000 - videoOffset;
    const playing = () => !!(video && !video.paused && !video.ended);

    const paintOk = () => {
      m = g.m;
      st = stOf(m);
      /* the reader's wording lives with the selection; the record's own words never change */
      m.edits = m.live ? st.edits : null;
      if (m.live && st.b >= st.a) L.liveSpeaker(m, st.a);
      view.className = "clip";
      view.toggleAttribute("data-fine", !!st.fine);
      topBack(m.route);
      /* W106I, the studio in two columns. The head: the hearing and its day on one line, Share and Export MP4. The dark
         stage on the left: the card, the transport and timeline, and one dock (Format, Style, Nameplate, Reframe). The
         transcript on the right: the speaker, one row of trims, the words. Fine trim opens its steppers only when asked.
         The phone stacks the transcript under the stage, with a bottom bar for Export. */
      const trim = m.passageOnly ? "" : `<div class="cs-trim" role="group" aria-label="Trim">` +
        `<button class="cs-pill" type="button" data-clip="trim" data-val="turn"><span data-ui>Whole turn</span></button>` +
        `<button class="cs-pill" type="button" data-clip="trim" data-val="reply" aria-label="Add the reply">${ui.icon("plus")}<span data-ui>Reply</span></button>` +
        `<span data-wording></span>` +
        `<button class="cs-pill cs-pill--fine" type="button" data-clip="fine" aria-expanded="${st.fine ? "true" : "false"}" aria-controls="cs-fine">` +
          `<span data-ui>Fine trim</span>${ui.icon("chev-r", "cs-pill-chev")}</button>` +
        `</div>` +
        `<div class="cs-fine-w" id="cs-fine"${st.fine ? "" : " hidden"}>${ui.clipNudge()}</div>`;
      const words = m.passageOnly
        ? `<div class="clip-scroll"><blockquote class="clip-passage"${srcA(L.ids(m).words)}>${esc(m.caption)}</blockquote></div>`
        : trim + `<div class="cs-meter" data-meter aria-live="polite"></div>` +
          `<div class="clip-scroll"><div class="clip-pane" data-pane="words"><div data-words></div></div></div>` +
          `<p class="clip-hint" data-hint data-ui></p>`;
      const when = (() => { try { return m.at ? `${SG.time.date(m.at)}, ${SG.time.clock(m.at)}` : m.date ? SG.time.date(`${String(m.date).slice(0, 10)}T12:00:00-06:00`) : ""; } catch (e) { return ""; } })();
      let room = "";
      try { room = L.hearingName(m) || ""; } catch (e) { room = ""; }
      const flag = demo ? ui.flag("demo") : "";
      const shareBtn = `<span class="cs-share">` +
        ui.button("Share", { kind: "secondary", icon: "share", cls: "cs-share-b", attrs: 'data-clip="pop" data-val="share" aria-haspopup="dialog" aria-expanded="false" aria-controls="cs-pop-share"' }) +
        `<div class="cs-pop cs-pop--share" id="cs-pop-share" data-pop="share" role="dialog" aria-label="Share" hidden><div class="cs-x" data-export></div></div></span>`;
      view.innerHTML =
        `<div class="pg pg--wide clip-pg"${demo ? " data-mark-scope" : ""}>` +
        `<header class="pg-head cs-head"><div class="cs-head-t">` +
          `<h1 class="cs-title"${srcA(L.ids(m).time)}>${esc(room || "Make a clip")}</h1>` +
          (when ? `<span class="cs-when"${srcA(L.ids(m).time)}>${esc(when)}</span>` : "") + flag + `</div>` +
          `<div class="pg-acts cs-head-acts">${shareBtn}<span data-make class="clip-hmake">${makeBtn("head")}</span></div></header>` +
        `<section class="clip-stage cs-stage sg-field sg-field--ink" aria-label="Clip preview">` +
          `<div class="clip-room"><div class="clip-fit"></div></div>` +
          `<div class="cs-deck" data-deck></div>` +
          `<div class="cs-dock" data-fmt></div>` +
        `</section>` +
        `<aside class="clip-panel cs-insp" aria-label="Transcript">` +
          `<section class="clip-sec clip-sec--done" data-pane="done" aria-label="Your clip"></section>` +
          (m.passageOnly && !m.speaker ? "" : `<div class="cs-who" data-who></div>`) +
          words +
          `<div class="clip-foot"><span class="clip-foot-t" data-foot-t></span><span data-make>${makeBtn()}</span></div>` +
          `<div class="clip-dbar" data-dbar></div>` +
        `</aside></div>`;
      drawWho();
      if (m.passageOnly) drawFootT(); else drawMeter();
      drawWords();
      drawHint();
      drawFmt();
      drawStyle();
      drawTrim();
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
    /* W106I: no tabs. "share" brings the finished clip (at the top of the transcript column) into view; "words" the
       selection in the transcript */
    const setTab = (t) => {
      if (!st) return;
      closePop();
      if (t === "share") {
        requestAnimationFrame(() => {
          const d = $('[data-pane="done"]');
          if (!alive || !d) return;
          const ins = $(".cs-insp");
          if (ins && ins.scrollHeight > ins.clientHeight) ins.scrollTop = 0;
          if (!desk()) d.scrollIntoView({ block: "nearest", behavior: ui.motion("dur-2") ? "smooth" : "auto" });
        });
      } else requestAnimationFrame(() => { if (alive && st) reveal($(".clip-w.is-a"), false, $(".clip-w.is-b")); });
    };
    /* the popovers: Reframe and More hang over the stage from the dock, Share from the head. One open at a time; a click
       outside, Escape or the trigger again closes it */
    const popEl = (k) => $(`[data-pop="${k}"]`);
    const closePop = (focus) => {
      if (!pop) return;
      const k = pop;
      pop = null;
      const el = popEl(k), b = $(`[data-clip="pop"][data-val="${k}"]`);
      if (el) el.hidden = true;
      if (b) { b.setAttribute("aria-expanded", "false"); if (focus) b.focus({ preventScroll: true }); }
    };
    const openPop = (k) => {
      if (pop === k) { closePop(true); return; }
      closePop();
      const el = popEl(k), b = $(`[data-clip="pop"][data-val="${k}"]`);
      if (!el || !b || b.disabled) return;
      pop = k;
      el.hidden = false;
      b.setAttribute("aria-expanded", "true");
      const f = el.querySelector("input:not(:disabled), button:not(:disabled), a[href]");
      if (f) f.focus({ preventScroll: true });
    };
    const toggleFine = (btn) => {
      if (!st) return;
      st.fine = !st.fine;
      view.toggleAttribute("data-fine", st.fine);
      const w = $("#cs-fine");
      if (w) w.hidden = !st.fine;
      const b = btn || $('[data-clip="fine"]');
      if (b) b.setAttribute("aria-expanded", String(st.fine));
    };
    const drawFmt = () => {
      const box = $("[data-fmt]");
      if (!box) return;
      const lock = plateLock();
      if (pop === "reframe" && !canFrame()) pop = null;
      box.innerHTML = ui.clipFormat({ ...prefs(), frame: canFrame() ? frameOf() : null, plate: plateOn() ? "on" : "off", plateLock: lock, pop: pop === "reframe" || pop === "look" ? pop : "" });
    };
    const drawWho = () => { const box = $("[data-who]"); if (box && m) box.innerHTML = ui.clipWho(m); };
    /* Add the reply needs a next turn inside the words on hand */
    const drawTrim = () => {
      const b = $('[data-clip="trim"][data-val="reply"]');
      if (!b || !m || !st || st.b < st.a) return;
      b.disabled = turnOf(st.b).b >= m.words.length - 1;
    };
    /* the deck: drawn once, then moved in place (handles keep the pointer and focus) */
    const deckO = (t) => {
      const r = selMs();
      return { a: st.a, b: st.b, startMs: r.s, endMs: r.e, lo: st.lo, hi: st.hi, t, playing: playing(), speed: st.speed || 1 };
    };
    const headT = () => {
      const r = selMs();
      return video && video.readyState >= 1 ? Math.max(r.s, Math.min(r.e, withinCut())) : r.s;
    };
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
      const p = prefs(), f = L.fmt(p.layout);
      const q = L.saidQuote(m, st.a, st.b);
      const row = (title, meta, act, cls) => `<div class="cs-x-row${cls ? " " + cls : ""}"><div class="cs-x-t"><h3 class="cs-x-h" data-ui>${esc(title)}</h3><p class="cs-x-m">${meta}</p></div>${act}</div>`;
      box.innerHTML =
        (canSave() ? row("Card", `<span data-ui>PNG · ${esc(f.ratio)} · ${f.png} px wide</span>`, ui.button("Download card", { kind: "secondary", size: "s", icon: "download", attrs: 'data-clip="card"' })) : "") +
        row("Quote", `<span class="cs-x-q" data-quote${srcA(L.ids(m).words)}>${esc(q.length > 120 ? q.slice(0, 117).replace(/\s+\S*$/, "") + "…" : q)}</span>`, ui.button("Copy quote + citation", { kind: "secondary", size: "s", icon: "copy", attrs: 'data-clip="quote"' }));
    };
    const appUrl = ((window.SG_CONFIG && window.SG_CONFIG.appUrl) || "").replace(/\/+$/, "");
    const makeBtn = (at) => demo ? (SG.auth && SG.auth.available() ? ui.button("Sign in to save", {
      kind: "primary", icon: "person", cls: "clip-make", act: "signin",
    }) : appUrl ? ui.button("Sign in to save", {
      kind: "primary", icon: "person", cls: "clip-make",
      href: appUrl + "/signin.html?back=" + encodeURIComponent(appUrl + "/" + location.hash),
    }) : "") : ui.button("Export MP4", { kind: "clip", size: at === "head" ? undefined : "lg", icon: "download", cls: "clip-make", attrs: 'data-clip="make"' });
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
      box.innerHTML = `<b class="clip-num"${srcA(L.ids(m).time)}>${esc(L.span(selDur()))} selected</b><span data-ui>${L.fmt(p.layout).ratio} · ${esc(L.capName(p.cap))}</span>`;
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
      fit.innerHTML = ui.clipCard(m, { a: st.a, b: st.b, layout: p.layout, cap: p.cap, look: p.look, video: videoOn(p), brand: p.brand === "on", caps: p.caps === "on", plate: plateOn(), tap: true });
      const slot = fit.querySelector(".clip-vid");
      if (!video) video = makeVideo();
      if (slot) {
        slot.insertBefore(video, slot.firstChild);
        if (video.paused) seekStart();
        paintLoad();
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
      /* abort any pending export or unmake a completed live clip when framing changes */
      if (done || making || renderCtl) invalidateSelection({ keepConfirm: true });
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
      const r = selMs();
      box.innerHTML = ui.clipMeter(m, { a: st.a, b: st.b, startMs: r.s, endMs: r.e, pending: st.pending });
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
          invalidateSelection({ keepConfirm: true });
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
      const text = msg || (st.edit ? "Click any word to edit or clear it." : "");
      h.toggleAttribute("data-pending", !!msg);
      h.hidden = !text;
      h.style.visibility = "";
      h.textContent = text;
    };
    const drawStyle = () => {
      const rows = $('[data-style="rows"]');
      if (rows) rows.innerHTML = ui.clipStyle(prefs());
    };
    const drawDone = () => drawReady();

    /* the words: classes change in place so the panel never jumps */
    const markWords = () => {
      const pend = st.pending;
      const inSel = (i) => (pend != null ? i === pend : i >= st.a && i <= st.b);
      $$(".clip-w").forEach((el) => {
        const i = +el.dataset.clipW, on = inSel(i);
        el.classList.toggle("is-in", on);
        el.classList.toggle("is-pend", pend === i);
        const hasSel = st.b >= st.a;
        el.classList.toggle("is-a", pend != null ? pend === i : (hasSel && i === st.a));
        el.classList.toggle("is-b", pend != null ? pend === i : (hasSel && i === st.b));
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
    const invalidateSelection = ({ keepConfirm = false } = {}) => {
      makeSeq++;
      if (st && !keepConfirm) {
        st.confirmedRange = null;
        st.confirmedToken = null;
        st.confirmedLegislatorId = null;
      }
      const wasActive = !!(making || renderCtl || polling || pubCtl);
      stopRender();
      stopPoll();
      stopPublish();
      making = false;
      if (wasActive) {
        $$("[data-make]").forEach((mk) => { mk.innerHTML = makeBtn(mk.classList.contains("clip-hmake") ? "head" : ""); });
      }
      if (st && st.made) unmake();
    };
    const setSel = (a, b, o = {}) => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const c = L.clamp(m, lo, hi, o.keep || "a");
      const capped = c.b - c.a < hi - lo;
      st.a = c.a;
      st.b = c.b;
      st.startMs = o.startMs != null ? o.startMs : Math.floor(m.words[c.a].s);
      st.endMs = o.endMs != null ? o.endMs : Math.ceil(m.words[c.b].e);
      st.pending = null;
      invalidateSelection();
      if (m.live && st.b >= st.a && L.liveSpeaker(m, st.a)) { drawWho(); drawFmt(); }
      drawTrim();
      let grew = false;
      if (st.b >= st.a && st.a < st.lo) { st.lo = L.sentenceStart(m, st.a); grew = true; }
      if (st.b >= st.a && st.b > st.hi) { st.hi = L.sentenceEnd(m, st.b); grew = true; }
      if (grew) drawWords(); else markWords();
      drawHint(capped ? "Clips stop at 1:30." : "");
      if (capped) wait(() => { if (st.pending == null) drawHint(); }, 1800);
      drawMeter(capped);
      if (playing()) { const t = withinCut(); if (t < st.startMs || t >= st.endMs) video.currentTime = atStart(); }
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
    const nudgeMs = (end, deltaMs) => {
      if (st.made || !m || !m.words || !m.words.length) return;
      st.pending = null;
      const MIN_MS = 1000;
      const minBound = m.live ? 0 : Math.max(0, Math.floor(m.words[0].s));
      let maxBound = Math.ceil(m.words[m.words.length - 1].e);
      if (m.live && m.segs) {
        for (const seg of m.segs.values()) if (seg.e > maxBound) maxBound = Math.ceil(seg.e);
      }
      if (m.live && video && Number.isFinite(video.duration) && video.duration > 0) {
        maxBound = Math.max(maxBound, Math.floor(video.duration * 1000 - videoOffset));
      }
      const cur = selMs();
      let sMs = cur.s, eMs = cur.e;
      if (end === "a") {
        if (deltaMs > 0) {
          if (cur.e - cur.s <= MIN_MS) sMs = cur.s;
          else sMs = Math.max(cur.s, Math.min(cur.s + deltaMs, cur.e - MIN_MS));
        } else if (deltaMs < 0) {
          sMs = Math.min(cur.s, Math.max(minBound, cur.s + deltaMs));
        }
      } else {
        if (deltaMs < 0) {
          if (cur.e - cur.s <= MIN_MS) eMs = cur.e;
          else eMs = Math.min(cur.e, Math.max(cur.e + deltaMs, cur.s + MIN_MS));
        } else if (deltaMs > 0) {
          eMs = Math.max(cur.e, Math.min(maxBound, cur.e + deltaMs));
        }
      }
      if (eMs - sMs > L.CAP) {
        drawMeter(true);
        drawHint("Clips stop at 1:30.");
        wait(() => { if (st && st.pending == null) drawHint(); }, 1800);
        return;
      }
      if (sMs === cur.s && eMs === cur.e) return;
      st.startMs = sMs;
      st.endMs = eMs;
      invalidateSelection();
      const slice = wordsInRange(m, sMs, eMs);
      st.a = slice.a;
      st.b = slice.b;
      if (m.live && st.b >= st.a && L.liveSpeaker(m, st.a)) { drawWho(); drawFmt(); }
      drawTrim();
      let grew = false;
      if (st.b >= st.a && st.a < st.lo) { st.lo = L.sentenceStart(m, st.a); grew = true; }
      if (st.b >= st.a && st.b > st.hi) { st.hi = L.sentenceEnd(m, st.b); grew = true; }
      if (grew) drawWords(); else markWords();
      drawHint("");
      drawMeter(false);
      if (playing()) { const t = withinCut(); if (t < st.startMs || t >= st.endMs) video.currentTime = atStart(); }
      else if (video && video.readyState >= 1) {
        try { video.currentTime = (videoOffset + (end === "a" ? sMs : Math.max(sMs, eMs - 80))) / 1000; } catch (e) { /* loading */ }
      }
      drawDeck();
      drawExport();
      cardSoon();
      reveal($(`.clip-w.is-${end}`), true, $(`.clip-w.is-${end === "a" ? "b" : "a"}`));
      haptic("selection");
    };

    /* a turn: the run of words one speaker says before someone else does. A live window names the speaker of each
       segment; segments nobody is named on are each their own turn. A recorded moment is one turn */
    const turnKey = (i) => {
      const seg = m && m.segOf ? m.segOf(i) : null;
      if (!seg) return "all";
      const sp = seg.speaker || {};
      return sp.legislatorId || sp.name || `seg:${seg.idx}`;
    };
    const turnOf = (i) => {
      const n = m.words.length, k = turnKey(i);
      let a = i, b = i;
      while (a > 0 && turnKey(a - 1) === k) a--;
      while (b < n - 1 && turnKey(b + 1) === k) b++;
      return { a, b };
    };
    /* the quick trims: the whole turn, its first or last sentence (four words at least), or the turn with the reply
       that follows it */
    const quickTrim = (act) => {
      if (!st || st.made || !m || st.b < st.a) return;
      st.pending = null;
      const t = turnOf(st.a);
      if (act === "turn") { setSel(t.a, t.b, { keep: "a", scroll: "a" }); return; }
      if (act === "first") {
        let i = t.a;
        while (i < t.b && !(L.isEnd(m.words[i]) && i - t.a >= 3)) i++;
        setSel(t.a, i, { keep: "a", scroll: "a" });
        return;
      }
      if (act === "last") {
        let i = t.b - 1;
        while (i > t.a && !(L.isEnd(m.words[i]) && t.b - i >= 4)) i--;
        setSel(i > t.a ? i + 1 : t.a, t.b, { keep: "b", scroll: "b" });
        return;
      }
      if (act === "reply") {
        const end = turnOf(st.b);
        if (end.b >= m.words.length - 1) return;
        setSel(st.a, turnOf(end.b + 1).b, { keep: "a", scroll: "b" });
      }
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
        const rr = selMs(), lo = rr.s, hi = Math.max(lo, rr.e - 40), at = Math.max(lo, Math.min(hi, t));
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
      const hasSel = st.b >= st.a;
      const grip = st.pending != null || !hasSel ? null : i === st.a ? "a" : i === st.b ? "b" : null;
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
    /* the room video's state on the card: wait (a quiet shimmer, never a black hole), ready, or error (said on the
       card; a tap tries again). The frame is asked for with CORS so the card can be drawn to a PNG; a host that sends no
       CORS headers still plays (the retry drops the request's CORS mode) */
    let load = "wait", reload = null;
    const paintLoad = () => {
      const slot = $(".clip-vid");
      if (!slot) return;
      slot.setAttribute("data-load", load);
      let note = slot.querySelector(".clip-vnote");
      if (load !== "error") { if (note) note.remove(); return; }
      if (!note) { note = SG.h(`<span class="clip-vnote" role="status" data-ui>The room video did not load. Tap to try again.</span>`); slot.appendChild(note); }
    };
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
      let useFull = demo && hasFull, cors = true, swapped = false;
      const loadSource = () => {
        videoOffset = useFull ? m.cut_offset_ms || 0 : 0;
        load = "wait";
        paintLoad();
        if (cors) v.crossOrigin = "anonymous"; else v.removeAttribute("crossorigin");
        v.src = `${useFull ? full : m.video}#t=${atStart().toFixed(2)}`;
      };
      reload = () => { cors = true; swapped = false; useFull = demo && hasFull; loadSource(); try { v.load(); } catch (e) { /* gone */ } };
      const ready = () => { if (load !== "ready" && v.readyState >= 2) { load = "ready"; paintLoad(); applyFrame(); } };
      v.addEventListener("error", () => {
        if (!alive) return;
        if (cors) { cors = false; loadSource(); return; }
        if (hasFull && !swapped) { swapped = true; useFull = !useFull; cors = true; loadSource(); return; }
        load = "error";
        paintLoad();
      });
      ["loadeddata", "canplay", "seeked", "playing"].forEach((ev) => v.addEventListener(ev, ready));
      v.addEventListener("loadedmetadata", () => { if (v.paused && st) seekStart(); });
      v.addEventListener("ended", () => stopPlay(true));
      loadSource();
      return v;
    };
    const seek = (i) => { if (video && video.readyState >= 1) { try { video.currentTime = atWord(i); } catch (e) { /* not seekable yet */ } } };
    const seekStart = () => { if (video && video.readyState >= 1) { try { video.currentTime = atStart(); } catch (e) { /* not seekable yet */ } } };
    const syncPlay = () => {
      const on = playing();
      $$('.sg-btn[data-clip="play"]').forEach((b) => { b.innerHTML = `${ui.icon(on ? "pause" : "play")}<span>${on ? "Pause" : "Play"}</span>`; });
      $$(".cs-tp-play").forEach((b) => { b.innerHTML = ui.icon(on ? "pause" : "play"); b.setAttribute("aria-label", on ? "Pause" : "Play"); });
      $$(".clip-vid[data-tap]").forEach((el) => el.setAttribute("aria-label", on ? "Pause" : "Play the selection"));
      view.toggleAttribute("data-playing", on);
    };
    const startPlay = () => {
      if (!video || !m) return;
      if (load === "error" && reload) { reload(); return; }
      const rr = selMs();
      const a = atStart(), b = (videoOffset + rr.e) / 1000;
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
      if (rewind && st && m) { seekStart(); paintAt(-1, true); const q = $(".clip-quote"); if (q) q.scrollTop = 0; drawDeck(); }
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
        if (!video.paused && t >= selMs().e) { stopPlay(true); return; }
        paintAt(t);
        drawDeck();
        if (!video.paused) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    /* J and L, and the deck's buttons: five seconds back or on, inside the selection */
    const skip = (d) => {
      if (!video || !st || !m) return;
      const rr = selMs(), lo = rr.s, hi = Math.max(lo, rr.e - 40);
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

    /* ---------- make, share, download, copy ---------- */
    const unmake = () => {
      st.made = false;
      view.removeAttribute("data-made");
      $$("[data-make]").forEach((mk) => { mk.innerHTML = makeBtn(mk.classList.contains("clip-hmake") ? "head" : ""); });
      if (m && (job || renderCtl || pubCtl || exportSnap)) { makeSeq++; stopRender(); stopPoll(); stopPublish(); making = false; job = null; exportSnap = null; pub = null; pubErr = ""; dropMp4(); paintCard(); }
    };
    /* W106D: one way to make a clip. A moment from the bundled record used to "make" a card with a pause and keep it in
       this browser's own list, beside the clips the service holds. Every clip is now an MP4: on this device when the
       browser can encode one, by the clip service for a live passage otherwise. Clips made before stay where they are */
    const make = (btn) => makeLive(btn);
    /* copy, save and share are the lane's own (components/clip.js), the same ones Your clips uses */
    const copyText = (text) => L.copyText(text);
    const share = (btn) => shareLive(btn);
    const download = (btn) => downloadLive(btn);
    /* the card as a PNG, a second export beside the video. It is drawn from a copy of the card laid out off screen, so the
       stage keeps whatever it shows (the finished MP4 stays put), with the room's frame at the start of the selection */
    const downloadCard = (btn) => {
      if (!m || !st || btn.disabled) return;
      btn.disabled = true;
      const p = prefs(), name = L.fileName(m);
      const host = SG.h(`<div class="clip-off" aria-hidden="true"></div>`);
      host.innerHTML = ui.clipCard(m, { a: st.a, b: st.b, layout: p.layout, cap: p.cap, look: p.look, video: videoOn(p), brand: p.brand === "on", caps: p.caps === "on", plate: plateOn(), still: true });
      view.appendChild(host);
      const card = host.querySelector(".clip-card");
      /* the room as it stands on the stage: the playing video's own frame, when the host lets a canvas read it */
      const slot = card && card.querySelector(".clip-vid");
      if (slot && video && video.readyState >= 2 && video.crossOrigin === "anonymous" && video.videoWidth) {
        try {
          const cv = document.createElement("canvas");
          cv.width = video.videoWidth; cv.height = video.videoHeight;
          cv.getContext("2d").drawImage(video, 0, 0);
          const img = new Image();
          img.className = "clip-still";
          img.alt = "";
          img.src = cv.toDataURL("image/jpeg", 0.9);
          slot.querySelectorAll(".clip-still").forEach((x) => x.remove());
          slot.insertBefore(img, slot.firstChild);
        } catch (e) { /* a frame the canvas may not read: the card goes out without it */ }
      }
      if (card) L.fitQuote(card);
      const done = () => { host.remove(); btn.disabled = false; };
      const fail = () => { done(); toast("This browser cannot save the card", btn); };
      if (!card) { fail(); return; }
      const img = card.querySelector(".clip-still");
      const drawn = img && !img.complete ? new Promise((res) => { img.onload = img.onerror = res; }) : Promise.resolve();
      drawn.then(() => L.png(card)).then((blob) => {
        done();
        if (!blob) { toast("This browser cannot save the card", btn); return; }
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
    const askWho = (from, w, idxs, legId, o = {}) => new Promise((resolve) => {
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
          `<button class="clip-textbtn" type="button" data-who-pick="none">${esc(o.none || "Export without name card")}</button>` +
        `</div>` +
        `</div>`;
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
    const stopRender = () => { if (renderCtl) { try { renderCtl.abort(); } catch (e) { /* done */ } renderCtl = null; } };
    const stopPublish = () => {
      pubToken++;
      if (pubCtl) { try { pubCtl.abort(); } catch (e) { /* done */ } pubCtl = null; }
      pubBusy = false;
      pubP = null;
    };
    const activeExportAttr = () => {
      if (exportSnap && exportSnap.meta) return exportSnap.meta;
      if (job && job.attr) return job.attr;
      const unattr = !!(job && (job.unattributed || (job.body && job.body.unattributed)));
      return {
        unattributed: unattr,
        speaker: unattr ? null : (m && m.speaker) || null,
        a: st ? st.a : 0,
        b: st ? st.b : 0,
      };
    };
    const exportFileName = (attr) => {
      const slug = !attr || attr.unattributed || !attr.speaker || !attr.speaker.slug ? "moment" : attr.speaker.slug;
      return `clip-${slug}-${String((m && (m.at || m.date)) || "").slice(0, 10)}.mp4`;
    };
    const exportPostText = (attr, url) => {
      if (!m || !st) return "";
      const a = attr && attr.a != null ? attr.a : st.a;
      const b = attr && attr.b != null ? attr.b : st.b;
      const sp = !attr || attr.unattributed ? null : attr.speaker;
      const by = sp ? [sp.display_name || sp.name, sp.district_label].filter(Boolean).join(", ") : "";
      return [
        `“${L.saidQuote(m, a, b)}”`,
        by,
        `${L.hearingName(m)} · ${L.stamp(m, a)}`,
        url || "",
      ].filter(Boolean).join("\n");
    };
    const exportShareTitle = (attr) => {
      const name = !attr || attr.unattributed || !attr.speaker ? "" : (attr.speaker.display_name || attr.speaker.name || "");
      return `${name || "Clip"}, ${L.hearingName(m)}`;
    };
    const cancelRender = () => {
      makeSeq++;
      stopRender();
      stopPoll();
      stopPublish();
      making = false;
      job = null;
      exportSnap = null;
      jobErr = "";
      pub = null;
      pubErr = "";
      dropMp4();
      if (st) st.made = false;
      view.removeAttribute("data-made");
      $$("[data-make]").forEach((mk) => { mk.innerHTML = makeBtn(mk.classList.contains("clip-hmake") ? "head" : ""); });
      paintCard();
      setTab("words");
    };
    const triggerDownload = (href, name, fromBtn) => {
      L.saveFile(href, name);
      toast(desk() ? "Video downloaded" : "Downloading. To save it to Photos, use Share, then Save Video.", fromBtn);
    };
    const buildClientWords = (mm, startMs, endMs) => {
      const target = mm || m;
      const r = startMs != null && endMs != null ? { s: startMs, e: endMs } : selMs();
      const out = [];
      for (const { idx, w } of midpointWords(target, r.s, r.e)) {
        const txt = target.edits && target.edits[idx] != null ? String(target.edits[idx]).trim() : String(w.w || "").trim();
        if (!txt) continue;
        out.push({ w: txt, s: w.s, e: Math.max(w.e, w.s + 1) });
      }
      return out;
    };
    const DRIFT_MSG = "This passage changed since it loaded. Review the updated words and export again.";
    const normWs = (t) => String(t == null ? "" : t).replace(/\s+/g, " ").trim();
    const extractWindowWords = (w, s, e) => {
      const out = [];
      ((w && w.segments) || []).forEach((seg) => {
        if (s != null && e != null && seg && seg.startMs != null && seg.endMs != null) {
          if (!(seg.startMs < e && seg.endMs > s)) return;
        }
        (seg.words || []).forEach((x, j) => {
          const txt = x && String(x.text != null ? x.text : (x.w || "")).trim();
          if (!txt) return;
          const ws = Number(x.startMs != null ? x.startMs : x.s) || 0;
          const rawEnd = x.endMs != null ? x.endMs : x.e;
          const we = rawEnd != null ? Number(rawEnd) : ws;
          const k = x.k != null ? String(x.k) : (seg && seg.idx != null ? `${seg.idx}:${j}` : "");
          out.push({ k, w: normWs(txt), s: ws, e: we });
        });
      });
      out.sort((a, b) => a.s - b.s);
      if (s != null && e != null) {
        return out.filter((x) => {
          const mid = (x.s + x.e) / 2;
          return mid >= s && mid <= e;
        });
      }
      return out;
    };
    const windowDrifted = (w, ref, s, e) => {
      if (!ref) return false;
      if (!w) return Array.isArray(ref.wordTuples);
      const freshVideo = w.videoUrl ? String(w.videoUrl).trim() : "";
      const expectedVideo = ref.videoUrl ? String(ref.videoUrl).trim() : "";
      if (freshVideo !== expectedVideo && (freshVideo || expectedVideo)) return true;
      const expectedTuples = Array.isArray(ref.wordTuples) ? ref.wordTuples : null;
      if (expectedTuples) {
        if (!Array.isArray(w.segments)) return true;
        const freshTuples = extractWindowWords(w, s, e);
        if (freshTuples.length !== expectedTuples.length) return true;
        for (let i = 0; i < freshTuples.length; i++) {
          const a = freshTuples[i], b = expectedTuples[i];
          if (a.k !== b.k || a.w !== b.w || a.s !== b.s || a.e !== b.e) return true;
        }
      } else if (w.review && typeof w.review.quote === "string") {
        const expectedMid = normWs(ref.midQuote);
        const expectedOverlap = normWs(ref.overlapQuote);
        const freshQuote = normWs(w.review.quote);
        if (freshQuote !== expectedMid && freshQuote !== expectedOverlap) return true;
      }
      return false;
    };
    const handlePassageDrift = (w, s, e, fromBtn) => {
      makeSeq++;
      stopRender();
      stopPoll();
      stopPublish();
      making = false;
      job = null;
      exportSnap = null;
      jobErr = "";
      pub = null;
      pubErr = "";
      dropMp4();
      const prevId = m && m.id;
      const prevBase = (m && m.base) || +(query && query.base) || 0;
      const prevBack = (m && m.route) || safeBack(query && query.back);
      const prevPick = !!(m && m.ask && m.ask.pick);
      if (w && Array.isArray(w.segments) && w.segments.length) {
        const mm = C.toMoment(w, { startMs: s, endMs: e, base: prevBase, back: prevBack, pick: prevPick });
        if (prevId) STATE.delete(prevId);
        if (mm && mm.id) STATE.delete(mm.id);
        g = mm.words.length ? { state: "ok", m: mm } : { state: "nowords", m: mm };
        paint();
      } else {
        if (m && w && w.videoUrl) {
          m.video = w.videoUrl;
          if (m.full_hearing) m.full_hearing.url = w.videoUrl;
        }
        if (st) {
          st.made = false;
          st.confirmedRange = null;
          st.confirmedToken = null;
          st.confirmedLegislatorId = null;
        }
        view.removeAttribute("data-made");
        $$("[data-make]").forEach((mk) => { mk.innerHTML = makeBtn(mk.classList.contains("clip-hmake") ? "head" : ""); });
        paintCard();
        setTab("words");
      }
      if (g && g.state === "ok") {
        drawHint(DRIFT_MSG);
        toast(DRIFT_MSG, $('[data-make] [data-clip="make"]') || fromBtn);
      }
    };
    const updateLocalProgress = (pct) => {
      const pInt = Math.round(Math.max(0, Math.min(1, pct)) * 100);
      if (job) job.progress = pct;
      const say = pInt < 90 ? "Encoding video" : "Packaging MP4";
      $$("[data-ready-title]").forEach((el) => { el.textContent = `Exporting ${pInt}%`; });
      $$("[data-ready-pct]").forEach((el) => { el.textContent = `${pInt}%`; });
      $$("[data-ready-say]").forEach((el) => { el.textContent = say; });
      $$("[data-ready-bar]").forEach((el) => { el.style.width = `${Math.max(4, pInt)}%`; });
    };
    const runServerLive = async (mk, body, reset, myMake, driftRef, signal) => {
      const hid = body.hearingId, s = body.startMs, e = body.endMs;
      const aborted = () => !alive || makeSeq !== myMake || (signal && signal.aborted);
      /* a review token bound to exactly this passage, this reader and their firm */
      const w = await C.window(hid, s, e, { signal });
      if (aborted()) return;
      if (windowDrifted(w, driftRef, s, e)) {
        handlePassageDrift(w, s, e, mk);
        return;
      }
      body.reviewToken = w.review && w.review.token;
      let chosenSpeaker = body.unattributed ? null : (m && m.speaker) || null;
      let r = null;
      for (let round = 0; round < 4 && !r; round++) {
        try {
          makeLabel(mk, "Starting the clip…");
          r = await C.render(body, { signal });
        } catch (err) {
          if (aborted() || (err && err.name === "AbortError")) return;
          /* the service has not learned this app's looks yet: make it in its own default look */
          if (err && err.code === "theme invalid" && body.theme) { delete body.theme; continue; }
          /* a format the service cannot make is said (C.say), never swapped for 9:16 behind the reader's back */
          if (!err || err.code !== "speaker_not_confirmed") throw err;
          const idxs = (err.body && err.body.segmentIdxs) || (w.review && w.review.segmentIdxs) || [];
          makeLabel(mk, "Confirm who is speaking");
          const who = await askWho(mk, w, idxs, body.legislatorId);
          if (aborted()) return;
          if (!who) { reset(""); return; }
          if (who.legislatorId && !C.sharedAttribution()) {
            /* the service names only speakers it has confirmed, and who is speaking stays on this clip: it renders
               without the name card */
            body.legislatorId = null;
            body.unattributed = true;
            chosenSpeaker = null;
            toast("This browser exports without the name card", mk);
          } else if (who.legislatorId) {
            makeLabel(mk, "Saving who is speaking…");
            await C.confirm({ hearingId: hid, segmentIdxs: idxs, legislatorId: who.legislatorId, startMs: s, endMs: e, reviewToken: body.reviewToken }, { signal });
            if (aborted()) return;
            body.legislatorId = who.legislatorId;
            delete body.unattributed;
            if (st) {
              st.confirmedRange = `${s}:${e}`;
              st.confirmedToken = body.reviewToken || null;
              st.confirmedLegislatorId = who.legislatorId;
            }
            chosenSpeaker = who.person || m.speaker;
            m.speaker = chosenSpeaker;
            m.speaker_name = (m.speaker && m.speaker.display_name) || "";
            m.speaker_status = "confirmed";
            m.speaker_src = (m.speaker && m.speaker.src) || [];
            if (m.segs) idxs.forEach((idx) => { const seg = m.segs.get(idx); if (seg) seg.speaker = { ...(seg.speaker || {}), legislatorId: who.legislatorId, status: "confirmed", name: m.speaker_name }; });
            drawWho();
            drawFmt();
          } else {
            body.legislatorId = null;
            body.unattributed = true;
            chosenSpeaker = null;
          }
        }
      }
      if (!alive || makeSeq !== myMake) return;
      if (!r) throw Object.assign(new Error("speaker_not_confirmed"), { code: "speaker_not_confirmed" });
      const attr = {
        unattributed: !!body.unattributed,
        speaker: body.unattributed ? null : chosenSpeaker,
        a: driftRef && driftRef.a != null ? driftRef.a : st.a,
        b: driftRef && driftRef.b != null ? driftRef.b : st.b,
        startMs: s,
        endMs: e,
      };
      job = { ...r, cap: makeCap, unattributed: !!body.unattributed, attr };
      exportSnap = null;
      jobErr = "";
      pub = null;
      pubErr = "";
      reset("");
      st.made = true;
      view.setAttribute("data-made", "");
      drawReady();
      setTab("share");
      const sc = $(".clip-scroll");
      if (sc) sc.scrollTop = 0;
      if (r.status === "done") finished(); else startPoll();
    };
    const NO_EXPORT = "This browser cannot export the video. Download the card instead.";
    let makeCap = "l3";
    const makeLive = async (btn) => {
      if (making || !m || !st) return;
      if (st.made && job && job.status !== "failed") return;
      stopPublish();
      exportSnap = null;
      const myMake = ++makeSeq;
      const ctl = (renderCtl = new AbortController());
      const signal = ctl.signal;
      making = true;
      drawHint("");
      stopPlay(true);
      const mk = (btn && btn.matches && btn.matches('[data-make] [data-clip="make"]') ? btn : null) || $('[data-make] [data-clip="make"]') || btn;
      mk.disabled = true;
      /* Capture all export inputs synchronously before the first await so concurrent trims/edits never mix state */
      const p = { ...prefs() };
      makeCap = p.cap;
      /* viaApi: a live passage, which the clip service holds too. A moment from the bundled record has no service
         behind it: it exports on this device, with the record's own (confirmed) speaker when the nameplate is on */
      const viaApi = !!m.live, wantName = plateOn();
      const hid = m.hearing_id;
      const range = selMs();
      const s = Math.floor(range.s);
      const e = Math.max(Math.ceil(range.e), s + 1000);
      const snapVideoUrl = m.video || "";
      const snapFrame = { ...frameOf() };
      const snapChyronTop = chyronTop(m);
      const snapWordRange = wordsInRange(m, s, e);
      const snapA = snapWordRange.a;
      const snapB = snapWordRange.b;
      const snapMid = midpointWords(m, s, e);
      const snapWordsSlice = buildClientWords(m, s, e);
      const snapCaptionEdits = collectCaptionEdits(m, s, e);
      const snapMidQuote = normWs(snapMid.map(({ w }) => String(w.w || "").trim()).filter(Boolean).join(" "));
      const snapOverlapQuote = normWs((m.words || []).filter((w) => w && w.e > s && w.s < e).map((w) => String(w.w || "").trim()).filter(Boolean).join(" "));
      const snapSegIdxs = [...new Set(snapMid.map(({ w }) => w.seg).filter((x) => x != null))];
      const snapBill = L.billTag(m);
      const snapDay = L.day(m, snapA);
      const snapDayLabel = p.style === "broadcast" ? snapDay : L.stamp(m, snapA);
      const snapSourceLine = p.style === "broadcast"
        ? [L.place(m), snapBill || snapDay].filter(Boolean).join(" · ")
        : L.hearingName(m);
      const snapWordTuples = Object.freeze(snapMid.map(({ w }) => Object.freeze({
        k: w.k != null ? String(w.k) : "",
        w: normWs(w.w),
        s: Number(w.s) || 0,
        e: Number(w.e) || 0,
      })));
      const driftRef = {
        videoUrl: snapVideoUrl,
        midQuote: snapMidQuote,
        overlapQuote: snapOverlapQuote,
        wordTuples: snapWordTuples,
        a: snapA,
        b: snapB,
      };
      const body = {
        hearingId: hid, startMs: s, endMs: e, legislatorId: (m.speaker && m.speaker.legislatorId) || null,
        layout: L.fmt(p.layout).api, roomVideo: videoOn(p), theme: `sg1-${p.look}`, branding: p.brand === "on",
        style: p.style, captions: p.caps === "on",
      };
      /* nameplate off (or still locked): the clip goes out with no name on it, and nobody is asked who is speaking */
      if (!wantName) { body.legislatorId = null; body.unattributed = true; }
      /* the reader's wording rides on the captions only; the clip's page still links the words as said */
      if (Object.keys(snapCaptionEdits).length) body.captionEdits = { ...snapCaptionEdits };
      /* the room's framing rides only when the room video is in the clip and the reader moved it */
      if (body.roomVideo && !fPlain(snapFrame)) { const f = fClamp(snapFrame); body.frame = { zoom: +f.zoom.toFixed(3), x: +f.x.toFixed(4), y: +f.y.toFixed(4) }; }
      const reset = (msg) => {
        if (makeSeq !== myMake) return;
        if (renderCtl === ctl) renderCtl = null;
        making = false;
        mk.disabled = false;
        makeLabel(mk, "Export MP4");
        if (msg) { drawHint(msg); wait(() => { if (st && st.pending == null) drawHint(); }, 5000); toast(msg, mk); }
      };

      const canClient = !!(SG.clipRender && snapVideoUrl && (await SG.clipRender.supported()));
      if (!alive || makeSeq !== myMake) return;

      if (canClient) {
        let w = null;
        let reviewToken = null;
        const apiLive = viaApi && !!(C && C.available && C.available());
        if (apiLive) {
          makeLabel(mk, "Checking the words…");
          try {
            w = await C.window(hid, s, e, { signal });
          } catch (err) {
            if (!alive || makeSeq !== myMake || signal.aborted || (err && err.name === "AbortError")) return;
            reset(C.isDenied(err) ? "" : C.say(err));
            return;
          }
          if (!alive || makeSeq !== myMake) return;
          if (windowDrifted(w, driftRef, s, e)) {
            handlePassageDrift(w, s, e, mk);
            return;
          }
          reviewToken = (w && w.review && w.review.token) || null;
        }
        const touchedIdxs = (w && w.review && Array.isArray(w.review.segmentIdxs) && w.review.segmentIdxs.length)
          ? w.review.segmentIdxs
          : snapSegIdxs;
        const wSegs = (w && Array.isArray(w.segments)) ? w.segments : [];
        const touchedSegs = touchedIdxs
          .map((idx) => wSegs.find((seg) => seg.idx === idx) || (m.segs && m.segs.get(idx)))
          .filter(Boolean);
        const targetLeg = body.legislatorId || ((touchedSegs.find((seg) => seg.speaker && seg.speaker.legislatorId) || {}).speaker || {}).legislatorId || null;
        const anyNamed = !!targetLeg;
        const rangeKey = `${s}:${e}`;
        const cachedOk = !!(
          targetLeg &&
          (!apiLive || reviewToken) &&
          st.confirmedRange === rangeKey &&
          st.confirmedToken === reviewToken &&
          st.confirmedLegislatorId === targetLeg
        );

        let chosenSpeaker = null;
        if (!viaApi) {
          if (wantName) { chosenSpeaker = m.speaker; delete body.unattributed; }
          else { body.legislatorId = null; body.unattributed = true; }
        } else if (anyNamed && wantName && !cachedOk) {
          /* Always require an explicit exact-range confirmation via C.confirm in this session before exporting a named card */
          const promptW = w || {
            hearingId: hid,
            segments: [...(m.segs ? m.segs.values() : [])].map((seg) => ({ idx: seg.idx, speaker: seg.speaker })),
            review: { quote: snapMidQuote, segmentIdxs: touchedIdxs },
          };
          makeLabel(mk, "Confirm who is speaking");
          const who = await askWho(mk, promptW, touchedIdxs, targetLeg);
          if (!alive || makeSeq !== myMake) return;
          if (!who) { reset(""); return; }
          if (who.legislatorId) {
            if (apiLive && C.sharedAttribution()) {
              makeLabel(mk, "Saving who is speaking…");
              try {
                await C.confirm({
                  hearingId: hid,
                  segmentIdxs: touchedIdxs,
                  legislatorId: who.legislatorId,
                  startMs: s,
                  endMs: e,
                  reviewToken,
                }, { signal });
              } catch (err) {
                if (!alive || makeSeq !== myMake || signal.aborted || (err && err.name === "AbortError")) return;
                reset(C.isDenied(err) ? "" : C.say(err));
                return;
              }
              if (!alive || makeSeq !== myMake) return;
            }
            body.legislatorId = who.legislatorId;
            delete body.unattributed;
            st.confirmedRange = rangeKey;
            st.confirmedToken = reviewToken;
            st.confirmedLegislatorId = who.legislatorId;
            chosenSpeaker = who.person || m.speaker;
            m.speaker = chosenSpeaker;
            m.speaker_name = (m.speaker && m.speaker.display_name) || "";
            m.speaker_status = "confirmed";
            m.speaker_src = (m.speaker && m.speaker.src) || [];
            if (m.segs) touchedIdxs.forEach((idx) => { const seg = m.segs.get(idx); if (seg) seg.speaker = { ...(seg.speaker || {}), legislatorId: who.legislatorId, status: "confirmed", name: m.speaker_name }; });
            drawWho();
            drawFmt();
          } else {
            body.legislatorId = null;
            body.unattributed = true;
            chosenSpeaker = null;
          }
        } else if (anyNamed && wantName) {
          body.legislatorId = targetLeg;
          delete body.unattributed;
          chosenSpeaker = (m.speaker && m.speaker.legislatorId === targetLeg)
            ? m.speaker
            : C.person((touchedSegs.find((seg) => seg.speaker && seg.speaker.legislatorId === targetLeg) || {}).speaker);
        } else {
          body.legislatorId = null;
          body.unattributed = true;
          chosenSpeaker = null;
        }

        const attr = {
          unattributed: !!body.unattributed,
          speaker: body.unattributed ? null : chosenSpeaker,
          a: snapA,
          b: snapB,
          startMs: s,
          endMs: e,
        };
        const exportFilename = exportFileName(attr);
        const exportSpeaker = (!attr.unattributed && attr.speaker)
          ? {
            name: attr.speaker.display_name || attr.speaker.name || "",
            meta: attr.speaker.district_label || "",
            photoUrl: (attr.speaker.portrait && (attr.speaker.portrait.full || attr.speaker.portrait.thumb || attr.speaker.portrait.file)) || "",
          }
          : null;
        const jobId = `local-${Date.now()}-${myMake}`;
        job = {
          id: jobId,
          local: true,
          status: "rendering",
          progress: 0.02,
          layout: body.layout,
          style: p.style,
          cap: p.cap,
          look: p.look,
          theme: body.theme,
          roomVideo: body.roomVideo,
          unattributed: !!body.unattributed,
          attr,
          startMs: s,
          endMs: e,
          durationMs: e - s,
          body: { ...body },
        };
        jobErr = "";
        pub = null;
        pubErr = "";
        st.made = true;
        view.setAttribute("data-made", "");
        drawReady();
        setTab("share");
        const sc = $(".clip-scroll");
        if (sc) sc.scrollTop = 0;

        try {
          const res = await SG.clipRender.exportMp4({
            videoUrl: snapVideoUrl,
            startMs: s,
            endMs: e,
            layout: p.layout,
            style: p.style,
            captionStyle: p.cap,
            look: p.look,
            roomVideo: body.roomVideo,
            captions: p.caps,
            branding: p.brand,
            frame: snapFrame,
            chyronTop: snapChyronTop,
            words: snapWordsSlice,
            speaker: exportSpeaker,
            sourceLine: snapSourceLine,
            dayLabel: snapDayLabel,
            filename: exportFilename,
          }, (pct) => {
            if (!alive || renderCtl !== ctl || makeSeq !== myMake) return;
            updateLocalProgress(pct);
          }, ctl.signal);

          if (!alive || renderCtl !== ctl || makeSeq !== myMake) return;
          renderCtl = null;
          making = false;
          mk.disabled = false;
          makeLabel(mk, "Export MP4");

          dropMp4();
          const snapUrl = URL.createObjectURL(res.blob);
          let snapFile = null;
          try { snapFile = new File([res.blob], exportFilename, { type: "video/mp4" }); } catch (err) { snapFile = null; }
          mp4Blob = res.blob;
          mp4Url = snapUrl;
          mp4 = snapFile;
          exportSnap = Object.freeze({
            id: jobId,
            blob: res.blob,
            file: snapFile,
            url: snapUrl,
            reviewToken,
            driftRef: Object.freeze({ ...driftRef }),
            req: Object.freeze({ ...body }),
            meta: Object.freeze({
              width: res.width,
              height: res.height,
              durationMs: res.durationMs,
              renderMs: res.renderMs,
              filename: exportFilename,
              unattributed: !!body.unattributed,
              speaker: attr.speaker,
              a: attr.a,
              b: attr.b,
              startMs: s,
              endMs: e,
            }),
          });
          window.__SG_LAST_EXPORT__ = {
            width: res.width,
            height: res.height,
            durationMs: res.durationMs,
            renderMs: res.renderMs,
            size: res.blob.size,
            layout: p.layout,
            style: p.style,
            cap: p.cap,
            look: p.look,
            captions: p.caps === "on",
            unattributed: !!body.unattributed,
            local: true,
            codec: res.codec,
            filename: exportFilename,
            startMs: s,
            endMs: e,
          };
          job = { ...job, status: "done", progress: 1, unattributed: !!body.unattributed, attr: exportSnap.meta, width: res.width, height: res.height, durationMs: res.durationMs, renderMs: res.renderMs };
          haptic("success");
          showMp4();
          drawReady();
          triggerDownload(mp4Url, exportFilename, $(desk() ? '[data-pane="done"] [data-clip="download"]' : '[data-dbar] [data-clip="download"]') || mk);
          const dl = $(desk() ? '[data-pane="done"] [data-clip="download"]' : '[data-dbar] [data-clip="download"]');
          if (dl) dl.focus({ preventScroll: true });
          return;
        } catch (err) {
          if (!alive || renderCtl !== ctl || makeSeq !== myMake) return;
          if (err && (err.name === "AbortError" || err.code === "aborted")) {
            renderCtl = null;
            cancelRender();
            return;
          }
          /* client export failed (CORS, codec, bounded audio, or seek timeout): fall back to server render */
          job = null;
          exportSnap = null;
          st.made = false;
          view.removeAttribute("data-made");
          paintCard();
          if (!viaApi) { if (renderCtl === ctl) renderCtl = null; reset(NO_EXPORT); return; }
          try {
            makeLabel(mk, "Checking the words…");
            await runServerLive(mk, body, reset, myMake, driftRef, signal);
            if (renderCtl === ctl) renderCtl = null;
          } catch (sErr) {
            if (renderCtl === ctl) renderCtl = null;
            if (!alive || makeSeq !== myMake || signal.aborted || (sErr && sErr.name === "AbortError")) return;
            reset(C.isDenied(sErr) ? "" : C.say(sErr));
          }
          return;
        }
      }

      /* server fallback path when client WebCodecs is unsupported or disabled */
      if (!viaApi) { if (renderCtl === ctl) renderCtl = null; reset(NO_EXPORT); return; }
      makeLabel(mk, "Checking the words…");
      try {
        await runServerLive(mk, body, reset, myMake, driftRef, signal);
        if (renderCtl === ctl) renderCtl = null;
      } catch (err) {
        if (renderCtl === ctl) renderCtl = null;
        if (!alive || makeSeq !== myMake || signal.aborted || (err && err.name === "AbortError")) return;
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
    /* done: the MP4 replaces the preview on the stage and the file waits for Share. W106D: no public link is made here.
       The clip stays the reader's own until they turn Public link on (publish) */
    const finished = () => {
      haptic("success");
      drawReady();
      fetchMp4().then(() => { if (alive && job && job.status === "done") showMp4(); }, () => { /* Download fetches again */ });
      const dl = $(desk() ? '[data-pane="done"] [data-clip="download"]' : '[data-dbar] [data-clip="download"]');
      if (dl) dl.focus({ preventScroll: true });
    };
    const dropMp4 = () => { if (mp4Url) { try { URL.revokeObjectURL(mp4Url); } catch (e) { /* gone */ } } mp4Url = ""; mp4 = null; mp4Blob = null; };
    const fetchMp4 = () => {
      const rid = job && job.id;
      const fname = exportFileName(activeExportAttr());
      return C.file(rid).then((blob) => {
        if (!alive || !job || job.id !== rid) return null;
        dropMp4();
        mp4Blob = blob;
        mp4Url = URL.createObjectURL(blob);
        try { mp4 = new File([blob], fname, { type: "video/mp4" }); } catch (e) { mp4 = null; }
        return blob;
      });
    };
    const showMp4 = () => {
      const fit = $(".clip-fit");
      if (!fit || !mp4Url) return;
      stopPlay(true);
      const lay = L.layoutOf(job && job.layout);
      fit.setAttribute("data-layout", lay);
      const srcIds = job && job.local ? L.ids(m).video : ui.ids(C.renderSrc(job.id));
      fit.innerHTML = `<div class="clip-card clip-mp4" data-layout="${lay}"${srcA(srcIds)}>` +
        `<video class="clip-mp4-v" src="${esc(mp4Url)}" controls playsinline preload="metadata" aria-label="Your clip"></video></div>`;
      sizeFit();
    };
    const livePost = () => {
      if (!m || !st) return "";
      const url = pub && pub.publicUrl;
      return exportPostText(activeExportAttr(), url);
    };
    const drawReady = () => {
      if (!job) return;
      const box = $('[data-pane="done"]'), bar = $("[data-dbar]");
      const o = { pub, publishing: pubBusy, pubError: pubErr, post: livePost(), edit: true, error: jobErr, srcIds: L.ids(m).video, canPublish: !!(m && m.live && C && C.available && C.available()) };
      if (box) box.innerHTML = ui.clipReady(job, o);
      if (bar) bar.innerHTML = ui.clipReady(job, { ...o, compact: job.status === "done" });
    };
    /* resolves to the public link, or "" when there is none (yet) */
    let pubP = null;
    const publishLocalViaServer = async (snap, myToken, signal) => {
      const isStale = () => !alive || pubToken !== myToken || !job || job.id !== snap.id || (signal && signal.aborted);
      const body = { ...snap.req };
      const freshW = await C.window(body.hearingId, body.startMs, body.endMs, { signal });
      if (isStale()) return null;
      if (!freshW || !Array.isArray(freshW.segments) || windowDrifted(freshW, snap.driftRef, body.startMs, body.endMs)) {
        handlePassageDrift(freshW, body.startMs, body.endMs);
        return null;
      }
      const reviewToken = freshW.review && freshW.review.token ? String(freshW.review.token) : null;
      if (!reviewToken) throw Object.assign(new Error("review_required"), { code: "review_required" });
      if (snap.blob && C.createClientRender && C.uploadClientRender) {
        try {
          const created = await C.createClientRender({
            ...body,
            reviewToken,
            width: snap.meta.width,
            height: snap.meta.height,
            durationMs: snap.meta.durationMs,
          }, { signal });
          if (isStale()) return null;
          const renderRec = created && created.render ? created.render : created;
          const renderId = renderRec && renderRec.id;
          if (!renderId) throw Object.assign(new Error("try_again"), { code: "try_again" });
          if (created && created.maxBytes && snap.blob.size > created.maxBytes) {
            throw Object.assign(new Error("body_too_large"), { code: "body_too_large" });
          }
          await C.uploadClientRender(renderId, snap.blob, { signal });
          if (isStale()) return null;
          job.serverId = renderId;
          const published = await C.publish(renderId, { signal });
          if (isStale()) return null;
          return published;
        } catch (err) {
          if (isStale()) return null;
          if (err && err.code === "speaker_not_confirmed" && !C.sharedAttribution()) throw Object.assign(new Error("name_card_local"), { code: "name_card_local" });
          if (!err || (err.status !== 404 && err.status !== 405 && err.status !== 501)) throw err;
        }
      }
      /* backend does not have client upload yet: seamlessly fall back to server render + publish */
      const w = await C.window(body.hearingId, body.startMs, body.endMs, { signal });
      if (isStale()) return null;
      if (windowDrifted(w, snap.driftRef, body.startMs, body.endMs)) {
        handlePassageDrift(w, body.startMs, body.endMs);
        return null;
      }
      body.reviewToken = w && w.review && w.review.token;
      const r = await C.render(body, { signal });
      if (isStale()) return null;
      const done = r.status === "done" ? r : await C.poll(r.id, null, { signal });
      if (isStale()) return null;
      if (!done || done.status !== "done") throw Object.assign(new Error("try_again"), { code: "try_again" });
      job.serverId = done.id;
      const published = await C.publish(done.id, { signal });
      if (isStale()) return null;
      return published;
    };
    const publish = () => {
      if (pub && pub.publicUrl) return Promise.resolve(pub.publicUrl);
      if (pubBusy && pubP) return pubP;
      if (!job || job.status !== "done") return Promise.resolve("");
      const rid = job.id;
      const snap = job.local ? exportSnap : null;
      if (job.local && !job.serverId && (!snap || snap.id !== rid || !snap.blob)) return Promise.resolve("");
      stopPublish();
      const myToken = pubToken;
      const ctl = (pubCtl = new AbortController());
      pubBusy = true;
      pubErr = "";
      drawReady();
      const work = job.local
        ? (job.serverId ? C.publish(job.serverId, { signal: ctl.signal }) : publishLocalViaServer(snap, myToken, ctl.signal))
        : C.publish(rid, { signal: ctl.signal });
      const p = work.then((res) => {
        if (pubToken !== myToken) return "";
        pubBusy = false;
        pubP = null;
        pubCtl = null;
        if (!alive || !job || job.id !== rid || !res) return "";
        pub = res;
        job.publicUrl = res.publicUrl;
        drawReady();
        return res.publicUrl || "";
      }, (err) => {
        if (pubToken !== myToken) return "";
        pubBusy = false;
        pubP = null;
        pubCtl = null;
        if (!alive || !job || job.id !== rid || (err && err.name === "AbortError")) return "";
        pubErr = err && err.status === 404 ? "Public links are not turned on yet. Download the video or share the file." : C.say(err);
        drawReady();
        return "";
      });
      pubP = p;
      return p;
    };
    const unpublish = (btn) => {
      if (!job || !pub) return;
      const sid = job.serverId || job.id;
      C.unpublish(sid).then(() => {
        if (!alive) return;
        pub = null;
        job.publicUrl = null;
        pubErr = "";
        drawReady();
        toast("Link turned off", btn);
      }, (err) => { if (!C.isDenied(err)) toast(C.say(err), btn); });
    };
    /* Share: the MP4 the reader holds through the device's share sheet, else the link that is on, else the post text */
    const shareLive = (btn) => {
      if (!job || job.status !== "done") return;
      const attr = activeExportAttr();
      const file = (exportSnap && exportSnap.id === job.id && exportSnap.file) || mp4;
      L.shareClip({ file, url: pub && pub.publicUrl, title: exportShareTitle(attr), text: livePost() }).then((res) => {
        if (res === "shared") haptic("success");
        else if (res && L.SHARE_SAY[res]) toast(L.SHARE_SAY[res], btn);
      });
    };
    const downloadLive = (btn) => {
      if (!job || job.status !== "done" || btn.disabled) return;
      const fname = (exportSnap && exportSnap.id === job.id && exportSnap.meta && exportSnap.meta.filename) || exportFileName(activeExportAttr());
      if (mp4Url) { triggerDownload(mp4Url, fname, btn); return; }
      if (pub && pub.downloadUrl) { triggerDownload(pub.downloadUrl, "", btn); return; }
      btn.disabled = true;
      fetchMp4().then(() => { btn.disabled = false; if (mp4Url) triggerDownload(mp4Url, fname, btn); }, (err) => { btn.disabled = false; if (!C.isDenied(err)) toast(C.say(err), btn); });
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
      else if ((g.state === "notyet" || g.state === "live") && g.wait) html = ui.clipNotYet(g.wait);
      else if (g.m) html = ui.clipWho(g.m, { sheet: true });
      else html = ui.empty({ icon: "clip", title: "This moment cannot be clipped yet", action: { label: "Back to Today", href: "#/today", icon: "back" } });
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
      if (!c || !view.contains(c)) return;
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
        case "nudge-ms": nudgeMs(c.getAttribute("data-end"), +c.getAttribute("data-ms") || 0); return;
        case "cancel-render": cancelRender(); return;
        case "pop": openPop(c.getAttribute("data-val")); return;
        case "fine": toggleFine(c); return;
        case "respeak": confirmSpeaker(c); return;
        case "layout": setPref("layout", c.getAttribute("data-val")); return;
        case "cap": if (!c.disabled) setPref("cap", c.getAttribute("data-val")); return;
        case "plate": if (!c.disabled) setPref("plate", plateOn() ? "off" : "on"); return;
        case "confirm": confirmSpeaker(c); return;
        case "caps": setPref("caps", pref("caps") === "on" ? "off" : "on"); return;
        case "back5": skip(-5000); return;
        case "fwd5": skip(5000); return;
        case "speed": cycleSpeed(c); return;
        case "trim": quickTrim(c.getAttribute("data-val")); return;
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
        case "copy": copyText(livePost() || L.postText(m, st.a, st.b)).then((ok) => toast(ok ? "Post text copied" : "Copy is blocked in this browser", c)); return;
        /* a link is copied only once the reader has turned it on: copying never publishes */
        case "copylink": if (pub && pub.publicUrl) copyText(pub.publicUrl).then((ok) => toast(ok ? "Link copied" : "Copy is blocked in this browser", c)); return;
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
          invalidateSelection({ keepConfirm: true });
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
      if (!PREF[k] || !PREF[k].includes(v) || (k === "cap" ? capPref() : pref(k)) === v) return;
      SG.store.set("clip_" + k, v);
      if (!videoOn(prefs())) stopPlay(true);
      /* a clip pending or already made no longer matches the new look: abort or reset to preview */
      if (m && st && (st.made || making || renderCtl)) invalidateSelection({ keepConfirm: true });
      paintCard();
      drawStyle();
      drawFmt();
      drawFootT();
      drawExport();
      if (st && st.made) drawDone();
      /* OWN-O27: the row just chosen stays in view above Make clip's fade (Look sat under it after Walnut) */
      const rows = $('[data-style="rows"]');
      /* the control just pressed was redrawn (the dock, or a row in its More popover): it keeps the focus */
      const again = $(`[data-fmt] [data-clip="${k}"][data-val="${v}"]`) || $(`[data-fmt] [data-clip="${k}"]`) || (rows && rows.querySelector(`[data-seg="clip-${k}"] [aria-pressed="true"], [data-seg="clip-${k}"] [aria-checked="true"]`));
      if (again) again.focus({ preventScroll: true });
      haptic("selection");
    };
    /* W106D, W106H: confirm who is speaking before the nameplate unlocks. The name stays on this clip only (C.confirm posts
       nothing until the service keeps confirmations per organization); the public transcript and the member's record
       are not changed by it */
    let confirming = false;
    const confirmSpeaker = async (btn) => {
      if (confirming || !m || !m.live || !st || st.b < st.a) return;
      const range = selMs(), s0 = Math.floor(range.s), e0 = Math.max(Math.ceil(range.e), s0 + 1000);
      const apiLive = !!(C && C.available && C.available());
      const same = () => { const r = selMs(); return alive && !!st && Math.floor(r.s) === s0 && Math.max(Math.ceil(r.e), s0 + 1000) === e0; };
      confirming = true;
      if (btn) btn.disabled = true;
      try {
        let w = null, token = null;
        if (apiLive) { w = await C.window(m.hearing_id, s0, e0); if (!same()) return; token = (w && w.review && w.review.token) || null; }
        const mine = [...new Set(midpointWords(m, s0, e0).map(({ w: x }) => x.seg).filter((x) => x != null))];
        const idxs = w && w.review && Array.isArray(w.review.segmentIdxs) && w.review.segmentIdxs.length ? w.review.segmentIdxs : mine;
        const promptW = w || { hearingId: m.hearing_id, segments: [...(m.segs ? m.segs.values() : [])].map((seg) => ({ idx: seg.idx, speaker: seg.speaker })), review: { quote: L.saidQuote(m, st.a, st.b), segmentIdxs: idxs } };
        const who = await askWho(btn, promptW, idxs, (m.speaker && m.speaker.legislatorId) || null, { none: "Leave the name off" });
        if (!same() || !who) return;
        if (!who.legislatorId) { if (pref("plate") === "on") setPref("plate", "off"); return; }
        if (apiLive && C.sharedAttribution()) { await C.confirm({ hearingId: m.hearing_id, segmentIdxs: idxs, legislatorId: who.legislatorId, startMs: s0, endMs: e0, reviewToken: token }); if (!alive || !st) return; }
        if (same()) { st.confirmedRange = `${s0}:${e0}`; st.confirmedToken = token; st.confirmedLegislatorId = who.legislatorId; }
        m.speaker = who.person || m.speaker;
        m.speaker_name = (m.speaker && m.speaker.display_name) || "";
        m.speaker_status = "confirmed";
        m.speaker_src = (m.speaker && m.speaker.src) || [];
        if (m.segs) idxs.forEach((idx) => { const seg = m.segs.get(idx); if (seg) seg.speaker = { ...(seg.speaker || {}), legislatorId: who.legislatorId, status: "confirmed", name: m.speaker_name }; });
        if (st.made || making || renderCtl) invalidateSelection({ keepConfirm: true });
        drawWho();
        drawFmt();
        paintCard();
        const sw = $('[data-fmt] [data-clip="plate"]');
        if (sw) sw.focus({ preventScroll: true });
        toast("Speaker confirmed on your clip", sw || undefined);
      } catch (err) {
        if (alive && !(err && err.name === "AbortError")) toast(C && !C.isDenied(err) ? C.say(err) : "The speaker could not be saved. Try again.", btn);
      } finally {
        confirming = false;
        const again = $('[data-clip="confirm"]');
        if (again) again.disabled = false;
      }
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
      if (k === "Escape" && pop) { e.preventDefault(); closePop(true); return; }
      if (k === " " && !(e.target && e.target.closest && e.target.closest("button, a, [role=button], [role=slider], [role=switch], input, .sg-seg"))) { e.preventDefault(); togglePlay(); return; }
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
    /* a press outside the open popover (and its trigger) closes it */
    const onOutside = (e) => {
      if (!pop) return;
      const el = popEl(pop), b = $(`[data-clip="pop"][data-val="${pop}"]`), t = e.target;
      if ((el && el.contains(t)) || (b && b.contains(t))) return;
      closePop();
    };
    document.addEventListener("pointerdown", onOutside, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onKeyCap, true);
    offs.push(SG.on("seg", (d) => {
      if (!d || !d.el || !view.contains(d.el) || !st) return;
      if (d.name === "clip-layout") setPref("layout", d.value);
      else if (d.name === "clip-video") setPref("video", d.value);
      else if (d.name === "clip-brand") setPref("brand", d.value);
    }));

    if (live) loadLive(); else paint();

    return () => {
      alive = false;
      if (lastToast && lastToast.close) { try { lastToast.close(); } catch (e) { /* gone */ } }
      makeSeq++;
      stopRender();
      stopPoll();
      stopPublish();
      exportSnap = null;
      dropMp4();
      view.removeEventListener("click", onClick);
      view.removeEventListener("input", onZoom);
      view.removeEventListener("change", onZoom);
      view.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerdown", onOutside, true);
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
