/* StateGov: the web half of the native bridge.
   In the iOS and Android apps, the web app runs inside a WebView (see docs/NATIVE.md). This file
   gives the rest of the app one small API, SG.native, for the few things a page cannot do alone:
   haptics, the share sheet, links that leave the app, system bar colours, and the Android back
   button. In a normal browser every call falls back to the closest browser behaviour, so surfaces
   call SG.native without checking where they run.

     SG.native.available         true inside the apps
     SG.native.platform          "ios", "android" or "web"
     SG.native.haptic(kind)      selection | light | medium | heavy | success | warning | error
     SG.native.share({title, text, url})   share sheet (url must be http or https); returns a Promise
     SG.native.open(url)         open an http(s) link in the in-app browser
     SG.native.auth(url, returnPath)   open a native auth session and return via the link event
     SG.native.hasCap(cap)       true when the installed shell advertises this capability
     SG.native.isIOS() / isAndroid()   true in the respective native app
     SG.native.storeApp()        true in either store app (iOS or Android): no checkout links or prices there
     SG.native.theme()           send the current theme to the app now; returns {scheme, ground, ink, top}
                                 (top: "dark" or "light", what sits under the status bar)
     SG.native.exit()            Android: close the app (does nothing on iOS or the web)
     SG.native.on(event, fn)     back | pause | resume | link | insets; returns an unsubscribe function.
                                 For back and link, the newest handler runs first, and returning true
                                 means "handled" (for example, a sheet closed itself on back).

   Classic script. Load it right after core/sg.js. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});

  const KINDS = ["selection", "light", "medium", "heavy", "success", "warning", "error"];
  const ROUTE_RE = /^#\/[\w\-./~%?=&:+,]*$/;
  const WEB_RE = /^https?:\/\/\S+$/i;
  const HTTPS_RE = /^https:\/\/[^\s\\]+$/i;
  const RGB_RE = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i;

  /* ---------- where are we ---------- */

  // window.ReactNativeWebView exists from the first line of the page in both apps. window.SG_NATIVE
  // is set by the app's boot script, which on Android can land after this file runs, so it is read
  // when needed rather than copied now.
  const host = () => window.ReactNativeWebView || null;
  const isNative = () => !!host();
  const info = () => window.SG_NATIVE || {};
  function platform() {
    const p = info().platform;
    if (p === "ios" || p === "android") return p;
    if (!isNative()) return "web";
    return /android/i.test(navigator.userAgent) ? "android" : "ios";
  }

  function post(type, data) {
    const h = host();
    if (!h) return false;
    try {
      h.postMessage(JSON.stringify(Object.assign({}, data || {}, { type })));
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- events from the app ---------- */

  const subs = { back: [], pause: [], resume: [], link: [], insets: [] };
  function on(event, fn) {
    const list = subs[event];
    if (!list || typeof fn !== "function") return () => {};
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }
  // Newest handler first. With stopOnTrue, the first handler that returns true ends the run.
  function call(event, detail, stopOnTrue) {
    const list = subs[event].slice().reverse();
    for (const fn of list) {
      let done = false;
      try {
        done = fn(detail) === true;
      } catch (e) {
        console.error(e);
      }
      if (stopOnTrue && done) return true;
    }
    return false;
  }
  const emit = (name, payload) => {
    if (typeof SG.emit === "function") SG.emit(name, payload);
  };

  /* ---------- insets ---------- */

  // The app passes the status bar, navigation bar and cutout sizes as --safe-top/right/bottom/left
  // on <html>. Android WebViews do not always report them through env(safe-area-inset-*), so in the
  // apps the design tokens read the app's values first. In a browser nothing changes.
  const SAFE = [["--safe-t", "top"], ["--safe-r", "right"], ["--safe-b", "bottom"], ["--safe-l", "left"]];
  function adoptInsets() {
    if (!isNative()) return;
    const d = document.documentElement;
    if (!d) return;
    for (const [token, side] of SAFE) d.style.setProperty(token, "var(--safe-" + side + ", env(safe-area-inset-" + side + ", 0px))");
    if (!d.hasAttribute("data-native")) d.setAttribute("data-native", platform());
  }

  /* ---------- back (Android) ---------- */

  function exit() {
    post("exit", {});
  }

  function canGoBack() {
    const nav = window.navigation;
    if (nav && typeof nav.canGoBack === "boolean") return nav.canGoBack;
    return history.length > 1 && (SG._depth || 0) > 0;
  }

  // Go back one screen. If the history did not move (already at the first screen), leave the app.
  function goBack() {
    if (!canGoBack()) {
      exit();
      return;
    }
    let moved = false;
    const mark = () => {
      moved = true;
    };
    window.addEventListener("popstate", mark, { once: true });
    window.addEventListener("hashchange", mark, { once: true });
    history.back();
    setTimeout(() => {
      window.removeEventListener("popstate", mark);
      window.removeEventListener("hashchange", mark);
      if (!moved) exit();
    }, 400);
  }

  window.addEventListener("sgnative:back", () => {
    if (call("back", {}, true)) return;
    goBack();
  });

  /* ---------- background and foreground ---------- */

  // Android keeps timers and audio running while the app is in the background, and iOS freezes
  // them mid-step, so any playing clip stops when the app leaves the screen and picks up again
  // when it comes back. The clock catches up on its own (visibilitychange, sg.js).
  let paused = false;
  const pausedVideos = new Set();

  window.addEventListener("sgnative:pause", () => {
    if (paused) return;
    paused = true;
    document.querySelectorAll("video").forEach((v) => {
      if (!v.paused && !v.ended) {
        pausedVideos.add(v);
        try {
          v.pause();
        } catch (e) {}
      }
    });
    call("pause", {});
    emit("native:pause", {});
  });

  window.addEventListener("sgnative:resume", () => {
    if (!paused) return;
    paused = false;
    if (SG.clock) SG.clock.tick();
    // only muted clips start again by themselves; a clip with sound waits for a tap
    pausedVideos.forEach((v) => {
      if (v.isConnected && v.muted) {
        const p = v.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
    });
    pausedVideos.clear();
    call("resume", {});
    emit("native:resume", {});
  });

  /* ---------- deep links ---------- */

  // stategovone://bill/HB1001 arrives as {route: "#/bill/HB1001"}.
  window.addEventListener("sgnative:link", (e) => {
    const route = e && e.detail && e.detail.route;
    if (typeof route !== "string" || !ROUTE_RE.test(route)) return;
    if (call("link", { route }, true)) return;
    if (typeof SG.go === "function") SG.go(route);
    else location.hash = route;
  });

  window.addEventListener("sgnative:insets", (e) => {
    adoptInsets();
    call("insets", (e && e.detail) || {});
  });

  window.addEventListener("sgnative:boot", () => {
    adoptInsets();
    scheduleTheme();
  });

  /* ---------- theme ---------- */

  // The app colours the status bar, navigation bar and in-app browser to match the page. The page's
  // theme comes from the design tokens (--ground, --ink), read as computed colours and sent as hex.
  let probe = null;
  let canvasCtx = null;

  function rgbOf(value) {
    const m = RGB_RE.exec(value || "");
    if (m) return [+m[1], +m[2], +m[3]];
    try {
      if (!canvasCtx) {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        canvasCtx = c.getContext("2d", { willReadFrequently: true });
      }
      canvasCtx.clearRect(0, 0, 1, 1);
      canvasCtx.fillStyle = value;
      canvasCtx.fillRect(0, 0, 1, 1);
      const d = canvasCtx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    } catch (e) {
      return null;
    }
  }

  const hex = (rgb) => "#" + rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("").toUpperCase();

  function tokenColour(name) {
    const body = document.body;
    if (!body) return null;
    if (!getComputedStyle(body).getPropertyValue(name).trim()) return null;
    if (!probe) {
      probe = document.createElement("span");
      probe.hidden = true;
      probe.setAttribute("aria-hidden", "true");
      probe.setAttribute("data-native-probe", "");
    }
    if (probe.parentNode !== body) body.appendChild(probe);
    probe.style.color = "var(" + name + ")";
    return rgbOf(getComputedStyle(probe).color);
  }

  // Paints any CSS colour the engine accepts into the 1x1 canvas and returns [r, g, b, alpha 0..1].
  // A value the canvas cannot parse comes back fully transparent.
  function paint(value) {
    try {
      if (!canvasCtx) rgbOf("black");
      canvasCtx.clearRect(0, 0, 1, 1);
      canvasCtx.fillStyle = "transparent";
      canvasCtx.fillStyle = value;
      canvasCtx.fillRect(0, 0, 1, 1);
      const d = canvasCtx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    } catch (e) {
      return null;
    }
  }

  // The status bar is drawn over the top edge of the page, so its clock and icons follow what is
  // there, not the theme tokens: the phone Today screen is dark even when the phone is in light mode.
  // Reads the first mostly opaque background under the top edge at three points across the screen,
  // through every element painted there (elementsFromPoint), not only the ancestors of the topmost one:
  // the phone Today header is transparent and its dark field is a sibling underneath it.
  // Returns "dark", "light", or null when nothing there has a background.
  function stackAt(x) {
    if (typeof document.elementsFromPoint === "function") return document.elementsFromPoint(x, 1);
    const out = [];
    let el = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, 1) : null;
    for (; el && el.nodeType === 1; el = el.parentElement) out.push(el);
    return out;
  }

  function topScheme() {
    if (!innerWidth) return null;
    let dark = 0;
    let light = 0;
    for (const fx of [0.2, 0.5, 0.8]) {
      for (const el of stackAt(Math.round(innerWidth * fx))) {
        const c = paint(getComputedStyle(el).backgroundColor);
        if (c && c[3] >= 0.5) {
          if (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 128) dark++;
          else light++;
          break;
        }
      }
    }
    if (!dark && !light) return null;
    return dark >= light ? "dark" : "light";
  }

  function readTheme() {
    const ground = tokenColour("--ground");
    const ink = tokenColour("--ink");
    if (!ground || !ink) return null;
    const lum = 0.2126 * ground[0] + 0.7152 * ground[1] + 0.0722 * ground[2];
    const scheme = lum < 128 ? "dark" : "light";
    let top = null;
    try { top = topScheme(); } catch (e) {}
    return { scheme, ground: hex(ground), ink: hex(ink), top: top || scheme };
  }

  let lastTheme = "";
  function postTheme(force) {
    const t = readTheme();
    if (!t) return null;
    const key = JSON.stringify(t);
    if (force || key !== lastTheme) {
      lastTheme = key;
      post("theme", t);
    }
    return t;
  }

  let themeQueued = false;
  function scheduleTheme() {
    if (!isNative() || !readySent || themeQueued) return;
    themeQueued = true;
    requestAnimationFrame(() => {
      themeQueued = false;
      postTheme(false);
    });
  }

  /* ---------- ready ---------- */

  // The app keeps its splash screen up until the first screen has drawn.
  let readySent = false;
  function sendReady() {
    if (readySent || !isNative()) return;
    readySent = true;
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      adoptInsets();
      post("ready", { route: location.hash || "" });
      postTheme(true);
    };
    requestAnimationFrame(() => requestAnimationFrame(fire));
    setTimeout(fire, 250);
  }

  /* ---------- wiring ---------- */

  if (isNative()) {
    adoptInsets();

    if (typeof SG.on === "function") {
      SG.on("route", () => {
        sendReady();
        scheduleTheme();
        // the new screen can draw after the route event, which changes what sits under the status bar
        setTimeout(scheduleTheme, 350);
      });
    }
    // scrolling changes what sits under the status bar; postTheme only posts when the result changes
    document.addEventListener("scroll", scheduleTheme, { capture: true, passive: true });
    // pages without the router (and a router that never starts) still report ready
    window.addEventListener("load", () => setTimeout(sendReady, typeof SG.render === "function" ? 1500 : 0));

    const watchTheme = () => {
      const mo = new MutationObserver(scheduleTheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
      if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["data-theme", "class"] });
    };
    if (document.body) watchTheme();
    else document.addEventListener("DOMContentLoaded", watchTheme, { once: true });
    try {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", scheduleTheme);
    } catch (e) {}

    // Script errors go to the device log (Xcode console, adb logcat), at most 20 per launch.
    let errors = 0;
    const forward = (message) => {
      if (errors >= 20) return;
      errors += 1;
      post("log", { level: "error", message: String(message).slice(0, 2000) });
    };
    window.addEventListener("error", (e) => {
      const where = e && e.filename ? " (" + e.filename.split("/").slice(-2).join("/") + ":" + e.lineno + ")" : "";
      forward(((e && e.message) || "script error") + where);
    });
    window.addEventListener("unhandledrejection", (e) => {
      const r = e && e.reason;
      forward("unhandled rejection: " + ((r && (r.stack || r.message)) || r));
    });
  }

  /* ---------- the API ---------- */

  function haptic(kind) {
    // Browsers get nothing: navigator.vibrate ignores the phone's touch feedback setting.
    if (KINDS.indexOf(kind) < 0) return false;
    return post("haptic", { kind });
  }

  function share(data) {
    const d = data || {};
    const title = typeof d.title === "string" ? d.title.slice(0, 200) : "";
    const text = typeof d.text === "string" ? d.text.slice(0, 2000) : "";
    const url = typeof d.url === "string" && WEB_RE.test(d.url) ? d.url : "";
    if (!text && !url) return Promise.resolve("none");
    if (isNative()) return Promise.resolve(post("share", { title, text, url }) ? "native" : "none");
    if (navigator.share) {
      const payload = { title: title || undefined, text: text || undefined, url: url || undefined };
      return navigator.share(payload).then(() => "shared", () => "none");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(url || text).then(() => "copied", () => "none");
    }
    return Promise.resolve("none");
  }

  function open(url) {
    if (typeof url !== "string" || !WEB_RE.test(url)) return false;
    if (isNative()) return post("open", { url });
    window.open(url, "_blank", "noopener");
    return true;
  }

  function hasCap(cap) {
    const caps = info().caps;
    return isNative() && Array.isArray(caps) && caps.includes(cap);
  }

  function auth(url, returnPath = "calendar") {
    if (!hasCap("auth") || typeof url !== "string" || url !== url.trim() || !HTTPS_RE.test(url) || typeof returnPath !== "string") return false;
    const path = returnPath.replace(/^#?\//, "");
    if (path.length > 150 || path !== path.trim() || !/^[\w~-]+(?:\/[\w~-]+)*$/.test(path)) return false;
    return post("auth", { url, returnPath: path });
  }

  function log(level, message) {
    const lv = ["debug", "info", "warn", "error"].indexOf(level) >= 0 ? level : "info";
    if (!post("log", { level: lv, message: String(message).slice(0, 2000) })) (console[lv] || console.log)(message);
  }

  SG.native = {
    get available() {
      return isNative();
    },
    get platform() {
      return platform();
    },
    get version() {
      return info().appVersion || null;
    },
    get build() {
      return info().build || null;
    },
    get insets() {
      const i = info().insets;
      return i ? { top: i.top, right: i.right, bottom: i.bottom, left: i.left } : { top: 0, right: 0, bottom: 0, left: 0 };
    },
    haptic,
    share,
    open,
    auth,
    hasCap,
    isIOS: () => isNative() && platform() === "ios",
    isAndroid: () => isNative() && platform() === "android",
    // App Store and Google Play both forbid linking to web checkout for a digital subscription without their
    // own billing, so plan surfaces read this instead of isIOS(). It trusts SG_NATIVE.platform on its own, the
    // same as the plan pages did before, so a test page that sets only SG_NATIVE gets the store view.
    storeApp: () => {
      const p = platform();
      return p === "ios" || p === "android";
    },
    theme: () => (isNative() ? postTheme(true) : readTheme()),
    exit,
    log,
    on,
  };
})();
