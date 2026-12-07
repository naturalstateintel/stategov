/* An open tab picks up a newer live data set (scripts/publish/ publishes it to /d/, index.html loads it).
   While the tab is visible it reads /d/status.json every minute: the publisher's heartbeat, with the version (v) of the
   set that is live and when the sources were last checked (SG.liveStatus; SG.db.freshness reads it). When v moves away
   from the set this page loaded (window.__SG_DATA__.v), the page reloads at the next safe moment: the next route change,
   a return to the tab after it was hidden, or 5 idle minutes. Never while the reader types, a video or audio plays, a
   sheet, popover or dialog is open, text is selected, or live updates are held. The route and the scroll position
   survive the reload (sessionStorage sg1:live_scroll).
   A page on the deploy's copy (the store was down, or a live file failed: index.html, SG.dropLive) polls too, and
   comes back to live data the same way once a set other than the one that failed is live.
   SG.LIVE_RELOAD (sg.js) turns the reload off; the heartbeat keeps feeding freshness either way. */
(() => {
  const SG = window.SG;
  if (!SG || typeof document === "undefined") return;
  /* a build without the live data pointer (self-hosted) has no publisher to listen to */
  if (window.SG_CONFIG && window.SG_CONFIG.liveDataPointer === false) return;
  const D = window.__SG_DATA__ || null, T = window.__SG_TIME__ || {};
  const have = (D && D.v) || null, failed = T.liveFailedV || null;
  const BASE = (D && D.base) || "/d/";
  const POLL_MS = 60000, IDLE_MS = 5 * 60000, MIN_GAP_MS = 2 * 60000;
  const SCROLL_KEY = "sg1:live_scroll", LAST_KEY = "sg1:live_reload_at", OFF_KEY = "sg1:live_off";
  const ss = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) { /* private mode */ } },
  };
  const scroller = () => document.querySelector("[data-scroll-root]");

  /* after a live reload: put the reader back where they were on the same route */
  const back = ss.get(SCROLL_KEY);
  if (back) {
    ss.del(SCROLL_KEY);
    if (back.hash === location.hash && back.y > 0) {
      const off = SG.on("route", () => {
        off();
        const put = () => { const sc = scroller(); if (sc) sc.scrollTop = back.y; else window.scrollTo(0, back.y); };
        requestAnimationFrame(() => requestAnimationFrame(put));
        setTimeout(put, 400);
      });
    }
  }

  let pending = null, lastInput = Date.now(), wasHidden = false, timer = null;
  ["pointerdown", "keydown", "wheel", "touchstart", "input"].forEach((ev) =>
    window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true }));

  const busy = () => {
    const a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return "typing";
    if ([...document.querySelectorAll("video, audio")].some((m) => !m.paused && !m.ended)) return "playing";
    if (document.querySelector("[data-layer]")) return "layer";
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && String(sel).trim()) return "selection";
    if (SG.clock && SG.clock.held && SG.clock.held()) return "held";
    return "";
  };

  /* the pointer must name the new set too: status.json and current.js are cached separately at the CDN, and a reload
     that still got the old pointer would only reload again */
  const pointerV = () => fetch(`${BASE}current.js`, { cache: "no-store" })
    .then((r) => (r.ok ? r.text() : ""))
    .then((t) => { const m = /"v"\s*:\s*"([^"]+)"/.exec(t); return m ? m[1] : null; })
    .catch(() => null);

  const saveScroll = () => {
    const sc = scroller();
    ss.set(SCROLL_KEY, { hash: location.hash, y: Math.round(sc ? sc.scrollTop : window.scrollY) });
  };

  /* a file of the live set would not load (SG.loadData): reload on the deploy's copy, whole, and keep this set off */
  SG.dropLive = () => {
    if (!have) return Promise.resolve(false);
    ss.set(OFF_KEY, have);
    if (ss.get(OFF_KEY) !== have) return Promise.resolve(false);
    saveScroll();
    SG.emit("live-reload", { from: have, to: null, why: "failed" });
    location.reload();
    return new Promise(() => {});
  };

  let reloading = false;
  const reload = (why) => {
    if (reloading || !pending || !SG.LIVE_RELOAD || busy()) return;
    const last = ss.get(LAST_KEY) || 0;
    if (Date.now() - last < MIN_GAP_MS) return;
    reloading = true;
    pointerV().then((v) => {
      if (v !== pending) { reloading = false; return; }
      if (busy()) { reloading = false; return; }
      saveScroll();
      ss.set(LAST_KEY, Date.now());
      SG.emit("live-reload", { from: have, to: v, why });
      location.reload();
    });
  };

  const poll = () => {
    if (document.hidden) return Promise.resolve();
    return fetch(`${BASE}status.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((st) => {
        if (!st || !st.v) return;
        SG.liveStatus = st;
        SG.emit("live-status", st);
        pending = st.v !== have && st.v !== failed ? st.v : null;
        if (pending && Date.now() - lastInput >= IDLE_MS) reload("idle");
      })
      .catch(() => { /* offline or the store is down: the page keeps what it has */ });
  };
  const start = () => { if (!timer) { timer = setInterval(poll, POLL_MS); } };
  const stop = () => { clearInterval(timer); timer = null; };

  SG.on("route", () => reload("route"));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { wasHidden = true; stop(); return; }
    const was = wasHidden;
    wasHidden = false;
    poll().then(() => { if (was) reload("return"); });
    start();
  });
  setTimeout(poll, 3000);
  start();
})();
