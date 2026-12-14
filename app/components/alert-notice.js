/* SG.alertNotice: one-time login notice introducing unified alert settings.
   Uses SG.ui.sheet(..., { dialog: true }) and SG.ui.button so desktop renders a centered glass dialog and
   phone renders a native bottom sheet with full keyboard, Escape, backdrop and focus-return handling. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const N = (SG.alertNotice = SG.alertNotice || {});
  const KEY_PREFIX = "sg1:alert_notice_v1:";
  const DELAY_MS = 450;
  const EXCLUDED_ROUTES = { settings: 1, onboarding: 1, security: 1, failed: 1, notfound: 1 };
  const EXCLUDED_PAGES = /(?:^|\/)(?:review|report|public|signin|components|clip-share)\.html$/i;

  const CAT_ORDER = [
    { key: "agendas", label: "agendas" },
    { key: "amendments", label: "amendments" },
    { key: "bill_moves", label: "bill movement" },
    { key: "hearings", label: "hearings" },
    { key: "watchlist_additions", label: "watch list additions" },
    { key: "team", label: "team reviews" },
    { key: "topics", label: "watchlist topic matches" },
    { key: "documents", label: "documents" },
    { key: "new_bills", label: "every new bill filed" },
  ];

  const DEFAULT_LEAD =
    "Agendas, amendments, bill movement, hearings, watch lists, and team reviews now share one alert schedule in Settings. We kept your urgent updates on Right away so nothing slips through.";
  const CUSTOM_QUIET_LEAD =
    "Agendas, amendments, bill movement, hearings, watch lists, and team reviews now share one alert schedule in Settings. Review your schedule anytime to choose what arrives right away or in your brief.";

  const DEFAULT_ROWS = [
    { key: "Right away", val: "Agendas, amendments, bill movement, hearings, watch list additions, team reviews", muted: false },
    { key: "Daily brief · 7:30 AM", val: "Watchlist topic matches", muted: false },
    { key: "Off by default", val: "Documents, every new bill filed", muted: true },
  ];

  const esc = (s) => (typeof SG.esc === "function" ? SG.esc(s) : String(s == null ? "" : s));

  const isMainApp = () => {
    try {
      if (typeof document === "undefined" || !document.getElementById("view")) return false;
      if (EXCLUDED_PAGES.test(location.pathname || "")) return false;
      return true;
    } catch (e) {
      return false;
    }
  };

  const isProdHost = () => {
    try {
      const h = String(location.hostname || "").toLowerCase();
      return h === "app.stategov.io" || h === "app.stategov.io.";
    } catch (e) {
      return true;
    }
  };

  const previewParam = () => {
    if (isProdHost()) return "";
    try {
      const sq = new URLSearchParams(location.search || "").get("preview_alert_notice");
      const hashQs = String(location.hash || "").split("?").slice(1).join("?");
      const hq = hashQs ? new URLSearchParams(hashQs).get("preview_alert_notice") : "";
      const raw = String(sq || hq || "").trim().toLowerCase();
      if (raw === "admin") return "admin";
      if (raw === "1" || raw === "true") return "user";
      return "";
    } catch (e) {
      return "";
    }
  };

  const storageKey = () => {
    const a = SG.account;
    if (!a || !a.id) return "";
    return `${KEY_PREFIX}${String(a.id)}|${String(a.org || "")}`;
  };

  const isSeen = () => {
    const k = storageKey();
    if (!k) return true;
    try {
      return localStorage.getItem(k) != null;
    } catch (e) {
      return false;
    }
  };

  const markSeen = () => {
    const k = storageKey();
    if (!k) return false;
    try {
      localStorage.setItem(k, "1");
      return true;
    } catch (e) {
      return false;
    }
  };

  const fmtClock = (hhmm) => {
    const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
    if (!m) return String(hhmm || "");
    const h = +m[1];
    const ap = h < 12 ? "AM" : "PM";
    const h12 = h % 12 || 12;
    return `${h12}:${m[2]} ${ap}`;
  };

  const digestTitle = (s) => {
    if (!s || typeof s !== "object") return "Daily brief · 7:30 AM";
    const times = Array.isArray(s.times) ? s.times : [];
    if (s.frequency === "hourly") return "Hourly brief";
    if (s.frequency === "twice_daily") return `Twice daily · ${fmtClock(times[0] || "07:30")} & ${fmtClock(times[1] || "17:30")}`;
    if (s.frequency === "weekly") {
      const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const wd = days[(Number(s.weekday) || 1) - 1] || "Mon";
      return `Weekly brief · ${wd} ${fmtClock(times[0] || "07:30")}`;
    }
    return `Daily brief · ${fmtClock(times[0] || "07:30")}`;
  };

  const capList = (items) => {
    if (!items.length) return "";
    const s = items.join(", ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  const summaryFromPolicy = (preview) => {
    if (preview) return { lead: DEFAULT_LEAD, rows: DEFAULT_ROWS };
    try {
      const AP = SG.alertPolicy;
      if (!AP || typeof AP.client !== "function") return { lead: DEFAULT_LEAD, rows: DEFAULT_ROWS };
      const C = AP.client("me");
      if (!C || C.state !== "ok" || C.mode !== "live" || !C.model || !C.model.cells) {
        return { lead: DEFAULT_LEAD, rows: DEFAULT_ROWS };
      }
      const cells = C.model.cells;
      const outboundFor = (key) => {
        const row = cells[key];
        if (!row) return "off";
        const chs = ["email", "sms", "push"];
        if (chs.some((ch) => row[ch] && row[ch].cadence === "immediate")) return "immediate";
        if (chs.some((ch) => row[ch] && row[ch].cadence === "digest")) return "digest";
        return "off";
      };
      const hasOutbound = CAT_ORDER.some((c) => outboundFor(c.key) !== "off");
      const cadenceFor = (key) => {
        if (hasOutbound) return outboundFor(key);
        const row = cells[key];
        return row && row.in_app && row.in_app.cadence === "immediate" ? "immediate" : "off";
      };

      const imm = [];
      const dig = [];
      const off = [];
      for (const c of CAT_ORDER) {
        const cad = cadenceFor(c.key);
        if (cad === "immediate") imm.push(c.label);
        else if (cad === "digest") dig.push(c.label);
        else off.push(c.label);
      }

      const defaultOff = off.length === 2 && off[0] === "documents" && off[1] === "every new bill filed";
      const rows = [];
      if (imm.length) rows.push({ key: "Right away", val: capList(imm), muted: false });
      if (dig.length) rows.push({ key: digestTitle(C.model.schedule), val: capList(dig), muted: false });
      if (off.length) rows.push({ key: defaultOff ? "Off by default" : "Off", val: capList(off), muted: true });
      if (!rows.length) return { lead: DEFAULT_LEAD, rows: DEFAULT_ROWS };

      return { lead: imm.length ? DEFAULT_LEAD : CUSTOM_QUIET_LEAD, rows };
    } catch (e) {
      return { lead: DEFAULT_LEAD, rows: DEFAULT_ROWS };
    }
  };

  const isAdminViewer = (preview) => {
    if (preview) return preview === "admin";
    try {
      const role = SG.workspace && typeof SG.workspace.role === "function" ? SG.workspace.role() : null;
      return role === "admin" || role === "owner";
    } catch (e) {
      return false;
    }
  };

  const hasOpenLayer = () => {
    try {
      if (SG.ui && typeof SG.ui.topLayer === "function" && SG.ui.topLayer()) return true;
      return !!document.querySelector(".sg-layer:not([data-out])");
    } catch (e) {
      return false;
    }
  };

  let active = null;
  let timer = null;
  let autoTriggered = false;

  const cancelTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const navigate = (hash) => {
    if (typeof SG.go === "function") SG.go(hash);
    else location.hash = hash;
  };

  const open = (opts = {}) => {
    if (!isMainApp() || !SG.ui || typeof SG.ui.sheet !== "function" || typeof SG.ui.button !== "function") return null;
    if (active) return active;

    const preview = opts.preview === "admin" ? "admin" : opts.preview ? "user" : "";
    const admin = typeof opts.admin === "boolean" ? opts.admin : isAdminViewer(preview);
    const { lead, rows } = summaryFromPolicy(preview);

    const rowsHtml = rows.map((r) =>
      `<div class="an-row">` +
        `<dt class="an-k${r.muted ? " an-k--muted" : ""}">${esc(r.key)}</dt>` +
        `<dd class="an-v">${esc(r.val)}</dd>` +
      `</div>`
    ).join("");

    const adminHtml = admin
      ? `<p class="an-admin">Admins can also set team defaults in <a class="an-link" href="#/settings?section=alerts&amp;tab=team" data-an-team>Team notifications</a>.</p>`
      : "";

    const body =
      `<div class="an" data-alert-notice data-ui tabindex="-1">` +
        `<p class="an-lead">${esc(lead)}</p>` +
        `<dl class="an-list">${rowsHtml}</dl>` +
        adminHtml +
        `<div class="an-foot">` +
          SG.ui.button("Keep current settings", { kind: "quiet", attrs: "data-an-keep" }) +
          SG.ui.button("Review alert settings", { kind: "primary", attrs: "data-an-review" }) +
        `</div>` +
      `</div>`;

    const rec = SG.ui.sheet(body, {
      title: "Alert settings are now in one place",
      label: "Alert settings are now in one place",
      dialog: true,
      focus: "[data-alert-notice]",
      onClose: () => {
        if (active === rec) active = null;
        if (!preview) markSeen();
      },
    });
    active = rec;

    const keepBtn = rec.panel.querySelector("[data-an-keep]");
    if (keepBtn) {
      keepBtn.addEventListener("click", () => {
        if (!preview) markSeen();
        rec.close();
      });
    }

    const reviewBtn = rec.panel.querySelector("[data-an-review]");
    if (reviewBtn) {
      reviewBtn.addEventListener("click", () => {
        if (!preview) markSeen();
        rec.close();
        navigate("#/settings?section=alerts&tab=my");
      });
    }

    const teamLink = rec.panel.querySelector("[data-an-team]");
    if (teamLink) {
      teamLink.addEventListener("click", (e) => {
        e.preventDefault();
        if (!preview) markSeen();
        rec.close();
        navigate("#/settings?section=alerts&tab=team");
      });
    }

    return rec;
  };

  const maybeSchedule = (route) => {
    if (!isMainApp()) return;
    const rName = (route && route.name) || (document.body && document.body.dataset.route) || "";
    const q = (route && route.query) || {};

    if (rName === "settings" && q.section === "alerts") {
      cancelTimer();
      if (SG.account && SG.account.id) markSeen();
      return;
    }

    if (EXCLUDED_ROUTES[rName]) {
      cancelTimer();
      return;
    }

    if (autoTriggered || active) return;

    const preview = previewParam();
    if (!preview) {
      if (!SG.account || !SG.account.id) return;
      if (isSeen()) return;
    }

    cancelTimer();
    timer = setTimeout(() => {
      timer = null;
      if (autoTriggered || active) return;
      const curName = (document.body && document.body.dataset.route) || "";
      if (EXCLUDED_ROUTES[curName]) return;
      if (hasOpenLayer()) return;
      if (!preview) {
        if (!SG.account || !SG.account.id || isSeen()) return;
      }
      autoTriggered = true;
      open({ preview });
    }, DELAY_MS);
  };

  N.open = open;
  N.dismiss = markSeen;
  N.isSeen = isSeen;
  N.key = storageKey;
  N.previewMode = previewParam;

  if (typeof SG.on === "function") {
    SG.on("route", maybeSchedule);
  }
})();
