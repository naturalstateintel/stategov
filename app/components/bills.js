/* Bills: the lane and the blocks behind the Bills place (#/bills), the bill page's analysis and review, and the weekly
   bill report. Ported from earlier bill desk's bill desk (Tal, Nov 6: "bring in bills ... get all of that reflected"), in this
   app's own components.

   SG.lane.bills (B) reads window.__BILLS__ (scripts/build_bills.py): real ArkLeg records for the 2026 extraordinary and
   fiscal sessions, the AI analysis written from the bill text (each sentence cites its section and lines; the build checks
   every figure against them), and a fictional review desk (sections, who reads which bill numbers, a few teammate
   reviews), all marked Demo.

   The clock gates everything: a bill shows once its filing day has come, a teammate's review once its time has
   passed. The extraordinary session's stage and sponsor come from the bill lane (SG.lane.bill) at the clock,
   never from today's record.

   Your own review (action, sections, comment or information, note, needs discussion) and your status are kept on this
   device: SG.store "bill_review" and "bill_status", keyed by the bill's ref ("bill:2026F:HB1103"). */
(function () {
  "use strict";
  const SG = window.SG;
  const can = (k) => (SG.can ? SG.can(k) : true);
  const ui = SG.ui;
  const esc = (s) => SG.esc(s);
  const db = (fn, fallback) => {
    try { const v = fn(); return v == null ? fallback : v; } catch (e) { console.warn("bills:", e && e.message); return fallback; }
  };
  const ids = (...xs) => ui.ids(...xs);
  const canList = () => can("watch_lists") && B.canWrite();
  const tag = (...xs) => { const l = ids(...xs); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const B = ((SG.lane = SG.lane || {}).bills = SG.lane.bills || {});
  const EMPTY = { sessions: [], bills: [], analysis: {}, desk: { sections: [], digits: {}, reviews: [], src: null } };
  const D = () => window.__BILLS__ || EMPTY;
  const past = (at) => !!at && SG.clock.isPast(at);
  const noon = (d) => `${d}T12:00:00-05:00`;
  const today = () => SG.time.ymd(SG.clock.now());
  const BL = () => (SG.lane && SG.lane.bill) || null;
  /* the record lowercases proper nouns in some titles ("the university of arkansas"); the college lane knows the names */
  B.title = (b) => { const t = (b && b.title) || ""; const C = SG.lane && SG.lane.college; return t && C && C.niceTitle ? C.niceTitle(t) : t; };
  /* the follow toggle's word: the sample firm keeps a Watchlist; an organization seat and a signed-in reader say
     Following, since their lists are Watch lists (components/college.js) */
  /* W105B: bills say Track (Follow stays for people and committees); the word for a bill you track */
  B.followWord = () => "Tracked";
  /* session names in sentence case for eyebrows: "2026 fiscal session" */
  B.sessionWords = (s, code) => (s && s.name ? s.name.replace(/ (Regular|Fiscal|Extraordinary|Special|Second|First|Session)\b/g, (m) => m.toLowerCase()) : code);
  const TM = () => (SG.lane && SG.lane.team) || null;

  /* ---------- the catalog ---------- */
  B.CORE_SESSION = "2026S1";
  B.sessions = () => D().sessions || [];
  /* the closed sessions' bills the college desk carries (window.__COLLEGE__ extra and more: the 2025 regular session's
     ArkLeg records), in the same shape as this lane's own rows */
  const CO = () => window.__COLLEGE__ || {};
  const histRows = () => [...(CO().extra || []), ...(CO().more || [])];
  B.session = (code) => B.sessions().find((s) => s.code === code) || (CO().sessions || []).find((s) => s.code === code) || null;
  /* every bill whose filing day the clock has reached */
  /* W106H: a bill the platform hid (SG.isHiddenBill) never lists; its page still opens from a link */
  const shownBill = (b) => !(SG.isHiddenBill && SG.isHiddenBill(b));
  B.all = () => { const t = today(); return (D().bills || []).filter((b) => b.filed && b.filed <= t && shownBill(b)); };
  /* the ones a reader browses and searches: B.all less the sessions Past sessions hides (core/sg.js) */
  B.now = () => B.all().filter((b) => !SG.hidesSession(b.session));
  /* the whole catalog: B.all and the college desk's closed-session bills, one row per key ("2025R:HB1026"), so a bill
     number from one session never stands in for another's. Kept apart from B.all, whose count the other places read */
  let catMemo = null;
  B.catalog = () => {
    const t = today(), own = D().bills || [], more = histRows();
    const hid = SG.hiddenBills ? SG.hiddenBills().join(",") : "";
    if (catMemo && catMemo.t === t && catMemo.own === own && catMemo.ownN === own.length && catMemo.n === more.length && catMemo.hid === hid) return catMemo.v;
    const v = B.all(), have = new Set(v.map((b) => b.key));
    for (const b of more) if (b && b.key && b.filed && b.filed <= t && !have.has(b.key) && shownBill(b)) { have.add(b.key); v.push(b); }
    catMemo = { t, own, ownN: own.length, n: more.length, hid, v };
    return v;
  };
  /* what Bills and search look through: the catalog less the sessions Past sessions hides */
  B.searchable = () => B.catalog().filter((b) => !SG.hidesSession(b.session));
  /* the catalog's bills only the college desk holds (the 2025 regular session), less the hidden sessions */
  B.historical = () => { const own = new Set((D().bills || []).map((b) => b.key)); return B.searchable().filter((b) => !own.has(b.key)); };
  /* "2026F:HB1103", "bill:2026F:HB1103" or a bare "HB1001" (the replay's own session) */
  B.get = (k) => {
    const s = String(k || "").replace(/^bill:/, "");
    const list = D().bills || [];
    if (s.includes(":")) return list.find((b) => b.key === s) || histRows().find((b) => b && b.key === s) || null;
    return list.find((b) => b.key === s) || list.find((b) => b.session === B.CORE_SESSION && b.id === s.toUpperCase()) || null;
  };
  B.ref = (b) => `bill:${b.key}`;
  B.route = (b) => (b.session === B.CORE_SESSION ? `#/bill/${b.id}` : `#/bill/${b.key}`);
  /* a bill page id from another session ("2026F:HB1103") opens the same bill page with B.pageModel, not the replay's model */
  /* the text a bill opens to: the replay bills' reader model, or a model for another session's bill whose text is
     built (app/data/billtext/<session>/<id>.js, listed in window.__BILLTEXT_IDX__ and loaded when first read) */
  const isBundled = (b) => !!b && (b.session === B.CORE_SESSION || !!(window.__BILLTEXT_IDX__ || {})[b.key]);
  B.isBundled = isBundled;
  const liveVersions = new Map();
  const VKEY_LIVE = { Draft: "filed", Chaptered: "act" };
  const sortLiveVersions = (list) => {
    const rec = [...list].sort((x, y) => String(x.filed_date || "").localeCompare(String(y.filed_date || "")) || Number(x.doc_id) - Number(y.doc_id));
    return [...rec.filter((v) => v.label !== "Chaptered"), ...rec.filter((v) => v.label === "Chaptered")];
  };
  const registerLiveProv = (b, ver) => {
    const P = (window.__PROV__ = SG.prov = SG.prov || window.__PROV__ || {});
    if (!P[ver.src]) {
      const entry = {
        kind: "document",
        title: `${b.id} (${ver.label})`,
        source: "platform-api",
      };
      /* only cite a version URL when the API returned version-specific pdf_url; never substitute mutable b.pdf */
      if (ver.pdf_url) entry.url = ver.pdf_url;
      P[ver.src] = entry;
    }
  };
  /* explicit version keys (other than empty/"latest"/"1") must match an available readable version or return null */
  const resolveLiveVersion = (b, key) => {
    const list = b && liveVersions.get(b.key);
    if (!list || !list.length) return null;
    const sorted = sortLiveVersions(list);
    const k = String(key || "");
    if (k && k !== "latest" && k !== "1") {
      return sorted.find((v) => String(v.doc_id) === k || VKEY_LIVE[v.label] === k || v.label === k) || null;
    }
    return sorted[sorted.length - 1];
  };
  /* anchor drafting stamps strictly to standalone footer/stamp rows; never drop substantive lines mentioning a date/time */
  const STAMP_RE = /^\s*(?:\*[A-Z0-9]{2,8}\*|\d{1,3}|[A-Z]{2,5}\/[A-Z]{2,5}(?:\s*-\s*)?)?\s*\d{2}[-/]\d{2}[-/]\d{4}\s+\d{1,2}:\d{2}:\d{2}(?:\s*[AP]M)?(?:\s+[A-Z0-9]{2,8})?\s*$/i;
  const LEGEND_RE = /^stricken language would be deleted from and underlined language/i;
  const REF_TAIL_RE = /\b(?:page|pages|line|lines|section|sections|subsection|subdivision|paragraph|clause|item|article|chapter|act|no\.?|through|thru)\s*$/i;
  const RIGHT_NUM_BLANK = /^\s*(\d{1,2})\s*$/;
  const RIGHT_NUM_LINE = /^(.*\S)\s+(\d{1,2})\s*$/;
  const SEC_RE = /^SECTION\s+\d+[A-Z]?\./i;
  const ENACT_RE = /^BE IT ENACTED BY THE GENERAL ASSEMBLY/i;
  const parseRightNum = (raw) => {
    let m = RIGHT_NUM_BLANK.exec(raw);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= 60) return { num: n, body: "", blankNum: true };
    }
    m = RIGHT_NUM_LINE.exec(raw);
    if (m) {
      const n = Number(m[2]);
      const body = m[1].trim();
      if (n >= 1 && n <= 60 && !REF_TAIL_RE.test(body)) return { num: n, body, blankNum: false };
    }
    return { num: null, body: raw.trim(), blankNum: false };
  };
  const parseLiveBillText = (b, ver, payload) => {
    const billIdUpper = String(b.id || "").toUpperCase();
    /* preserve explicit form-feed page breaks instead of collapsing \f into \n */
    const rawPages = String(payload.text || "").replace(/\r\n?/g, "\n").split("\f");
    const totalRawLines = rawPages.reduce((sum, pg) => sum + pg.split("\n").length, 0);
    const cleanedPages = rawPages.map((pg) => {
      const out = [];
      for (const raw of pg.split("\n")) {
        const trimmed = raw.trim();
        if (STAMP_RE.test(raw)) continue;
        if (LEGEND_RE.test(trimmed)) continue;
        /* the running page header ("As Engrossed: H4/3/25 HB1003") or the bare bill id on later pages */
        if (billIdUpper && totalRawLines > 2 && (trimmed.toUpperCase() === billIdUpper || trimmed.toUpperCase().endsWith(` ${billIdUpper}`))) continue;
        out.push(raw);
      }
      return out;
    });
    const pageCands = cleanedPages.map((pg) => pg.map((raw) => ({ raw, ...parseRightNum(raw) })));
    /* require clear printed-margin numbering (consecutive +1 run starting at 1) before stripping trailing integers */
    let maxRunFromOne = 0;
    let totalNonEmpty = 0;
    let totalInRunsFromOne = 0;
    for (const cands of pageCands) {
      let run = 0;
      let expected = 1;
      for (const c of cands) {
        if (c.raw.trim()) totalNonEmpty++;
        if (c.num === expected) {
          run++;
          expected++;
          if (run > maxRunFromOne) maxRunFromOne = run;
        } else if (c.num === 1) {
          if (run >= 2) totalInRunsFromOne += run;
          run = 1;
          expected = 2;
          if (run > maxRunFromOne) maxRunFromOne = run;
        } else {
          if (run >= 2) totalInRunsFromOne += run;
          run = 0;
          expected = 1;
        }
      }
      if (run >= 2) totalInRunsFromOne += run;
    }
    const hasPrintedNums = maxRunFromOne >= 3 || (maxRunFromOne >= 2 && totalInRunsFromOne * 2 >= totalNonEmpty);
    const lines = [];
    let page = 1;
    const lineKind = (body) => (SEC_RE.test(body) ? "sec" : ENACT_RE.test(body) ? "enact" : null);
    if (hasPrintedNums) {
      for (let pIdx = 0; pIdx < pageCands.length; pIdx++) {
        if (pIdx > 0) page += 1;
        const cands = pageCands[pIdx];
        let prev = 0;
        for (let i = 0; i < cands.length; i++) {
          const c = cands[i];
          let useNum = false;
          let nextFollows = false;
          if (c.num != null) {
            for (let j = i + 1; j < cands.length && j <= i + 3; j++) {
              if (cands[j].num === c.num + 1) { nextFollows = true; break; }
            }
            if (prev === 0) {
              if (c.num === 1 && nextFollows) useNum = true;
            } else if (c.num === prev + 1) {
              useNum = true;
            } else if (c.num === 1 && prev >= 3 && nextFollows) {
              page += 1;
              useNum = true;
            }
          }
          if (useNum) {
            prev = c.num;
            if (c.blankNum || !c.body) {
              lines.push({ p: page, n: c.num });
            } else {
              const k = lineKind(c.body);
              lines.push(k ? { p: page, n: c.num, k, t: [[c.body]] } : { p: page, n: c.num, t: [[c.body]] });
            }
          } else {
            const body = c.raw.trim();
            if (!body) continue;
            const k = lineKind(body);
            lines.push(k ? { p: page, k, t: [[body]] } : { p: page, t: [[body]] });
          }
        }
      }
    } else {
      for (let pIdx = 0; pIdx < pageCands.length; pIdx++) {
        const curPage = pIdx + 1;
        let seq = 0;
        for (const c of pageCands[pIdx]) {
          const body = c.raw.trim();
          if (!body) continue;
          seq += 1;
          const k = lineKind(body);
          lines.push(k ? { p: curPage, n: seq, k, t: [[body]] } : { p: curPage, n: seq, t: [[body]] });
        }
        if (curPage > page && seq > 0) page = curPage;
      }
    }
    const sess = B.session(b.session);
    const kindNum = String(b.id || "").replace(/^[A-Z]+/, "");
    return {
      bill: b.id,
      doc_id: ver.doc_id,
      label: ver.label,
      version_label: payload.version_label || ver.label,
      src: ver.src,
      pages: page,
      front: {
        kind: `${B.chamber(b)} ${B.kind(b)}${kindNum ? ` ${kindNum}` : ""}`,
        session: (sess && sess.name) || b.session || "",
        title: B.title(b) || "",
        subtitle: "",
        sponsors: b.sponsor ? [b.sponsor] : [],
        src: b.src,
      },
      lines,
    };
  };
  B.resolveLiveVersion = (b, key) => (b && !isBundled(b) ? resolveLiveVersion(b, key) : null);
  B.probeLiveVersions = (b) => {
    if (!b) return Promise.resolve(false);
    if (isBundled(b)) return Promise.resolve(true);
    if (liveVersions.has(b.key)) return Promise.resolve(liveVersions.get(b.key).length > 0);
    if (!SG.platform || typeof SG.platform.billVersions !== "function" || !SG.platform.base?.()) return Promise.resolve(false);
    return SG.platform.billVersions(b.session, b.id).then((data) => {
      if (!data || !Array.isArray(data.versions)) return false;
      const readable = data.versions.filter((v) => v && v.doc_id != null && v.has_text === true);
      if (!readable.length) {
        liveVersions.set(b.key, []);
        return false;
      }
      const counts = new Map();
      const rawList = readable.map((v) => {
        const rawLabel = String(v.version_label || v.label || `Version ${v.doc_id}`).trim();
        counts.set(rawLabel, (counts.get(rawLabel) || 0) + 1);
        return {
          doc_id: String(v.doc_id),
          rawLabel,
          filed_date: v.filed_date ? String(v.filed_date).slice(0, 10) : "",
          pdf_url: v.pdf_url || "",
          src: `doc:${b.key}:${String(v.doc_id)}`,
        };
      });
      const list = sortLiveVersions(rawList.map((v) => ({
        doc_id: v.doc_id,
        label: counts.get(v.rawLabel) > 1 && v.filed_date ? `${v.rawLabel} (${v.filed_date})` : counts.get(v.rawLabel) > 1 ? `${v.rawLabel} #${v.doc_id}` : v.rawLabel,
        filed_date: v.filed_date,
        pdf_url: v.pdf_url,
        src: v.src,
      })));
      list.forEach((ver) => registerLiveProv(b, ver));
      liveVersions.set(b.key, list);
      return true;
    }).catch(() => false);
  };
  B.hasText = (b) => !!b && (isBundled(b) || !!(liveVersions.get(b.key)?.length));
  B.textModel = (b) => {
    if (!b) return null;
    if (b.session === B.CORE_SESSION) return B.model(b);
    if (!B.hasText(b)) return null;
    const live = !isBundled(b) ? liveVersions.get(b.key) : null;
    const versions = live && live.length
      ? live.map((v) => ({ label: v.label, doc_id: v.doc_id, filed_date: v.filed_date || null, src: v.src }))
      : [{ label: "Latest text", doc_id: "latest", filed_date: String(b.last_at || b.filed || "").slice(0, 10) || null, src: `doc:${b.key}:latest` }];
    return { bill: { label: b.key, name: b.id, ref: b.src, amendment_count: b.amendments || 0, amendments: [], versions } };
  };
  const loading = {};
  const liveLoading = new Map();
  /* the versions whose text did not load the last time it was asked for ("2027R:SB2:latest"), so the page says
     Text unavailable instead of Loading text, and asks again only when the reader picks that version again */
  const textFailed = new Set();
  B.textFailed = (b, docId) => !!b && textFailed.has(`${b.key}:${isBundled(b) ? "latest" : String(docId || "")}`);
  B.loadText = (b, docId) => {
    if (!b || b.session === B.CORE_SESSION) return Promise.resolve(true);
    if (isBundled(b)) {
      if ((window.__BILLTEXT__ || {})[b.key]) return Promise.resolve(true);
      const fk = `${b.key}:latest`;
      if (!loading[b.key]) loading[b.key] = SG.loadData(`data/billtext/${encodeURIComponent(b.session)}/${encodeURIComponent(b.id)}.js`,
        () => (window.__BILLTEXT__ || {})[b.key]).then((ok) => { if (!ok) { delete loading[b.key]; textFailed.add(fk); } else textFailed.delete(fk); return ok; });
      return loading[b.key];
    }
    const ver = resolveLiveVersion(b, docId);
    if (!ver) return Promise.resolve(false);
    const existing = window.__BILLTEXT__ && window.__BILLTEXT__[b.key] && window.__BILLTEXT__[b.key].versions && window.__BILLTEXT__[b.key].versions[ver.doc_id];
    if (existing) return Promise.resolve(true);
    const lk = `${b.key}:${ver.doc_id}`;
    if (!liveLoading.has(lk)) {
      const req = (SG.platform && typeof SG.platform.billVersionText === "function"
        ? SG.platform.billVersionText(b.session, b.id, ver.doc_id)
        : Promise.resolve({ ok: false, status: 0, data: null })
      ).then((res) => {
        const payload = res && res.ok ? res.data : (res && typeof res.text === "string" ? res : null);
        if (!payload || typeof payload.text !== "string" || !payload.text.trim()) {
          liveLoading.delete(lk);
          /* drop confirmed-missing (404) version from advertised readable versions; keep transient 5xx retryable */
          if (res && res.status === 404) {
            const cur = liveVersions.get(b.key) || [];
            liveVersions.set(b.key, cur.filter((x) => x.doc_id !== ver.doc_id));
          }
          textFailed.add(`${b.key}:${ver.doc_id}`);
          return false;
        }
        textFailed.delete(`${b.key}:${ver.doc_id}`);
        const parsed = parseLiveBillText(b, ver, payload);
        registerLiveProv(b, ver);
        const store = (window.__BILLTEXT__ = window.__BILLTEXT__ || {});
        if (!store[b.key]) store[b.key] = { versions: {} };
        if (!store[b.key].versions) store[b.key].versions = {};
        store[b.key].versions[ver.doc_id] = parsed;
        return true;
      }).catch(() => {
        liveLoading.delete(lk);
        textFailed.add(`${b.key}:${ver.doc_id}`);
        return false;
      });
      liveLoading.set(lk, req);
    }
    return liveLoading.get(lk);
  };
  /* Open bill goes straight to the text, full screen, when the bill has text */
  B.readRoute = (b) => (B.hasText(b) ? `${B.route(b)}?text=latest&full=1` : B.route(b));
  B.isOther = (id) => { const m = /^(\d{4}[A-Z]\d?):/.exec(String(id || "")); return !!m && m[1] !== B.CORE_SESSION; };
  B.kind = (b) => (b.resolution ? "Resolution" : b.approp ? "Appropriation" : "Bill");
  B.chamber = (b) => (b.chamber === "S" ? "Senate" : "House");
  B.filedAt = (b) => noon(b.filed);
  B.model = (b) => (b && b.session === B.CORE_SESSION && BL() ? db(() => BL().model(b.id), null) : null);

  /* W109-B: deterministic author/sponsor withdrawal -> dead parity with revival safety */
  const WITHDRAWN_TERMINAL_RE = /\bwithdrawn\s+(?:by\s+(?:author|sponsor)|from\s+further\s+consideration)\b/i;
  const WITHDRAWN_AMEND_RE = /^(?:\s*(?:house|senate)\s+)?amendment\b|\bamendment\s+[hs]?\d*\s+withdrawn\b/i;
  const REVIVAL_ACTION_RE = /\b(?:re-?refer|refer(?:red)?\s+to|recommit|reviv|reconsider|restor|return(?:ed)?\s+to\s+(?:the\s+)?(?:calendar|committee|floor|house|senate)|placed?\s+on\s+(?:the\s+)?calendar|read\s+(?:the\s+)?(?:first|second|third)\s+time|do\s+pass|passed\s+(?:house|senate)|amend(?:ed|ment\s+adopted)|engross|enroll|signed|became\s+act|act\s+\d+|recalled\s+from|motion\s+to\s+reconsider|re-?introduced|un-?withdrawn)\b/i;
  const isBillWithdrawalText = (s) => {
    const t = String(s || "").trim();
    return !!t && WITHDRAWN_TERMINAL_RE.test(t) && !WITHDRAWN_AMEND_RE.test(t);
  };
  const normHistoryEntries = (b) => {
    const raw = Array.isArray(b.history) && b.history.length ? b.history
      : Array.isArray(b.actions) && b.actions.length ? b.actions : null;
    if (!raw) return null;
    const rows = raw.map((item, idx) => {
      if (typeof item === "string") return { text: item.trim(), ms: NaN, idx };
      if (!item || typeof item !== "object") return null;
      const text = String(item.action || item.text || item.description || item.title || item.stage || "").trim();
      const rawAt = item.at || item.timestamp || item.action_date || item.date || "";
      const ms = rawAt ? (/^\d{4}-\d{2}-\d{2}$/.test(String(rawAt).trim()) ? Date.parse(`${String(rawAt).trim()}T12:00:00Z`) : Date.parse(String(rawAt))) : NaN;
      return text ? { text, ms, idx } : null;
    }).filter(Boolean);
    if (rows.length > 1 && rows.every((r) => Number.isFinite(r.ms))) {
      const descending = rows[0].ms > rows[rows.length - 1].ms;
      if (descending) rows.sort((a, b2) => a.ms - b2.ms || b2.idx - a.idx);
    }
    return rows;
  };
  B.isWithdrawnDead = (b) => {
    if (!b || b.state === "law") return { dead: false, text: "" };
    const hist = normHistoryEntries(b);
    if (hist && hist.length) {
      let wIdx = -1;
      for (let i = 0; i < hist.length; i++) if (isBillWithdrawalText(hist[i].text)) wIdx = i;
      if (wIdx >= 0) {
        const revived = hist.slice(wIdx + 1).some((e) => !isBillWithdrawalText(e.text) && REVIVAL_ACTION_RE.test(e.text));
        if (!revived) return { dead: true, text: hist[wIdx].text };
        return { dead: false, text: "" };
      }
    }
    const latest = String(b.last_action || b.latest_action || "").trim();
    if (latest) {
      if (isBillWithdrawalText(latest)) return { dead: true, text: latest };
      if (REVIVAL_ACTION_RE.test(latest)) return { dead: false, text: "" };
    }
    const stText = String(b.stage || b.status || "").trim();
    if (isBillWithdrawalText(stText)) return { dead: true, text: stText };
    return { dead: false, text: "" };
  };

  /* where it stands: the replay's bills from the bill lane's stops, the others from the record's last action */
  B.stage = (b) => {
    if (b.session === B.CORE_SESSION) {
      const m = B.model(b);
      const stops = m ? db(() => BL().stops(m), []) : [];
      const now = stops.find((s) => s.state === "now");
      if (now) return { text: `${now.name} now`, src: ids(now.src, b.src), state: "open" };
      const done = stops.filter((s) => s.state === "done" && s.stage !== "filed").pop();
      if (done && done.stage === "enacted") return { text: done.name, src: ids(done.src, b.src), state: "law" };
      const wdCore = B.isWithdrawnDead(b);
      if (wdCore.dead) return { text: wdCore.text || "Withdrawn by author", src: ids(b.src), state: "dead" };
      if (done) return { text: done.name, src: ids(done.src, b.src), state: "open" };
      return { text: "Filed", src: ids(b.src), state: "open" };
    }
    if (!b.stage && !b.last_action && !b.latest_action && !(Array.isArray(b.history) && b.history.length) && !(Array.isArray(b.actions) && b.actions.length)) {
      return { text: "Filed", src: ids(b.src), state: "open" };
    }
    if (b.last_at && !b.live && !past(b.last_at)) return { text: "Filed", src: ids(b.src), state: "open" };
    const wd = B.isWithdrawnDead(b);
    if (wd.dead) {
      const label = b.stage && /withdrawn/i.test(b.stage) ? b.stage : wd.text || "Withdrawn by author";
      return { text: label, src: ids(b.src), state: "dead" };
    }
    return { text: b.stage || "Filed", src: ids(b.src), state: b.state || "open" };
  };
  B.sponsor = (b) => {
    if (b.session === B.CORE_SESSION) {
      const m = B.model(b);
      const p = m && m.bill && m.bill.lead_sponsor;
      return p ? { text: p.display_name || p.name, src: ids(p.src, m.bill.ref) } : null;
    }
    return b.sponsor ? { text: b.sponsor, src: ids(b.src) } : null;
  };

  /* ---------- the bill page's model for a bill from another session (W97A) ----------
     Every bill opens the one bill page (surfaces/bill.js). The replay's bills read SG.lane.bill.model; a bill from another
     session (2027R, 2026F, 2025R) gets the same shape here, from its ArkLeg record and nothing else: its number, chamber,
     title, sponsor, filing day, where it stands, its versions and amendments. The path is the stages the record dates
     (the college desk's stage history for the 2025 regular session, by day); with none, Filed on its filing day and, for
     a bill that became an Act, every stop to the Act (a bill becomes an Act only by passing both chambers and going to
     the Governor) with no date on the stops the record does not date. The record carries no roll calls for these
     sessions, so no stop shows a tally. A bill that died or stopped keeps the stops it has not reached open, and its
     status line says where it ended in the record's own words. Nothing ahead is dated and no vote is made up. */
  const COL_STAGE = { committee: "committee_A", first: "passed_A", committee2: "committee_Z", second: "passed_Z", governor: "to_governor", act: "enacted" };
  B.journey = (b) => {
    const src = ids(b.src), out = [];
    const a = b.chamber === "S" ? "S" : "H", z = a === "H" ? "S" : "H";
    /* the college desk's stage history (window.__COLLEGE__, the 2025 regular session): each stage the record reached, by day */
    const C = SG.lane && SG.lane.college;
    const cs = (C && typeof C.stages === "function" ? db(() => C.stages(b.key), null) : null) || {};
    const fd = (cs.filed && cs.filed.d) || b.filed;
    if (fd) out.push({ stage: "filed", at: noon(fd), label: "Filed", src: cs.filed ? ids(cs.filed.src, src) : src, day: true });
    const dated = Object.keys(COL_STAGE).filter((k) => cs[k] && cs[k].d);
    if (dated.length) {
      for (const k of dated) {
        const stage = COL_STAGE[k].replace("_A", `_${a}`).replace("_Z", `_${z}`);
        out.push({ stage, at: noon(cs[k].d), label: k === "act" ? cs[k].text || B.stage(b).text : "", src: ids(cs[k].src, src), day: true });
      }
      return out;
    }
    const st = B.stage(b);
    if (st.state === "law" && !b.resolution) {
      for (const stage of [`committee_${a}`, `passed_${a}`, `committee_${z}`, `passed_${z}`, "to_governor"]) out.push({ stage, at: null, label: "", src, derived: true });
      out.push({ stage: "enacted", at: b.last_at || null, label: st.text, src, day: true });
    }
    return out;
  };
  B.pageModel = (b) => {
    if (!b || !BL()) return null;
    if (b.session === B.CORE_SESSION) return B.model(b);
    const ref = B.ref(b), src = ids(b.src), st = B.stage(b), s = B.session(b.session);
    const PN = SG.people && typeof SG.people.find === "function" ? SG.people : null;
    const p = b.sponsor && PN ? db(() => PN.find(b.sponsor), null) : null;
    const tm = B.hasText(b) ? B.textModel(b) : null;
    const bill = {
      ref, key: b.key, label: b.key, name: b.id, id_label: b.id, session: b.session, src: b.src, route: B.route(b),
      chamber: b.chamber === "S" ? "S" : "H", chamber_name: B.chamber(b), kind_word: B.kind(b).toLowerCase(),
      session_words: B.sessionWords(s, b.session), title_plain: B.title(b) || "", sponsor: b.sponsor || "",
      lead_sponsor: p && p.slug ? { ...p, src } : null, other_primary_sponsors: [], sponsors: [],
      filed: b.filed, last_at: b.last_at || null, stage: st, official_pdf: b.pdf || b.official_pdf_url || "", version_count: b.versions || 0,
      amendment_count: b.amendments || 0, amendments: [], versions: tm ? tm.bill.versions : [], votes: [], live: null,
      ...(Array.isArray(b.code_citations) ? { code_citations: b.code_citations } : {}),
      fiscal_impacts: db(() => SG.db.fiscalImpacts(b), []) || [], committee_actions: [],
    };
    const steps = B.journey(b);
    /* History names each dated stage as the path does ("House committee", "Passed Senate", "Act 14") */
    const ch = (c) => (c === "S" ? "Senate" : "House");
    const name = (x) => (x.label ? x.label : x.stage === "to_governor" ? "To the Governor"
      : /^committee_/.test(x.stage) ? `${ch(x.stage.slice(-1))} committee` : /^passed_/.test(x.stage) ? `Passed ${ch(x.stage.slice(-1))}` : x.stage);
    const items = steps.filter((x) => x.at).map((x) => ({ type: "step", kind: "step", ref: `${b.key}:${x.stage}`, at: x.at, title: name(x), step: x, src: x.src, day: true }));
    const thread = { items, steps, days: [], head: { text: st.text, src: st.src }, next: null };
    const m = { id: b.key, cat: b, bill, thread, steps, votes: [], chamber: null, count: null, nick: null, started: false };
    m.head = db(() => BL().head(m), { kind: "status", text: st.text, src: st.src, at: null });
    return m;
  };

  /* ---------- your status (the bill lane's own store and words) ---------- */
  B.STATUSES = ["New", "Reviewing", "Tracking", "Not relevant"];
  B.status = (b) => {
    const m = B.model(b);
    if (m && BL()) return db(() => BL().status(m).status, "New");
    const s = (db(() => SG.store.get("bill_status", {}), {}) || {})[B.ref(b)];
    return s && B.STATUSES.includes(s.status) ? s.status : "New";
  };
  B.setStatus = (b, s) => {
    if (!B.canWrite()) return;
    if (BL()) BL().setStatus(B.ref(b), s);
    if (s === "Not relevant") {
      const nowIso = new Date(Math.max(SG.clock ? SG.clock.now() : 0, Date.now())).toISOString();
      if (SG.store && SG.store.dismissedBills) SG.store.dismissedBills.set(B.ref(b), { dismissed_at: nowIso });
    } else if (s && B.STATUSES.includes(s)) {
      if (SG.store && SG.store.dismissedBills) SG.store.dismissedBills.clear(B.ref(b));
      if (tsGet(b).dismissed) tsSet(b, { dismissed: null });
    }
    SG.emit && SG.emit("bills:review", { ref: B.ref(b) });
  };

  /* ---------- priority: Top, High or Watch, the organization's own ranking of a bill (bill_priority, saved to the
     workspace with the bill's position by core/workspace.js). Unset is "" and sorts after Watch. ---------- */
  B.PRIORITIES = [{ value: "top", label: "Top" }, { value: "high", label: "High" }, { value: "watch", label: "Watch" }];
  B.PRI_RANK = { top: 1, high: 2, watch: 3 };
  const priRef = (b) => (typeof b === "string" ? (/^bill:/.test(b) ? b : `bill:${b}`) : b && b.key ? B.ref(b) : "");
  B.priority = (b) => { const v = (db(() => SG.store.get("bill_priority", {}), {}) || {})[priRef(b)]; return B.PRI_RANK[v] ? v : ""; };
  B.priorityRank = (b) => B.PRI_RANK[B.priority(b)] || 4;
  B.priorityLabel = (v) => { const x = B.PRIORITIES.find((p) => p.value === v); return x ? x.label : ""; };
  /* a viewer in an organization reads the review, status, priority, marks and lists and changes none of them */
  B.canWrite = () => { const w = SG.workspace; try { return !(w && w.isOrg() && !w.canWrite()); } catch (e) { return true; } };
  /* W106M: marking up a bill (your position, note, marked lines, Refer suggestions) is open to an editor, an admin and
     a team leader (workspace canMarkup), never a viewer; status, tracking and lists stay with canWrite */
  B.canMark = () => { if (B.canWrite()) return true; const w = SG.workspace; try { return !!(w && w.isOrg() && typeof w.canMarkup === "function" && w.canMarkup()); } catch (e) { return false; } };
  /* W106O: priority is an editor's and an admin's, and a team leader's once the service says it takes theirs (GET /me
     can_priority, core/workspace.js); until then a team leader reads it */
  B.canPriority = () => { if (B.canWrite()) return true; const w = SG.workspace; try { return !!(w && w.isOrg() && typeof w.canPriority === "function" && w.canPriority()); } catch (e) { return false; } };
  /* a position saves where the reader's role can keep it: anywhere for an editor or an admin, on the desk's bills (their
     review, components/review-desk.js) for a team leader */
  B.canPosition = (b) => B.canWrite() || (B.canMark() && !!b && B.onDesk(b));
  B.setPriority = (b, v) => {
    const ref = priRef(b);
    if (!ref || !B.canPriority()) return;
    const all = { ...(db(() => SG.store.get("bill_priority", {}), {}) || {}) };
    if (B.PRI_RANK[v]) all[ref] = v; else delete all[ref];
    SG.store.set("bill_priority", all);
    SG.emit && SG.emit("bills:review", { ref, what: "priority" });
    /* W105B: a Top or High priority tracks the bill for you */
    if ((v === "top" || v === "high") && typeof b === "object" && b && b.key) autoTrack(b);
  };
  (function (P) {
    if (!P["setting:bill-priority"]) P["setting:bill-priority"] = { kind: "setting", title: "Your organization's priority for this bill", note: "Not a record. The bill is real; Top, High or Watch is your organization's own ranking." };
  })(SG.prov || (window.__PROV__ = window.__PROV__ || {}));

  /* ---------- the review desk ----------
     A signed-in member of an organization: the organization's live desk (SG.lane.desk, components/review-desk.js) for
     the bills in the desk's session. Signed out: the fictional desk in __BILLS__.desk, marked Demo. */
  B.ACTIONS = ["No action", "Support", "Oppose", "Neutral", "Refer", "Monitor", "Amend"];
  B.KINDS = [{ value: "comment", label: "For comment" }, { value: "information", label: "For information" }];
  const DK = () => (SG.lane && SG.lane.desk) || null;
  B.live = () => { const k = DK(); return !!(k && k.live && k.live()); };
  /* a bill the live desk reviews: one in the desk's session */
  B.onDesk = (b) => { const k = DK(); return !!(k && k.covers && k.covers(b)); };
  B.sections = () => (B.live() ? DK().sections().map((x) => x.name) : (D().desk && D().desk.sections) || []);
  B.deskSrc = () => (B.live() ? [DK().SRC] : ids((D().desk || {}).src));
  B.mate = (id) => {
    if (B.live()) { const n = DK().name(id); return n ? { id, name: n } : null; }
    return TM() ? db(() => TM().mate(id), null) : null;
  };
  B.me = () => {
    if (B.live()) { const m = DK().me(); return { id: m.userId, name: m.name }; }
    return TM() ? db(() => TM().me(), null) : null;
  };
  /* who reads which bill numbers, by the number's last digit (earlier bill desk's assignment) */
  B.digits = (id) => (B.live() ? DK().digitsOf(id) : ((D().desk || {}).digits || {})[id] || []);
  B.assignee = (b) => {
    const d = b.number % 10;
    if (B.live()) {
      if (!B.onDesk(b)) return null;
      const r = DK().reviewer(d);
      return { id: r ? r.userId : null, digit: d, mate: r ? { id: r.userId, name: r.name } : null, src: B.deskSrc() };
    }
    const e = Object.entries((D().desk || {}).digits || {}).find(([, ds]) => ds.includes(d));
    return e ? { id: e[0], digit: d, mate: B.mate(e[0]), src: ids(e[0], B.deskSrc()) } : null;
  };
  B.onMine = (b) => { const a = B.assignee(b), me = B.me(); return !!(a && a.id && me && a.id === me.id); };
  const mineAll = () => { const v = db(() => SG.store.get("bill_review", {}), {}); return v && typeof v === "object" ? v : {}; };
  /* the live desk names a call as the server does; "No action" is a reviewed bill with no recommendation */
  const REC = { "No action": "none", Support: "support", Oppose: "oppose", Neutral: "neutral", Refer: "refer", Monitor: "monitor", Amend: "amend" };
  const ACT = { support: "Support", oppose: "Oppose", neutral: "Neutral", refer: "Refer", monitor: "Monitor", amend: "Amend" };
  const fromDesk = (r, lines) => {
    if (!r) return lines.length ? { action: null, sections: [], kind: "comment", note: "", discuss: false, lines } : null;
    return {
      action: r.recommendation === "none" ? (r.status === "reviewed" ? "No action" : null) : ACT[r.recommendation] || null,
      sections: (r.sections || []).map((id) => DK().sectionName(id)).filter(Boolean), kind: r.referKind || "comment",
      note: r.note || "", discuss: r.status === "needs_discussion", lines, at: r.at, by: r.by && r.by.userId,
    };
  };
  /* a server review in the app's shape, for the weekly report's per-reviewer cells */
  B.deskReview = (r) => fromDesk(r, []);
  B.mine = (b) => (B.onDesk(b) ? fromDesk(DK().mine(b.key), (mineAll()[B.ref(b)] || {}).lines || []) : mineAll()[B.ref(b)] || null);
  /* a desk bill: marked lines stay on this device, the rest saves to the organization's desk (one save per pause) */
  const setDesk = (b, patch) => {
    const all = mineAll(), ref = B.ref(b);
    if ("lines" in patch) {
      const ls = [...new Set(patch.lines || [])];
      if (ls.length) all[ref] = { lines: ls }; else delete all[ref];
      SG.store.set("bill_review", all);
    }
    const keys = Object.keys(patch).filter((x) => x !== "lines");
    if (keys.length) {
      const r = { action: null, sections: [], kind: "comment", note: "", discuss: false, ...(B.mine(b) || {}), ...patch };
      const body = { status: r.discuss ? "needs_discussion" : r.action ? "reviewed" : String(r.note || "").trim() || (r.sections || []).length ? "screened" : "unread" };
      if ("action" in patch || "discuss" in patch) body.recommendation = r.action ? REC[r.action] : "none";
      if ("note" in patch) body.note = String(r.note || "").slice(0, 2000);
      if ("sections" in patch) body.sections = [...new Set(r.sections || [])].map((n) => (DK().sections().find((x) => x.name === n) || {}).id).filter(Boolean);
      if ("kind" in patch) body.referKind = r.kind === "information" ? "information" : "comment";
      DK().saveReview(b.key, body);
    }
    SG.emit && SG.emit("bills:review", { ref });
    return B.mine(b);
  };
  B.setMine = (b, patch) => {
    if (!B.canMark()) return B.mine(b);
    const out = B.onDesk(b) ? setDesk(b, patch) : setLocal(b, patch);
    /* W105B: a position or a note tracks the bill for you */
    if (patch && (B.STANCES.includes(patch.action) || ("note" in patch && String(patch.note || "").trim()))) autoTrack(b);
    return out;
  };
  const setLocal = (b, patch) => {
    const all = mineAll(), ref = B.ref(b);
    const r = { action: null, sections: [], kind: "comment", note: "", discuss: false, lines: [], ...(all[ref] || {}), ...patch };
    r.sections = [...new Set(r.sections || [])];
    r.lines = [...new Set(r.lines || [])];
    r.at = new Date(SG.clock.now()).toISOString();
    if (!r.action && !r.sections.length && !String(r.note || "").trim() && !r.discuss && !r.lines.length) delete all[ref];
    else all[ref] = r;
    SG.store.set("bill_review", all);
    SG.emit && SG.emit("bills:review", { ref });
    return all[ref] || null;
  };
  /* teammates' reviews the clock has reached, newest first */
  B.others = (b) => (B.onDesk(b)
    ? DK().others(b.key).map((r) => ({ ...fromDesk(r, []), by: r.userId, mate: { id: r.userId, name: (r.by && r.by.name) || DK().name(r.userId) || "A member" }, src: B.deskSrc() }))
    : ((D().desk || {}).reviews || []).filter((r) => r.bill === b.key && past(r.at))
    .sort((x, y) => SG.time.ms(y.at) - SG.time.ms(x.at))
    .map((r) => ({ ...r, mate: B.mate(r.by), src: ids(r.src, r.by) })));
  /* the review that speaks for the bill: yours when you have made one, else the latest teammate's */
  B.review = (b) => {
    const m = B.mine(b);
    if (m && (m.action || m.discuss)) return { r: m, who: "you", src: B.onDesk(b) ? B.deskSrc() : ["setting:bill-review"], demo: false };
    const o = B.others(b)[0];
    return o ? { r: o, who: o.mate ? o.mate.name : "", src: o.src, demo: !B.onDesk(b) } : null;
  };
  B.reviewState = (b) => {
    const v = B.review(b);
    if (!v) return "Needs review";
    if (v.r.discuss) return "Needs discussion";
    return v.r.action ? "Reviewed" : "Needs review";
  };
  const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0] || "");
  B.actionText = (r) => {
    if (!r || !r.action) return r && r.discuss ? "Needs discussion" : "";
    if (r.action === "Refer") {
      const to = andList(r.sections || []);
      if (!to) return "Refer";
      return r.kind === "information" ? `For information to ${to}` : `Refer to ${to} for comment`;
    }
    return r.action;
  };


  /* ---------- the unified state model (W105B) ----------
     Five ideas, each set in one place, read from what the reader already keeps. Nothing here rewrites a stored follow,
     watch list, status, position, priority, basis or note; the model's own marks live in bill_track_state, kept apart.
       Tracked   derived: on 1 or more watch lists, or tracked by you (a follow, a Tracking or Reviewing status, a
                 position, a Top or High priority, or work on it such as a note), unless the bill is dismissed
       Status    derived from the work: To review, In review, Decided. A tap overrides it; Auto clears the override
       Position  one of five stances. A stored Refer or No action reads as no stance and stays as it is
       Priority  Top, High or Watch (bill_priority, unchanged)
       Alerts    derived from Tracked and Priority: Right away for Top and High, else Daily digest; Muted is one tap
     Dismiss is the stored "Not relevant" status. The status record it replaced is kept, and Restore puts it back. */
  B.STANCES = ["Support", "Oppose", "Neutral", "Monitor", "Amend"];
  B.REVIEW_STEPS = ["To review", "In review", "Decided"];
  const tsKey = () => { let org = ""; try { org = (SG.account && SG.account.org) || ""; } catch (e) { org = ""; } return org ? `bill_track_state:${org}` : "bill_track_state"; };
  const tsAll = () => { const v = db(() => SG.store.get(tsKey(), {}), {}); return v && typeof v === "object" ? v : {}; };
  const tsGet = (b) => tsAll()[B.ref(b)] || {};
  const tsSet = (b, patch) => {
    const all = { ...tsAll() }, ref = B.ref(b), r = { ...(all[ref] || {}), ...patch };
    Object.keys(r).forEach((k) => { if (r[k] == null || r[k] === false) delete r[k]; });
    if (Object.keys(r).length) all[ref] = r; else delete all[ref];
    SG.store.set(tsKey(), all);
    SG.emit && SG.emit("bills:review", { ref, what: "track" });
  };
  const statusRec = (b) => { const v = db(() => SG.store.get("bill_status", {}), {}) || {}; return v[B.ref(b)] || null; };
  const CL = () => { const c = SG.lane && SG.lane.college; try { return c && (!c.ready || c.ready()) ? c : null; } catch (e) { return null; } };
  B.stanceOf = (r) => (r && B.STANCES.includes(r.action) ? r.action : "");
  B.stance = (b) => B.stanceOf(B.mine(b));
  /* the organization's decided position on a live desk bill, as a stance word ("" when none) */
  B.deskStance = (b) => {
    if (!B.onDesk(b) || !DK() || typeof DK().position !== "function") return "";
    const p = db(() => DK().position(b.key), null);
    return p && p.position ? ACT[p.position] || "" : "";
  };
  B.listsOf = (b) => { const c = CL(); return c && c.listsOf && b ? db(() => c.listsOf(b.key), []) || [] : []; };

  /* W109-B: Auto-resurface dismissed bills when an amendment is filed after dismissed_at.
     Supports timestamped ISO strings and YYYY-MM-DD dates (compared in Arkansas Central date when date-only). */
  const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const parseAmendStamp = (raw) => {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return { raw: new Date(raw).toISOString(), ms: raw, dateOnly: false, ymd: SG.time.ymd(raw) };
    const s = String(raw).trim();
    if (!s) return null;
    if (DATE_ONLY_RE.test(s)) {
      const ms = Date.parse(`${s}T12:00:00-05:00`);
      return Number.isFinite(ms) ? { raw: s, ms, dateOnly: true, ymd: s } : null;
    }
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? { raw: s, ms, dateOnly: false, ymd: SG.time.ymd(ms) } : null;
  };
  const amendStampsOf = (b) => {
    if (!b) return [];
    const stamps = [];
    const add = (v) => { const p = parseAmendStamp(v); if (p) stamps.push(p); };
    add(b.latest_amendment_at);
    add(b.last_amendment_at);
    add(b.amendment_filed_at);
    const pushArr = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const a of arr) {
        if (!a || typeof a !== "object") continue;
        add(a.filed_at || a.created_at || a.at || a.filed_date || a.date || a.d);
      }
    };
    pushArr(b.amendments);
    pushArr(b.amendment_list);
    if (b.session === B.CORE_SESSION) {
      const m = B.model(b);
      if (m && m.bill) pushArr(m.bill.amendments);
    }
    const co = CO();
    const found = co.found || {};
    if (Array.isArray(co.amendments) && b.key) {
      for (const row of co.amendments) {
        if (!Array.isArray(row) || row[0] !== b.key) continue;
        const des = row[1], d = row[2], meta = row[4];
        const exact = (meta && (meta.filed_at || meta.at)) || found[`${b.key}|${des}`];
        add(exact || d);
      }
    }
    return stamps;
  };
  B.latestAmendment = (b) => {
    const stamps = amendStampsOf(b);
    if (!stamps.length) return null;
    stamps.sort((x, y) => y.ms - x.ms);
    return stamps[0];
  };
  const isAmendAfterDismiss = (amend, dismissedAt) => {
    if (!amend || !dismissedAt) return false;
    const dMs = Date.parse(dismissedAt);
    if (!Number.isFinite(dMs)) return false;
    if (amend.dateOnly) return amend.ymd > SG.time.ymd(dMs);
    return amend.ms > dMs;
  };
  B.dismissInfo = (b) => {
    if (!b) return { rawDismissed: false, dismissed: false, resurfaced: false, dismissedAt: null, amendmentAt: null };
    const ref = B.ref(b);
    const dbRec = SG.store && SG.store.dismissedBills ? SG.store.dismissedBills.get(ref) : null;
    const tsD = tsGet(b).dismissed;
    const stRec = statusRec(b);
    const stNotRel = B.status(b) === "Not relevant";
    const rawDismissed = !!(dbRec || stNotRel || tsD);
    if (!rawDismissed) return { rawDismissed: false, dismissed: false, resurfaced: false, dismissedAt: null, amendmentAt: null };
    const dismissedAt = (dbRec && dbRec.dismissed_at)
      || (tsD && typeof tsD === "object" && tsD.dismissed_at)
      || (stNotRel && stRec && stRec.at)
      || null;
    const latest = dismissedAt ? B.latestAmendment(b) : null;
    const resurfaced = !!(latest && isAmendAfterDismiss(latest, dismissedAt));
    return { rawDismissed: true, dismissed: !resurfaced, resurfaced, dismissedAt, amendmentAt: resurfaced ? latest.raw : null };
  };
  B.dismissed = (b) => B.dismissInfo(b).dismissed;
  B.resurfaced = (b) => B.dismissInfo(b).resurfaced;
  /* the work done on a bill short of a position: a note, Needs discussion, marked lines, sections, a stored Refer or No action */
  B.worked = (b) => {
    const r = B.mine(b) || {};
    return !!(String(r.note || "").trim() || r.discuss || (r.lines || []).length || (r.sections || []).length || r.action === "Refer" || r.action === "No action");
  };
  B.trackedByMe = (b) => {
    if (!b) return false;
    if (B.tags(b).follow) return true;
    if (tsGet(b).untracked) return false;
    const st = B.status(b), r = B.mine(b) || {};
    return st === "Tracking" || st === "Reviewing" || !!B.stanceOf(r) || B.priorityRank(b) <= 2 || B.worked(b);
  };
  /* tracked: a bill, or a key ("2025R:SB124", "bill:HB1001"); a key with no record counts its lists and its follow */
  B.isTracked = (x) => {
    const b = x && typeof x === "object" ? x : B.get(x);
    if (!b) {
      const c = CL(), k = String(x || "").replace(/^bill:/, "");
      if (!k) return false;
      const lvl = db(() => SG.db.followLevel(`bill:${k}`), null);
      return !!((c && c.listsOf && (db(() => c.listsOf(k), []) || []).length) || lvl === "All" || lvl === "Major");
    }
    if (B.dismissed(b)) return false;
    return B.listsOf(b).length > 0 || B.trackedByMe(b);
  };
  B.reviewAuto = (b) => {
    if (!b || B.dismissed(b)) return "";
    if (B.stance(b) || B.deskStance(b)) return "Decided";
    if (B.worked(b) || B.status(b) === "Reviewing") return "In review";
    return B.isTracked(b) ? "To review" : "";
  };
  B.reviewOver = (b) => { const o = tsGet(b).step; return B.REVIEW_STEPS.includes(o) ? o : ""; };
  B.reviewStep = (b) => (!b || B.dismissed(b) ? "" : B.reviewOver(b) || B.reviewAuto(b));
  B.setReviewStep = (b, v) => {
    if (!B.canWrite()) return;
    tsSet(b, { step: B.REVIEW_STEPS.includes(v) && v !== B.reviewAuto(b) ? v : null });
  };
  B.muted = (b) => !!tsGet(b).muted;
  B.alertMode = (b) => (!B.isTracked(b) ? "" : B.muted(b) ? "Muted" : B.priorityRank(b) <= 2 ? "Right away" : "Daily digest");
  /* W106K-A: a bill's mute follows the reader to the platform (PUT or DELETE /org/alert-mutes/{session:bill}), so the
     evening digest and the watch-list mail skip it too. The tap lands at once on this device; a 404 (the route not
     deployed yet) or no connection keeps the device copy quietly, and a refusal (the mute cap) puts it back and says so */
  const P = () => (SG.platform && SG.platform.signedIn && SG.platform.signedIn() ? SG.platform : null);
  const mutePath = (b) => `/org/alert-mutes/${encodeURIComponent(b.key)}`;
  B.setMuted = (b, on) => {
    if (!B.canWrite()) return;
    tsSet(b, { muted: on ? true : null });
    const p = P();
    if (!p) return;
    (on ? p.put(mutePath(b), {}, { timeout: 8000 }) : p.del(mutePath(b), { timeout: 8000 })).then((r) => {
      if (!r || r.ok || r.status === 404 || r.status === 0 || r.status === 401 || r.error === "feature_not_entitled") return;
      tsSet(b, { muted: on ? null : true });
      if (ui.toast) ui.toast(r.body && r.body.detail && r.body.detail.message ? r.body.detail.message : on ? "The mute did not save. Try again." : "Alerts did not turn back on. Try again.");
    });
  };
  /* the platform's own list of the reader's muted bills, read once a session: a bill muted on another device reads Muted
     here too (GET /org/alert-mutes; a 404 or no answer changes nothing) */
  let mutesRead = false;
  B.loadMutes = () => {
    const p = P();
    if (!p || mutesRead) return Promise.resolve(false);
    mutesRead = true;
    return p.get("/org/alert-mutes", { timeout: 8000 }).then((r) => {
      const keys = r && r.ok && r.body ? (Array.isArray(r.body) ? r.body : r.body.muted || r.body.items || []) : null;
      if (!Array.isArray(keys)) return false;
      const on = new Set(keys.map((k) => String(typeof k === "object" && k ? k.bill_ref || k.bill_key || "" : k).replace(/^bill:/i, "").toUpperCase()).filter(Boolean));
      const all = { ...tsAll() };
      let changed = false;
      for (const k of on) { const ref = `bill:${k}`; if (!(all[ref] && all[ref].muted)) { all[ref] = { ...(all[ref] || {}), muted: true }; changed = true; } }
      if (changed) { SG.store.set(tsKey(), all); SG.emit && SG.emit("bills:review", { what: "track" }); }
      return changed;
    }, () => false);
  };
  /* the follow switch on its own, with no status write (tagging no longer moves a status) */
  const setFollow = (b, on) => {
    const t = B.tags(b);
    if (t.follow === on) return;
    if (t.own) {
      setOwn(b, { watch: on });
      if (!on && db(() => SG.db.followLevel(t.ref), null)) db(() => SG.db.follow(t.ref, null), null);
    } else db(() => SG.db.follow(t.ref, on ? "All" : "Off"), null);
  };
  B.track = (b) => {
    if (!b || !B.canWrite()) return;
    if (tsGet(b).untracked) tsSet(b, { untracked: null });
    setFollow(b, true);
  };
  /* Just me off: the follow goes and the other personal sources stop counting; a watch list keeps the bill tracked */
  B.untrack = (b) => {
    if (!b || !B.canWrite()) return;
    setFollow(b, false);
    tsSet(b, { untracked: true });
  };
  B.setTracked = (b, on) => (on ? B.track(b) : B.untrack(b));
  const autoTrack = (b) => { if (b && b.key && B.canWrite() && (!B.tags(b).follow || tsGet(b).untracked)) B.track(b); };
  B.dismiss = (b, o = {}) => {
    if (!b || !B.canWrite() || B.dismissed(b)) return;
    const ref = B.ref(b);
    const nowMs = Math.max(SG.clock ? SG.clock.now() : 0, Date.now());
    const dismissedAt = o && o.at ? new Date(o.at).toISOString() : new Date(nowMs).toISOString();
    const curRec = statusRec(b);
    const prior = (curRec && curRec.status !== "Not relevant") ? curRec
      : (tsGet(b).dismissed && typeof tsGet(b).dismissed === "object" && tsGet(b).dismissed.prev)
      || (SG.store && SG.store.dismissedBills && SG.store.dismissedBills.get(ref)?.prev)
      || null;
    if (SG.store && SG.store.dismissedBills) SG.store.dismissedBills.set(ref, { dismissed_at: dismissedAt, prev: prior });
    tsSet(b, { dismissed: { prev: prior, dismissed_at: dismissedAt } });
    const all = { ...(db(() => SG.store.get("bill_status", {}), {}) || {}) };
    all[ref] = { status: "Not relevant", at: dismissedAt };
    SG.store.set("bill_status", all);
    SG.emit && SG.emit("bills:review", { ref, what: "status" });
  };
  B.restore = (b) => {
    const info = B.dismissInfo(b);
    if (!b || !B.canWrite() || !info.rawDismissed) return;
    const d = tsGet(b).dismissed, ref = B.ref(b);
    const dbRec = SG.store && SG.store.dismissedBills ? SG.store.dismissedBills.get(ref) : null;
    const prev = (d && typeof d === "object" && d.prev) || (dbRec && dbRec.prev) || null;
    const all = { ...(db(() => SG.store.get("bill_status", {}), {}) || {}) };
    if (prev && prev.status !== "Not relevant") all[ref] = prev;
    else if (d || dbRec) delete all[ref];
    else all[ref] = { status: "New", at: new Date(SG.clock.now()).toISOString() };
    SG.store.set("bill_status", all);
    if (SG.store && SG.store.dismissedBills) SG.store.dismissedBills.clear(ref);
    tsSet(b, { dismissed: null });
  };
  /* the one state, read once for a surface */
  B.trackState = (b) => {
    const tracked = B.isTracked(b), lists = B.listsOf(b), info = B.dismissInfo(b);
    return { tracked, me: B.trackedByMe(b), lists, dismissed: info.dismissed, resurfaced: info.resurfaced, step: B.reviewStep(b), auto: B.reviewAuto(b), over: B.reviewOver(b),
      stance: B.stance(b), priority: B.priority(b), alerts: B.alertMode(b), muted: B.muted(b) };
  };
  (function (P) {
    if (!P["setting:bill-track"]) P["setting:bill-track"] = { kind: "setting", title: "Your tracked bills", note: "Not a record. Tracked follows your watch lists, the bills you track and the work you do on them." };
  })(SG.prov || (window.__PROV__ = window.__PROV__ || {}));
  /* a marked line of the text ("2-14": page 2, line 14), kept with your review */
  B.lineOn = (b, at) => ((B.mine(b) || {}).lines || []).includes(at);
  B.markLine = (b, at) => {
    const r = B.mine(b) || {}, s = new Set(r.lines || []);
    if (s.has(at)) s.delete(at); else s.add(at);
    const pn = (x) => x.split("-").map(Number);
    return B.setMine(b, { lines: [...s].sort((x, y) => pn(x)[0] - pn(y)[0] || pn(x)[1] - pn(y)[1]) });
  };

  /* the review and status controls inside root: a tap saves and repaints (focus returns to the same control); typing
     in the note saves as you type and only rewrites the one summary line, so the text area keeps its caret */
  /* o.markup(el, want): the caller's own Done marking up (the reader's, which closes back to the watch list); true when it took it */
  B.bind = (root, b, repaint, o = {}) => {
    const onClick = (e) => {
      const retry = e.target && e.target.closest ? e.target.closest('[data-desk-act="retry"]') : null;
      if (retry && root.contains(retry) && DK()) { e.preventDefault(); DK().retry(retry.getAttribute("data-val")); return; }
      const el = e.target && e.target.closest ? e.target.closest("[data-bills-act]") : null;
      if (!el || !root.contains(el)) return;
      e.preventDefault();
      const act = el.getAttribute("data-bills-act"), val = el.getAttribute("data-val");
      const r = B.mine(b) || {};
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return;
      if (act === "status") B.setStatus(b, val);
      else if (act === "action") B.setMine(b, { action: r.action === val ? null : val });
      else if (act === "priority") B.setPriority(b, B.priority(b) === val ? "" : val);
      else if (act === "section") {
        /* W105B: Refer is routing, not a stance: sections never set the position */
        const s = new Set(r.sections || []);
        if (s.has(val)) s.delete(val); else s.add(val);
        B.setMine(b, { sections: [...s] });
      } else if (act === "deskSection") {
        const name = (DK() && (DK().sections().find((x) => x.id === val) || {}).name) || val;
        const s = new Set(r.sections || []);
        if (s.has(name)) s.delete(name); else s.add(name);
        B.setMine(b, { sections: [...s] });
      } else if (act === "track") B.track(b);
      else if (act === "untrack") B.untrack(b);
      else if (act === "dismiss") B.dismiss(b);
      else if (act === "restore") B.restore(b);
      else if (act === "mute") B.setMuted(b, !B.muted(b));
      else if (act === "step") B.setReviewStep(b, val);
      else if (act === "auto") B.setReviewStep(b, "");
      else if (act === "orgpos" || act === "orgsec") B.deskPick(b, root, act, val).then(callDone);
      else if (act === "markup") {
        /* drawn at once (the desk puts the new state before it asks); a refusal puts it back and says so */
        const m = B.markupState(b), want = !(m && m.done);
        if (typeof o.markup === "function" && o.markup(el, want)) return;
        B.setMarkupDone(b, want).then((x) => {
          if (x && !x.ok && ui.toast) ui.toast(want ? "Done marking up did not save. Try again." : "Reopening did not save. Try again.", { from: el.isConnected ? el : null });
          if (root.isConnected) repaint();
        });
      }
      else if (act === "kind") B.setMine(b, { kind: val });
      else if (act === "follow") B.toggleFollow(b);
      else if (act === "line") B.markLine(b, val);
      else return;
      repaint();
      const again = root.querySelector(`[data-bills-act="${act}"][data-val="${CSS.escape(val || "")}"]`) ||
        (act === "track" || act === "untrack" || act === "dismiss" || act === "restore" ? root.querySelector('[data-bills-act="dismiss"], [data-bills-act="restore"], [data-bills-act="track"]') : null);
      if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
    };
    /* the organization's call: a basis saves after a pause in typing; the other controls on change */
    let basisT = null;
    const typing = () => { const a = document.activeElement; return !!(a && root.contains(a) && (a.tagName === "TEXTAREA" || a.hasAttribute("data-desk-basis"))); };
    const callDone = (r) => { if (r && r.ok && root.isConnected && !typing()) repaint(); };
    const onInput = (e) => {
      const t = e.target;
      if (t && t.hasAttribute && t.hasAttribute("data-desk-basis") && root.contains(t)) {
        clearTimeout(basisT);
        basisT = setTimeout(() => B.deskCall(b, root, "basis").then(callDone), 900);
        return;
      }
      if (!t || !t.hasAttribute || !t.hasAttribute("data-bills-note") || !root.contains(t)) return;
      const r = B.setMine(b, { note: t.value });
      const s = root.querySelector("[data-bills-sum]");
      const sum = B.actionText(r || {});
      if (s) s.textContent = sum ? `Your call: ${sum}` : "No call yet";
    };
    /* the quiet controls (a native picker, a check row) save on change; focus returns to the same control */
    const onChange = (e) => {
      const t = e.target;
      const call = t && t.getAttribute && root.contains(t) ? t.getAttribute("data-desk-set") : null;
      if (call) {
        const id = t.id;
        B.deskCall(b, root, call).then((r) => {
          if (!root.isConnected || typing()) return;
          if (r && r.ok) repaint(); else if (call === "position") repaint();
          const again = id ? root.querySelector(`#${CSS.escape(id)}`) : null;
          if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
        });
        return;
      }
      const set = t && t.getAttribute && root.contains(t) ? t.getAttribute("data-bills-set") : null;
      if (!set) return;
      const r = B.mine(b) || {};
      if (set === "status") B.setStatus(b, t.value);
      else if (set === "priority") B.setPriority(b, t.value);
      else if (set === "action") B.setMine(b, { action: t.value || null });
      else if (set === "kind") B.setMine(b, { kind: t.value });
      else if (set === "section") {
        const s = new Set(r.sections || []);
        if (t.checked) s.add(t.value); else s.delete(t.value);
        B.setMine(b, { sections: [...s] });
      } else if (set === "noteVis") B.setMine(b, { noteVis: t.value === "organization" ? "organization" : "personal" });
      else if (set === "follow") B.setTracked(b, !!t.checked);
      else if (set === "step") B.setReviewStep(b, t.value);
      else return;
      const id = t.id;
      repaint();
      const again = id ? root.querySelector(`#${CSS.escape(id)}`) : null;
      if (again) { try { again.focus({ preventScroll: true }); } catch (x) { /* gone */ } }
    };
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    /* the basis box: leaving it saves at once */
    const onBlur = (e) => { if (e.target && e.target.hasAttribute && e.target.hasAttribute("data-desk-basis")) { clearTimeout(basisT); B.deskCall(b, root, "basis").then(callDone); } };
    root.addEventListener("focusout", onBlur);
    return () => { clearTimeout(basisT); root.removeEventListener("click", onClick); root.removeEventListener("input", onInput); root.removeEventListener("change", onChange); root.removeEventListener("focusout", onBlur); };
  };

  /* ---------- the AI analysis ---------- */
  B.analysis = (b) => (b && (D().analysis || {})[b.key]) || null;
  /* the version the analysis was written from, as the reader keys it ("filed") */
  B.anaVersion = (a, m) => {
    const vs = m && BL() ? db(() => BL().versions(m), []) : [];
    return vs.find((v) => +v.doc_id === +a.version) || null;
  };
  const citeLabel = (c) => (c.at === "title"
    ? "Title"
    : `${c.sec}, page ${String(c.at).split("-")[0]}, line ${String(c.at).split("-")[1]}`);

  /* ---------- weeks (Sunday to Saturday), for the weekly report ---------- */
  const addDays = (ymd, n) => { const t = new Date(`${ymd}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  B.weekOf = (ymd) => addDays(ymd, -new Date(`${ymd}T12:00:00Z`).getUTCDay());
  B.weeks = () => {
    const set = new Set(B.all().map((b) => B.weekOf(b.filed)));
    return [...set].sort().reverse().map((from) => ({ from, to: addDays(from, 6) }));
  };
  B.inWeek = (w) => B.all().filter((b) => b.filed >= w.from && b.filed <= w.to);
  B.order = (a, b) => (a.session === b.session ? 0 : a.session === B.CORE_SESSION ? -1 : 1) ||
    (a.chamber === b.chamber ? 0 : a.chamber === "H" ? -1 : 1) || (+a.resolution - +b.resolution) || a.type.localeCompare(b.type) || a.number - b.number;

  /* ---------- tags and Mine (the firm's own bills) ----------
     A public affairs firm's bills are the ones it watches, not a review desk's number range.
     Tags: the watchlist is Follow (SG.db.follow). Mine = on the watchlist, given a status, or given a call. */
  /* A replay-session bill tags through the app's own follows (they drive Today). A
     bill from another session keeps its tags in its own store ("bills_tags", on this device), because SG.db folds
     every bill ref onto the replay session (2026F:HB1001 would land on 2026S1:HB1001). */
  const ownTags = () => { const v = db(() => SG.store.get("bills_tags", {}), {}); return v && typeof v === "object" ? v : {}; };
  /* W57A: there are no client tags; a bill's lists are its watch lists (components/college.js), so clients is always empty */
  B.tags = (b) => {
    const m = B.model(b);
    if (!m) {
      const own = ownTags()[B.ref(b)] || {};
      /* the "..." menu follows through SG.db, which keeps another session's ref apart ("bill:2027R:SB2"): either one counts */
      const lvl = db(() => SG.db.followLevel(B.ref(b)), null);
      const on = !!own.watch || lvl === "All" || lvl === "Major";
      return { ref: B.ref(b), own: true, follow: on, level: on ? (lvl === "Major" ? "Major" : "All") : null, clients: [], src: ["setting:bill-tags"] };
    }
    const ref = m.bill.ref;
    const lvl = db(() => SG.db.followLevel(ref), null);
    return { ref, own: false, follow: lvl === "All" || lvl === "Major", level: lvl, clients: [], src: ids(ref, "demo:follows") };
  };
  const setOwn = (b, patch) => {
    const all = ownTags(), k = B.ref(b);
    const r = { watch: false, clients: [], ...(all[k] || {}), ...patch };
    if (!r.watch && !r.clients.length) delete all[k]; else all[k] = r;
    SG.store.set("bills_tags", all);
    SG.emit && SG.emit("bills:review", { ref: k });
  };
  /* a signed-in legislator (SG.member, when the account is a member's): the bills they sponsor are theirs too.
     The record names a sponsor as "First M. Last, Jr."; a match needs the same first and last name. */
  B.member = () => { try { return typeof SG.member === "function" ? SG.member() || null : null; } catch (e) { return null; } };
  const nameKey = (s) => {
    const w = String(s || "").toLowerCase().replace(/^(rep|sen|representative|senator)\.?\s+/, "").replace(/[^a-z\s'-]/g, " ")
      .split(/\s+/).filter((x) => x && x.length > 1 && !/^(jr|sr|ii|iii|iv)$/.test(x));
    return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}` : "";
  };
  const memberKeys = (m) => {
    if (!m) return [];
    const names = [m.name, m.display_name, m.full_name, m.sponsor_name, [m.first_name, m.last_name].filter(Boolean).join(" ")];
    return [...new Set(names.map(nameKey).filter(Boolean))];
  };
  B.sponsors = (b, m = B.member()) => {
    const keys = memberKeys(m), sp = b && B.sponsor(b);
    return !!(keys.length && sp && keys.includes(nameKey(sp.text)));
  };
  B.isMine = (b) => {
    const t = B.tags(b), st = B.status(b), r = B.mine(b);
    return t.follow || (st !== "New" && st !== "Not relevant") || !!(r && (r.action || r.discuss || (r.lines || []).length)) || B.sponsors(b);
  };
  B.toggleFollow = (b) => {
    const t = B.tags(b);
    if (t.own) {
      setOwn(b, { watch: !t.follow });
      /* turning it off clears a follow the "..." menu set too */
      if (t.follow && db(() => SG.db.followLevel(t.ref), null)) db(() => SG.db.follow(t.ref, null), null);
    } else db(() => SG.db.follow(t.ref, t.follow ? "Off" : "All"), null);
    if (!t.follow) B.tagged(b);
  };
  /* tagging a New bill moves it to Tracking (earlier bill desk's rule) */
  B.tagged = (b) => {
    const m = B.model(b);
    if (m && BL() && BL().tagged) { BL().tagged(m); return; }
    if (B.status(b) === "New") B.setStatus(b, "Tracking");
  };

  /* where a bill is on its path, for the stage meter: 1 Filed, 2 Committee, 3 Floor, 4 Other chamber, 5 Law */
  B.STEPS = ["Filed", "Committee", "Floor", "Other chamber", "Law"];
  B.step = (b) => {
    const st = B.stage(b), t = String(st.text || "");
    if (st.state === "law") return { n: 5, state: "law" };
    if (st.state === "dead") return { n: /committee/i.test(t) ? 2 : /withdrawn/i.test(t) ? 1 : 0, state: "dead" };
    const origin = B.chamber(b);
    const other = /House|Senate/.test(t) && !t.includes(origin);
    if (other) return { n: 4, state: "open" };
    if (/floor|passed/i.test(t)) return { n: 3, state: "open" };
    if (/committee/i.test(t)) return { n: 2, state: "open" };
    return { n: 1, state: "open" };
  };
  /* SG.ui.billsMeter(bill, {labels}): five ticks, filled to where it stands; law in yes green, died in no red */
  ui.billsMeter = (b, o = {}) => {
    const s = B.step(b), st = B.stage(b);
    const ticks = B.STEPS.map((name, i) => {
      const on = s.state === "dead" ? i < Math.max(s.n, 1) : i < s.n;
      const end = s.state === "dead" && i === Math.max(s.n, 1) - 1;
      return `<span class="bl-tick${on ? " bl-tick--on" : ""}${end ? " is-end" : ""}"${o.labels ? ` title="${esc(name)}"` : ""}></span>`;
    }).join("");
    const lab = o.labels ? `<span class="bl-meter-l" aria-hidden="true">${B.STEPS.map((n, i) => `<span${i < s.n ? ' class="bl-ml-on"' : ""}>${esc(n)}</span>`).join("")}</span>` : "";
    return `<span class="bl-meter bl-meter--${s.state}${o.labels ? " bl-meter--big" : ""}" role="img" aria-label="${esc(st.text)}"${tag(st.src)}><span class="bl-ticks">${ticks}</span>${lab}</span>`;
  };

  /* ---------- blocks ---------- */
  const fDay = (d) => SG.time.date(noon(d));
  const fShort = (d) => SG.time.date(noon(d)).replace(/^\w+, /, "");
  const chip = (text, src, o = {}) => ui.chip(text, { src, on: o.on, slate: o.slate });

  /* SG.ui.billsRow(bill, {filed, sel}): one bill in the Bills list as one dense line: number, title, where it stands as
     a meter and in words, the sponsor, and what it is to you (watchlist, your status, your call). On a wide
     screen a click selects it into the preview pane; on a phone the row opens the bill page. */
  const rowTitle = (b) => {
    const caption = SG.db.plainCaption(b);
    if (caption) return `<span class="bl-row-t bill-caption" title="${esc(b.title || "")}"${tag(b.src)}>${esc(caption)}</span>`;
    return `<span class="bl-row-t"${b.title ? " data-verbatim" : ""}${tag(b.src)}>${esc(B.title(b) || "No title on the record")}</span>`;
  };
  ui.billsRow = (b, o = {}) => {
    const st = B.stage(b), sp = B.sponsor(b), rv = B.review(b), mine = B.status(b), a = B.analysis(b), t = B.tags(b);
    const meta = [`<span class="bl-row-st bl-row-st--${esc(st.state)}"${tag(st.src)}>${esc(st.text)}</span>`];
    if (sp) meta.push(`<span${tag(sp.src)}>${esc(sp.text)}</span>`);
    if (o.filed) meta.push(`<span${tag(b.src)}>Filed ${esc(fShort(b.filed))}</span>`);
    if (rv && rv.r.action) meta.push(`<span class="bl-row-call"${tag(rv.src)}>${esc(B.actionText(rv.r))}</span>`);
    /* B's row: number, sponsor, where it stands as a verb tag, the title with your call and marks under it */
    const verb = st.state === "law" ? " bl-verb--add" : st.state === "dead" ? " bl-verb--rep" : "";
    const sub = [];
    if (rv && rv.r.action) sub.push(`<span class="bl-row-call"${tag(rv.src)}>${rv.who && rv.who !== "you" ? `<b>${esc(rv.who)}:</b> ` : ""}${esc(B.actionText(rv.r))}</span>`);
    if (o.filed) sub.push(`<span${tag(b.src)}>Filed ${esc(fShort(b.filed))}</span>`);
    const marks = marksOf(b);
    const agenda = SG.ui.agendaFlag ? SG.ui.agendaFlag(b.key, { inline: true }) : "";
    if (agenda) marks.unshift(agenda);
    const wlBtn = canList() && typeof ui.collegeRowAddBtn === "function" ? ui.collegeRowAddBtn(b.key) : "";
    return `<div class="bl-row-w${o.sel ? " is-sel" : ""}"><a class="bl-row${o.sel ? " is-sel" : ""}" href="${esc(B.route(b))}" data-k="row:${esc(b.key)}" data-bill-key="${esc(b.key)}"${o.sec ? ` data-bills-sec="${esc(o.sec)}"` : ""} aria-expanded="${!!o.sel}"${tag(b.src)}>` +
      `<span class="bl-row-id"${tag(b.src)}>${tkMark(b)}${esc(b.id)}</span>` +
      `<span class="bl-row-sp"${sp ? tag(sp.src) : " data-ui"}>${esc(sp ? sp.text : "")}</span>` +
      `<span class="bl-verb${verb} sg-status-dot${st.state === "law" ? " sg-status-dot--yea" : st.state === "dead" ? " sg-status-dot--nay" : ""}"${tag(st.src)}>${esc(st.text)}</span>` +
      `<span class="bl-row-main">${rowTitle(b)}` +
      (sub.length || marks.length ? `<span class="bl-row-m">${sub.join('<span class="bl-dot" aria-hidden="true">·</span>')}${sub.length && marks.length ? '<span class="bl-dot" aria-hidden="true">·</span>' : ""}${marks.length ? `<span class="bl-row-mk">${marks.join("")}</span>` : ""}</span>` : "") + `</span>` +
      `${ui.icon("chev", "bl-row-chev")}</a>${wlBtn}</div>`;
  };
  /* W105B: the Tracked mark is the spruce T tile. W106J: it sits beside the bill number ([T] HB1001), never alone on a
     line under the row's note */
  const tkMark = (b) => (B.isTracked(b) ? `<span class="bl-mk bl-mk--tk" title="Tracked"${tag(B.tags(b).src, "setting:bill-track")}><i class="tk" role="img" aria-label="Tracked"></i></span>` : "");
  /* what a bill is to you, as the row's marks: resurfaced signal, priority and your status */
  const marksOf = (b) => {
    const info = B.dismissInfo(b), pri = B.priority(b), marks = [];
    if (info.resurfaced) marks.push(`<span class="bl-mk bl-mk--resurfaced" data-bill-resurfaced="1"${tag("setting:bill-status")}>Resurfaced · Amendment filed</span>`);
    if (pri) marks.push(`<span class="bl-mk bl-mk--st bl-mk--pri bl-mk--pri-${esc(pri)}${pri === "watch" ? "" : " bl-mk--call"}" title="Priority: ${esc(B.priorityLabel(pri))}"${tag("setting:bill-priority")}>${esc(B.priorityLabel(pri))}</span>`);
    /* the status shows once the work starts (or Dismissed) */
    const step = info.dismissed ? "Dismissed" : B.reviewStep(b);
    if (step && step !== "To review") marks.push(`<span class="bl-mk bl-mk--st bl-mk--${esc(step.toLowerCase().replace(/ /g, "-"))}"${tag("setting:bill-status")}>${esc(step)}</span>`);
    return marks;
  };

  /* SG.ui.billTextHit(hit): one answer to "has anyone filed this?", as a Bills list row: the number, the title, and as
     its sub-line the lines of its text that hold the words, as printed (struck words stay struck). Where it stands
     shows as the row's meter. The row opens the bill's text at that line (its page and line in the tooltip); an
     excerpt from the platform (a session with no text here) opens the bill. The list's section head names the session. */
  const TXT_SESSION = { "2025R": "2025 regular session", "2026F": "2026 fiscal session", "2026S1": "2026 extraordinary session", "2027R": "2027 pre-filed" };
  B.textSession = (b) => TXT_SESSION[b.session] || B.sessionWords(B.session(b.session), b.session);
  const partsHTML = (parts) => parts.map(([x, k]) => (k === "del" ? `<del>${esc(x)}</del>` : k === "hit" ? `<mark>${esc(x)}</mark>` : esc(x))).join("");
  const pl = (at) => { const m = /^(\d+)-(\d+)$/.exec(String(at || "")); return m ? [m[1], m[2]] : null; };
  /* "Page 2, line 34", "Page 2, lines 33 to 35", "Pages 2 and 3" */
  const whereWords = (lines) => {
    const a = pl(lines[0] && lines[0].at), z = pl(lines.length > 1 && lines[lines.length - 1].at) || a;
    if (!a) return "";
    if (a[0] !== z[0]) return `Pages ${a[0]} and ${z[0]}`;
    return a[1] === z[1] ? `Page ${a[0]}, line ${a[1]}` : `Page ${a[0]}, lines ${a[1]} to ${z[1]}`;
  };
  ui.billTextHit = (h, o = {}) => {
    if (!h || !h.b) return "";
    const b = h.b, first = h.lines[0] && h.lines[0].at;
    const href = !h.web && first && B.hasText(b) ? `${B.route(b)}?text=latest&full=1&line=${encodeURIComponent(first)}` : B.route(b);
    const where = h.web ? "" : whereWords(h.lines);
    const quote = h.lines.map((l, i) => `<span class="bl-txt-ln">${i === 0 && h.cut && h.cut[0] ? "\u2026" : ""}${partsHTML(l.parts)}${i === h.lines.length - 1 && h.cut && h.cut[1] ? "\u2026" : ""}</span>`).join(" ");
    const wlBtn = canList() && typeof ui.collegeRowAddBtn === "function" ? ui.collegeRowAddBtn(b.key) : "";
    return `<div class="bl-row-w bl-row-w--txt"><a class="bl-row sg-list-i bl-row--txt" href="${esc(href)}" data-k="txt:${esc(b.key)}" data-bill-key="${esc(b.key)}"${where ? ` title="${esc(where)}"` : ""}${tag(b.src)}>` +
      `<span class="bl-row-id"${tag(b.src)}>${tkMark(b)}${esc(b.id)}</span>` +
      `<span class="bl-row-main">${rowTitle(b)}` +
      `<span class="bl-row-q" data-quote${tag(h.src)}>${quote}</span></span>` +
      `<span class="bl-row-mt">${ui.billsMeter(b)}</span>` +
      `<span class="bl-row-mk">${marksOf(b).join("")}</span></a>${wlBtn}</div>`;
  };

  /* SG-71: a bill's sponsors as the People pages draw a member (SG.people.sponsorChips: portrait and name, linked to the
     member's page). {html, many}: many when there are co-sponsors; html is "" when no sponsor is a member of record
     (a committee as sponsor), so the caller keeps the record's words */
  const spChips = (b, o = {}) => {
    const PN = SG.people && typeof SG.people.sponsorsOf === "function" ? SG.people : null;
    if (!PN || !b) return { html: "", many: false };
    const m = B.model(b);
    const sp = db(() => PN.sponsorsOf((m && m.bill) || b), null);
    if (!sp || !(sp.lead.length || sp.co.length)) return { html: "", many: false };
    return { html: PN.sponsorChips(sp, o), many: sp.lead.length + sp.co.length > 1 };
  };
  /* the open row's triage (W102C): Position, Priority and Status as one-click pills, so a bill is triaged in three clicks */
  /* W105B: five stances (no Refer, no No action), the three priorities and the status that follows the work */
  const peekPills = (b) => {
    const desk = B.onDesk(b), ro = !B.canMark();
    const line = (k, body) => `<div class="bl-call-row bl-call-row--pills"><span class="bl-call-k" data-ui>${esc(k)}</span>${body}</div>`;
    return line("Position", pills("Position", "data-peek", "action", B.STANCES, B.stance(b), { disabled: ro, src: desk ? B.deskSrc() : "setting:bill-review" })) +
      line("Priority", pills("Priority", "data-peek", "priority", B.PRIORITIES, B.priority(b), { disabled: !B.canPriority(), title: "Viewers cannot change priority", src: "setting:bill-priority" })) +
      line("Status", pills("Status", "data-peek", "step", B.REVIEW_STEPS, B.reviewStep(b), { disabled: ro, src: "setting:bill-status" }));
  };
  /* SG.ui.billsPeek(bill): the preview pane beside the list on a wide screen: what it is, where it stands, the AI lead,
     what it is to you (tags and status you can change here), and the way into the full bill page. */
  /* W106J: the open row's watch lists, as chips only: the row's own List control (ui.collegeRowAddBtn) adds and
     manages them, so the panel never repeats an Add to a list button right under it. Not on a list, no line */
  const peekLists = (b) => {
    if (!canList() || typeof ui.collegeBillListsRow !== "function" || !(B.listsOf ? B.listsOf(b).length : 0)) return "";
    return String(ui.collegeBillListsRow(b.key, { cls: "cd-bl--peek" }) || "").replace(/<button\b[^>]*data-cd="add-list"[\s\S]*?<\/button>/, "");
  };
  ui.billsPeek = (b) => {
    if (!b) return `<div class="bl-peek-empty" data-ui>Pick a bill to see it here.</div>`;
    const st = B.stage(b), sp = B.sponsor(b), a = B.analysis(b), rv = B.review(b), s = B.session(b.session);
    const agendaFlag = SG.ui.agendaFlag ? SG.ui.agendaFlag(b.key) : "";
    const fact = (k, v, src) => `<div class="bl-fact"><dt data-ui>${esc(k)}</dt><dd${tag(src)}>${esc(v)}</dd></div>`;
    /* the lead sponsor and the first co-sponsors by portrait; the rest fold into "+N", which opens the bill page */
    const ch = spChips(b, { max: 3, moreHref: B.route(b), cls: "bl-sp-chips" });
    const spFact = ch.html ? `<div class="bl-fact bl-fact--sp"><dt data-ui>${ch.many ? "Sponsors" : "Sponsor"}</dt><dd>${ch.html}</dd></div>` : sp ? fact("Sponsor", sp.text, sp.src) : "";
    return `<article class="bl-peek-in" data-mark-scope>` +
      `<p class="bl-peek-eye"${tag(b.src)}>${esc(b.id)}<span class="bl-dot" aria-hidden="true">·</span>${esc(`${B.chamber(b)} ${B.kind(b).toLowerCase()}`)}<span class="bl-dot" aria-hidden="true">·</span>${esc(s ? s.short : b.session)}</p>` + agendaFlag +
      `<h2 class="bl-peek-t"${tag(b.src)}>${esc(B.title(b) || b.id)}</h2>` +
      `<div class="bl-peek-meter">${ui.billsMeter(b, { labels: true })}<p class="bl-peek-st bl-row-st--${esc(st.state)}"${tag(st.src)}>${esc(st.text)}</p></div>` +
      `<dl class="bl-facts bl-facts--flat">` + spFact + fact("Filed", fDay(b.filed), b.src) + `</dl>` +
      (a ? `<div class="bl-peek-ai"><p class="bl-peek-k"><span data-ui>Analysis</span>${ui.flag("generated", { text: "AI analysis", inline: true })}</p><p class="bl-peek-lead" data-mark="generated"${tag(a.src, a.doc)}>${esc(a.lead)}</p></div>` : "") +
      `<div class="bl-peek-sec"><p class="bl-peek-k"><span data-ui>Yours</span></p>` +
      `<div class="bl-call bl-call--pills">` + peekPills(b) +
      `<div class="bl-call-cks">` + (B.dismissed(b)
        ? `<p class="bl-call-k" data-ui>Dismissed</p>`
        : (B.resurfaced(b) ? `<p class="rz-resurfaced" data-bill-resurfaced="1"${tag("setting:bill-status")}>Resurfaced · Amendment filed</p>` : "") +
          checkRow("Tracked", `pk-follow-${b.id}`, 'data-peek-set="follow"', B.isTracked(b), "setting:bill-track", B.trackedByMe(b) || !B.isTracked(b) ? {} : { fixed: true, title: "On a watch list" })) +
      `</div>` +
      peekLists(b) +
      `</div></div>` +
      (rv && rv.r.action ? `<p class="bl-peek-call"><span data-ui>${rv.who === "you" ? "Your call" : "Team call"}:</span> <span${tag(rv.src)}>${esc(B.actionText(rv.r))}</span>${rv.demo ? ` <span${tag(rv.src)}>(${esc(rv.who)})</span> ${ui.flag("demo", { inline: true })}` : ""}</p>` : "") +
      `<div class="bl-peek-acts">${ui.button(B.hasText(b) ? "Read the bill" : "Open bill", { kind: "secondary", size: "s", href: B.readRoute(b) }) + (B.hasText(b) ? ui.button("Bill page", { kind: "quiet", size: "s", href: B.route(b) }) : "")}` +
      (b.pdf ? ui.button("Official PDF", { kind: "quiet", size: "s", icon: "doc", href: b.pdf, attrs: `target="_blank" rel="noopener"${tag(b.src)}` }) : "") + `</div></article>`;
  };

  /* SG.ui.billsAnalysis(bill, model): the AI analysis on the bill page. Labelled AI analysis, every sentence cites its
     section and lines, and a cite opens the reader at that line. Nothing in it comes from outside the bill's text. */
  ui.billsAnalysis = (b, m) => {
    const a = B.analysis(b);
    if (!a) return "";
    const v = B.anaVersion(a, m);
    const src = ids(a.src, a.doc);
    const cite = (c) => {
      if (c.at === "title" || !v || !v.available) return `<span class="bl-cite bl-cite--still" data-ui>${esc(citeLabel(c))}</span>`;
      return `<button class="bl-cite" type="button" data-bill-act="read" data-ver="${esc(v.key)}" data-bills-jump="${esc(c.at)}" data-ui>${esc(citeLabel(c))}</button>`;
    };
    /* rule 58: a code reference ("(a)(1)-(3)") never breaks at its hyphen */
    const nb = (t) => String(t || "").replace(/\)-\(/g, ")\u2011(");
    const item = (s) => `<li class="bl-ana-i"><p class="bl-ana-t" data-mark="generated"${tag(src)}>${esc(nb(s.text))}</p>` +
      `<span class="bl-ana-c">${s.code ? `<span class="bl-ana-code"${tag(a.doc)}>Ark. Code ${esc(s.code)}</span>` : ""}${cite(s)}</span></li>`;
    /* who it reaches, scannable: the group leads each row in bold, what it means for them follows ("Filers just over
       $94,700: the bracket adjustment ...") */
    const reach = (s) => {
      const t = nb(s.text), i = t.indexOf(": ");
      if (i < 1 || i > 80) return item(s).replace('<li class="bl-ana-i">', '<li class="bl-ana-i bl-reach-i bl-reach-i--whole">');
      return `<li class="bl-ana-i bl-reach-i"><p class="bl-ana-t" data-mark="generated"${tag(src)}><span class="bl-reach-k">${esc(t.slice(0, i))}</span>` +
        `<span class="bl-reach-v">${esc(t.slice(i + 2).replace(/^\w/, (c) => c.toUpperCase()))}</span></p>` +
        `<span class="bl-ana-c">${s.code ? `<span class="bl-ana-code"${tag(a.doc)}>Ark. Code ${esc(s.code)}</span>` : ""}${cite(s)}</span></li>`;
    };
    const twin = a.twin && a.twin.bill ? B.get(a.twin.bill) : null;
    const later = v && db(() => BL().versions(m), []).some((x) => x.available && x.key !== v.key && x.kind !== "amendment");
    return `<section class="bill-sec bl-ana" aria-labelledby="bl-ana-h" data-k="bl-ana" data-mark-scope>` +
      `<div class="bill-sec-h"><h2 class="sg-sec" id="bl-ana-h" data-ui>Analysis</h2>${ui.flag("generated", { text: "AI analysis" })}</div>` +
      `<p class="bl-ana-lead" data-mark="generated"${tag(src)}>${esc(a.lead)}</p>` +
      `<h3 class="bl-k" data-ui>What the text does</h3><ol class="bl-ana-list">${(a.does || []).map(item).join("")}</ol>` +
      `<h3 class="bl-k" data-ui>Who it reaches</h3><ul class="bl-ana-list bl-reach">${(a.impact || []).map(reach).join("")}</ul>` +
      (a.not_in_text ? `<p class="bl-ana-not" data-mark="generated"${tag(src)}><span class="bl-ana-not-k">Not in the text.</span> ${esc(a.not_in_text.replace(/^The text /, "It "))}</p>` : "") +
      (twin ? `<p class="bl-ana-twin"${tag(a.twin.src, twin.src)}>Same text as <a href="${esc(B.route(twin))}">${esc(twin.id)}</a>, its twin in the ${esc(B.chamber(twin))}.</p>` : "") +
      (later ? `<p class="bl-ana-foot"${tag(src)}>A later version is posted.</p>` : "") + `</section>`;
  };

  /* ---------- your review: one quiet list (status, position, note, the yes or no marks) on the bill page, in the reader
     and in the peek. A label and its value on a line, a native picker on tap, a check row for each mark. No chips and no
     boxes. A firm refers a bill to its sections; a university seat has no sections, so they do not show. */
  const orgSeat = () => { const C = SG.lane && SG.lane.college; try { return !!(C && C.isOrg && C.isOrg()); } catch (e) { return false; } };
  const pickRow = (label, id, attrs, opts, val, src) =>
    `<div class="bl-call-row"><label class="bl-call-k" for="${esc(id)}" data-ui>${esc(label)}</label>` +
    `<span class="bl-call-v"${tag(src)}><select class="bl-call-sel" id="${esc(id)}" ${attrs}>` +
    opts.map((x) => {
      const v = typeof x === "object" ? x.value : x, l = typeof x === "object" ? x.label : x;
      return `<option value="${esc(v)}"${String(v) === String(val) ? " selected" : ""}>${esc(l)}</option>`;
    }).join("") + `</select>${ui.icon("chev", "bl-call-chev")}</span></div>`;
  /* the priority picker: "No priority" clears it; a viewer in an organization sees it and cannot change it */
  const priRow = (b, id, attrs) => pickRow("Priority", id, attrs + (B.canPriority() ? "" : ' disabled title="Viewers cannot change priority"'),
    [{ value: "", label: "No priority" }, ...B.PRIORITIES], B.priority(b), "setting:bill-priority");
  const checkRow = (label, id, attrs, on, src, o = {}) =>
    `<label class="bl-call-ck" for="${esc(id)}"${o.title ? ` title="${esc(o.title)}"` : ""}><input type="checkbox" id="${esc(id)}" ${attrs}${on ? " checked" : ""}${o.fixed ? " disabled" : ""}>${o.icon ? ui.icon(o.icon, "mk-review-symbol") : ""}<span${tag(src)}>${esc(label)}</span></label>`;
  /* W102C: a property as one-click pills (Status, Position, Priority): every value is a toggle button, the current one
     pressed; attr names the click (data-bills-act on the inspector, data-peek in the Bills list's open row). A Position or
     Priority pill pressed again clears it; Status always holds one value */
  const PILL_TONE = { New: "new", Reviewing: "reviewing", Tracking: "tracking", "Not relevant": "off", Support: "yea", Oppose: "nay", support: "yea", oppose: "nay", top: "top", high: "high", watch: "watch" };
  const pills = (label, attr, act, opts, val, o = {}) =>
    `<div class="bi-pills${o.cls ? " " + o.cls : ""}" role="group" aria-label="${esc(label)}"${tag(o.src)}>` + opts.map((x) => {
      const v = typeof x === "object" ? x.value : x, l = typeof x === "object" ? x.label : x, on = String(v) === String(val);
      return `<button type="button" class="bi-pill" ${attr}="${esc(act)}" data-val="${esc(v)}" data-tone="${esc(PILL_TONE[v] || "plain")}" aria-pressed="${on}"${o.disabled ? ` disabled${o.title ? ` title="${esc(o.title)}"` : ""}` : ""} data-ui>${esc(l)}</button>`;
    }).join("") + `</div>`;
  /* the bill's alert state, live from the watchlist and the alert policy: "Alerting on" while it is followed and bill
     movement reaches at least one channel, "Muted" otherwise; the bell turns it on or off, Alert settings opens the policy */
  B.alerting = (b) => {
    if (!B.tags(b).follow) return false;
    const AP = SG.alertPolicy;
    const m = AP && typeof AP.client === "function" ? db(() => AP.client("me").model, null) : null;
    const cell = m && m.cells && m.cells.bill_moves;
    return cell ? Object.keys(cell).some((ch) => cell[ch] && cell[ch].cadence && cell[ch].cadence !== "off") : true;
  };
  const alertHTML = (b, attr) => {
    const on = B.alerting(b), t = B.tags(b);
    return `<span class="bi-alert" data-bills-alert="${on ? "on" : "muted"}">` +
      `<button type="button" class="bi-alert-b" ${attr}="follow" data-val="" aria-pressed="${!!t.follow}"${B.canWrite() ? "" : " disabled"}${tag(t.src, "setting:alert-policy")}>${ui.icon(on ? "bell" : "mute")}<span>${on ? "Alerting on" : "Muted"}</span></button>` +
      `<a class="bi-alert-l" href="#/settings?section=alerts" data-ui>Alert settings</a></span>`;
  };
  (function (P) {
    if (!P["setting:alert-policy"]) P["setting:alert-policy"] = { kind: "setting", title: "Your alert settings", note: "Not a record. Alerts follow the bills you follow and the channels in your alert settings." };
  })(SG.prov || (window.__PROV__ = window.__PROV__ || {}));
  /* in an organization (core/workspace.js): the review is the organization's, saved to its workspace; the note is the
     reader's, for them only or for everyone in it; a viewer reads it all and changes none of it */
  const WS = () => { const w = SG.workspace; try { return w && w.isOrg() ? w : null; } catch (e) { return null; } };
  B.inOrg = () => !!WS();
  const otherNotes = (b) => {
    const ref = B.ref(b), v = db(() => SG.store.get("org_notes", []), []);
    return (Array.isArray(v) ? v : []).filter((n) => n && n.bill_ref === ref && String(n.body || "").trim());
  };
  const notesHTML = (b) => {
    const ns = otherNotes(b);
    if (!ns.length) return "";
    return `<div class="bl-onotes"><p class="bl-call-k" data-ui>Notes in ${esc(WS().orgName())}</p><ul class="bl-onotes-l">` + ns.map((n) =>
      `<li class="bl-onote"><p class="bl-onote-b" data-src="setting:bill-review">${esc(n.body)}</p>` +
      `<p class="bl-onote-w" data-ui>${esc([n.mine ? "You" : n.author || "A member", n.visibility === "personal" ? "only you see this" : "", n.at ? SG.time.date(n.at) : ""].filter(Boolean).join(" · "))}</p></li>`).join("") + `</ul></div>`;
  };
  /* o.status adds your status, o.tags the follow mark */
  const callPanel = (b, idp, o = {}) => {
    const desk = B.onDesk(b), rsrc = desk ? B.deskSrc() : "setting:bill-review";
    const r = B.mine(b) || {}, org = orgSeat() && !desk, key = `${idp}-${b.id}`;
    /* a desk bill saves to the desk, any other bill in an organization to its workspace; a viewer changes neither */
    const ws = desk ? null : WS(), ro = B.canWrite() ? "" : " disabled", mro = B.canMark() ? "" : " disabled";
    /* W105B: sections (Refer to) only on a desk that has them; the picker is the five stances */
    const secs = desk ? B.sections() : [];
    const acts = [{ value: "", label: desk ? "No call yet" : "No position yet" }, ...B.STANCES];
    const t = o.tags ? B.tags(b) : null;
    const sum = B.actionText(r);
    const noteLabel = o.reader
      ? `<span data-ui>Your note</span>${SG.account && SG.account.initials ? ui.initials(SG.account, { cls: "mk-face" }) : ui.icon("amend")}`
      : "Note";
    return `<div class="bl-call">` + (o.reader ? `<div class="mk-review-main"><div class="mk-review-picks">` : "") +
      /* W106O: in the reader, Position and Priority are one-click pills and Status shows only for who can set it */
      (o.reader ? B.quickHTML(b) : "") +
      (o.status && !(o.reader && !B.canWrite()) ? (B.dismissed(b) ? `<div class="bl-call-row"><span class="bl-call-k" data-ui>Status</span><span class="bl-call-v" data-src="setting:bill-status">Dismissed</span></div>`
        : pickRow("Status", `${key}-status`, 'data-bills-set="step"' + ro, B.REVIEW_STEPS, B.reviewStep(b) || "To review", "setting:bill-status")) : "") +
      (o.reader ? "" : pickRow("Position", `${key}-action`, 'data-bills-set="action"' + mro, acts, B.stance(b), rsrc) +
      priRow(b, `${key}-pri`, 'data-bills-set="priority"')) + (o.reader ? `</div>` : "") +
      ((r.action === "Refer" || (r.sections || []).length) && secs.length
        ? pickRow("Refer", `${key}-kind`, 'data-bills-set="kind"' + mro, B.KINDS, r.kind || "comment", rsrc) +
          `<fieldset class="bl-call-set"><legend class="bl-call-k" data-ui>Refer to</legend>` +
          secs.map((x, i) => checkRow(x, `${key}-sec-${i}`, `data-bills-set="section" value="${esc(x)}"${mro}`, (r.sections || []).includes(x), rsrc)).join("") + `</fieldset>`
        : "") +

      `<div class="bl-call-note"><label class="bl-call-k" for="${esc(key)}-note" data-ui>${noteLabel}</label>` +
      `<textarea class="bl-call-ta" id="${esc(key)}-note" data-bills-note data-src="${esc([].concat(rsrc).join(" "))}" rows="2" maxlength="2000" placeholder="${o.reader ? "Add a note…" : desk ? "What it does and why it matters, in a line" : org ? "What this means for your campuses, in a line" : "What this bill means for your team, in a line"}"${mro}>${esc(r.note || "")}</textarea></div>` +
      (ws && !mro ? pickRow("Who sees the note", `${key}-vis`, 'data-bills-set="noteVis"', [{ value: "personal", label: "Only me" }, { value: "organization", label: `Everyone in ${ws.orgName()}` }], r.noteVis === "organization" ? "organization" : "personal", rsrc) : "") +
      (ws ? notesHTML(b) : "") + (o.reader ? `</div><div class="mk-review-filing">` : "") +
      /* W106O: a bill on a watch list is tracked already, so Tracked shows only as the reader's own switch on a bill
         no list holds */
      (t && B.canWrite() && !B.listsOf(b).length ? `<div class="bl-call-cks">` + checkRow("Tracked", `${key}-follow`, 'data-bills-set="follow"', B.isTracked(b), "setting:bill-track", { icon: o.reader && "save" }) + `</div>` : "") +
      (o.reader ? o.lists + `</div>` : "") +
      `<p class="bl-vh" data-bills-sum data-ui>${esc(sum ? `Your call: ${sum}` : "No call yet")}</p></div>`;
  };
  /* the live desk's save state beside your review: Saving, Saved, or Not saved with a way to try again */
  const SAVE_WORDS = { pending: "Saving", saving: "Saving", saved: "Saved to your organization's desk", failed: "Not saved" };
  const saveHTML = (key) => {
    const st = DK() ? DK().saveState(key) : "";
    if (st === "failed") return `<span data-ui>Not saved.</span> <button class="bl-link" type="button" data-desk-act="retry" data-val="${esc(key)}" data-ui>Try again</button>`;
    return SAVE_WORDS[st] ? `<span data-ui>${esc(SAVE_WORDS[st])}</span>` : "";
  };
  if (SG.on) SG.on("desk:save", (x) => {
    if (!x || !x.key || typeof document === "undefined") return;
    document.querySelectorAll(`[data-desk-save="${CSS.escape(x.key)}"]`).forEach((el) => { el.innerHTML = saveHTML(x.key); });
  });
  /* SG.ui.billsReview(bill, {status}): your review of a bill. On the live desk it saves to the organization's desk and
     names the bill's lane; otherwise it is kept on this device and the desk's assignment is Demo. */
  ui.billsReview = (b, o = {}) => {
    const desk = B.onDesk(b);
    const digOn = !!(SG.lane && SG.lane.desk && typeof SG.lane.desk.digitLanesEnabled === "function" && SG.lane.desk.digitLanesEnabled());
    const as = (orgSeat() && !desk) || !digOn ? null : B.assignee(b);
    const who = as ? (B.onMine(b) ? "your list" : as.mate ? `${as.mate.name}'s list` : "") : "";
    const lane = !as ? "" : who ? `On ${who}: bills ending in ${as.digit}` : `Bills ending in ${as.digit}: no reviewer yet`;
    return `<section class="bill-sec bl-rev" aria-labelledby="bl-rev-h-${esc(b.id)}" data-k="bl-rev" data-mark-scope>` +
      `<div class="bill-sec-h"><h2 class="${o.status ? "bl-rail-h" : "sg-sec"}" id="bl-rev-h-${esc(b.id)}" data-ui>Your review</h2>` +
      (desk ? `<span class="bl-note bl-save" data-desk-save="${esc(b.key)}" aria-live="polite">${saveHTML(b.key)}</span>`
        : "") + `</div>` +
      (as ? `<p class="bl-rev-who"><span${tag(as.src, b.src)}>${esc(lane)}</span>${desk ? "" : ` ${ui.flag("demo", { inline: true })}`}</p>` : "") +
      callPanel(b, "bl", { status: !!o.status }) + linesHTML(b, null) + `</section>`;
  };
  /* your marked lines, each a jump into the reader (o.text(at) gives the line's words when the reader has them) */
  const linesHTML = (b, o) => {
    const ls = (B.mine(b) || {}).lines || [];
    const w = B.canMark();
    if (!ls.length) return o && !o.reader && w ? `<p class="bl-mk-hint" data-ui>Click a line number in the text to mark that line.</p>` : "";
    const lineLabel = (at) => { const [p, n] = at.split("-"); return `Page ${p}, line ${n}`; };
    return `<div class="bl-lines" data-src="setting:bill-review"><p class="bl-k" data-ui>Marked lines</p><ul class="bl-lines-l">` + ls.map((at) => {
      const t = o && o.text ? o.text(at) : "";
      return `<li class="bl-lines-i">` +
        (o ? `<button class="bl-lines-go" type="button" data-rd-jump="${esc(at)}" data-ui><span class="bl-lines-at">${esc(lineLabel(at))}</span>${t ? `<span class="bl-lines-t">${esc(t)}</span>` : ""}</button>`
          : `<button class="bl-lines-go" type="button" data-bill-act="read" data-bills-jump="${esc(at)}" data-ui><span class="bl-lines-at">${esc(lineLabel(at))}</span></button>`) +
        (w ? `<button class="bl-lines-x" type="button" data-bills-act="line" data-val="${esc(at)}" aria-label="Unmark ${esc(lineLabel(at))}" title="Unmark">${ui.icon("x")}</button>` : "") + `</li>`;
    }).join("") + `</ul></div>`;
  };

  /* SG.ui.billsInspector(bill, {m, outside}): the bill page's one review inspector (Tal, Dec 1: no "Your review" form in
     the reading column and no separate "Your status" card). One property list (Status, Position, Priority, Watch lists,
     Tags), then the note with who sees it on its header, the team's notes
     and reviews, the lines you marked, the organization's call on the live desk and the outside reviews (o.outside, HTML).
     Every control saves through SG.lane.bills.bind on the inspector itself, so the page can move the one node between the
     rail (from 1280) and the column without a second copy. o.m: the replay bill's model, for the tag picker. */
  /* o.rows: more property rows (HTML <li class="bi-row">) at the foot of the list, e.g. the bill page's Experts row */
  ui.billsInspector = (b, o = {}) => {
    const desk = B.onDesk(b), rsrc = desk ? B.deskSrc() : "setting:bill-review";
    const r = B.mine(b) || {}, org = orgSeat() && !desk, key = `bi-${b.id}`;
    const ws = desk ? null : WS(), w = B.canWrite(), ro = w ? "" : " disabled", mk = B.canMark(), mro = mk ? "" : " disabled";
    const admin = !!(desk && DK().admin());
    /* W105B: Refer to and Basis belong to an organization with sections (a live desk that has them); nobody else sees them */
    const secs = desk ? db(() => DK().sections(), []) || [] : [];
    const s = B.trackState(b);
    const digOn = !!(SG.lane && SG.lane.desk && typeof SG.lane.desk.digitLanesEnabled === "function" && SG.lane.desk.digitLanesEnabled());
    const as = org || !digOn ? null : B.assignee(b);
    const who = as ? (B.onMine(b) ? "your list" : as.mate ? `${as.mate.name}'s list` : "") : "";
    const lane = !as ? "" : who ? `On ${who}: bills ending in ${as.digit}` : `Bills ending in ${as.digit}: no reviewer yet`;
    const sum = B.actionText(r);
    const orgName = (ws && ws.orgName()) || db(() => SG.workspace && SG.workspace.isOrg() && SG.workspace.orgName(), "") || "";
    const zone = (name, body, cls = "") => `<section class="rz${cls ? " " + cls : ""}" data-z="${esc(name.toLowerCase())}" aria-label="${esc(name)}">${body}</section>`;
    const btn = (act, val, label, on, o2 = {}) => `<button type="button" class="${o2.cls || "bi-pill"}" data-bills-act="${esc(act)}" data-val="${esc(val)}"${on == null ? "" : ` aria-pressed="${!!on}"`}${o2.tone ? ` data-tone="${esc(o2.tone)}"` : ""}${o2.aria ? ` aria-label="${esc(o2.aria)}"` : ""}${o2.title ? ` title="${esc(o2.title)}"` : ""}${(o2.mark ? mk : w) ? "" : " disabled"} data-ui>${o2.html || esc(label)}</button>`;
    /* zone 4: what comes next for the bill, and who carries it */
    const sp = db(() => B.sponsor(b), null);
    const next = o.next && o.next.text ? `<dt data-ui>Next</dt><dd${tag(o.next.src)}>${esc(o.next.text)}</dd>` : "";
    const nextZone = zone("Next", `<dl class="rz-dl">` + (next || `<dt data-ui>Next</dt><dd class="rz-none" data-ui>Nothing scheduled</dd>`) +
      (sp && sp.text ? `<dt data-ui>Sponsor</dt><dd${tag(sp.src)}>${esc(sp.text)}</dd>` : "") +
      (lane ? `<dt data-ui>Desk</dt><dd><span${tag(as.src, b.src)}>${esc(lane)}</span>${desk ? "" : ` ${ui.flag("demo", { inline: true })}`}</dd>` : "") + `</dl>`, "rz--next");
    const head = `<h2 class="vh" id="bl-rev-h-${esc(b.id)}" tabindex="-1" data-ui>Your review</h2>`;
    const open = `<section class="bi bl-rev rz-rail" id="bill-insp" aria-labelledby="bl-rev-h-${esc(b.id)}" data-k="bl-rev" data-mark-scope>` + head;
    if (s.dismissed) {
      return open + zone("Track", `<div class="rz-gone"><span class="rz-gone-t"${tag("setting:bill-status")}>Dismissed</span>` +
        (w ? btn("restore", "", "Restore", null, { cls: "sg-btn sg-btn--secondary sg-btn--s", html: `${ui.icon("undo")}<span>Restore</span>` }) : "") + `</div>`) + nextZone + `</section>`;
    }
    /* zone 1: Track. The mark, where it comes from (you, your watch lists), the priority and the alerts it earns */
    const mark = s.tracked
      ? `<span class="tk-tag"${tag("setting:bill-track")}><i class="tk" aria-hidden="true"></i>Tracked</span>`
      : w ? btn("track", "", "Track", null, { cls: "sg-btn sg-btn--secondary sg-btn--s trk-btn", html: `<i class="tk tk--off" aria-hidden="true"></i><span>Track</span>` })
        : `<span class="rz-fact" data-ui>Not tracked</span>`;
    const dismiss = w ? btn("dismiss", "", "Dismiss", null, { cls: "sg-btn sg-btn--quiet sg-btn--s rz-dismiss", aria: `Dismiss ${b.id}`, title: "Dismiss: untrack and hide from triage" }) : "";
    const meChip = s.me ? `<span class="bi-chip"${tag("setting:bill-track")}><span>${esc(ws || desk || org ? "Just me" : "My bills")}</span>` +
      (w ? `<button type="button" class="bi-chip-x" data-bills-act="untrack" data-val="" aria-label="Stop tracking ${esc(b.id)} for me" title="Stop tracking for me">${ui.icon("x")}</button>` : "") + `</span>` : "";
    const listsRaw = canList() && typeof ui.collegeBillListsRow === "function" ? ui.collegeBillListsRow(b.key, { prop: true }) : "";
    /* the chips sit beside Just me, so the row drops its label; Add reads "List" (Add to a list stays its name) */
    const lists = listsRaw.replace(/^<span class="bi-k"[^>]*>[^<]*<\/span>/, "").replace(/(data-cd="add-list"[^>]*>[\s\S]*?)<span>Add<\/span>/, "$1<span>List</span>");
    const src = meChip || lists ? `<div class="rz-row rz-src" role="group" aria-label="Tracked by">${meChip}${lists}</div>` : "";
    const pri = `<div class="rz-line"><span class="rz-k" data-ui>Priority</span>` +
      pills("Priority", "data-bills-act", "priority", B.PRIORITIES, s.priority, { disabled: !B.canPriority(), title: "Viewers cannot change priority", src: "setting:bill-priority" }) + `</div>`;
    const alerts = s.tracked
      ? `<div class="rz-line"><span class="rz-k" data-ui>Alerts</span><button type="button" class="al" data-bills-act="mute" data-val="" aria-pressed="${s.muted}" aria-label="${esc(`${s.alerts}, mute alerts for ${b.id}`)}" title="${s.muted ? "Turn alerts back on" : "Mute alerts for this bill"}"${tag("setting:bill-track", "setting:alert-policy")}${w ? "" : " disabled"}>${ui.icon(s.muted ? "mute" : "bell")}<span>${esc(s.alerts)}</span></button></div>`
      : "";
    const resurf = s.resurfaced ? `<p class="rz-resurfaced" data-bill-resurfaced="1"${tag("setting:bill-status")}>Resurfaced · Amendment filed</p>` : "";
    const z1 = zone("Track", `<div class="rz-row rz-row--split">${mark}${dismiss}</div>` + resurf + src + pri + alerts);
    /* zone 2: Position. One picker: yours, your organization's, or (on a desk) your recommendation; an admin's sets the
       organization's position with its basis */
    const scopeWord = desk ? (admin ? orgName || "The organization" : "Your recommendation") : ws || org ? orgName || "Your organization" : "Yours";
    const scope = `<span class="rz-scope">${ui.icon(ws || desk || org ? "team" : "lock")}<span data-ui>${esc(scopeWord)}</span></span>`;
    const stancePills = (act, val, opts) => `<div class="bi-pills" role="group" aria-label="Position"${tag(rsrc)}>` + opts.map((x) => {
      const v = typeof x === "object" ? x.value : x, l = typeof x === "object" ? x.label : x;
      return btn(act, v, l, String(v) === String(val), { tone: PILL_TONE[v] || "plain", mark: act !== "orgpos" });
    }).join("") + `</div>`;
    const referRow = (label, act, picked) => secs.length ? `<div class="rz-line rz-line--wrap"><span class="rz-k" data-ui>${esc(label)}</span><div class="bi-pills" role="group" aria-label="${esc(label)}"${tag(rsrc)}>` +
      secs.map((x) => { const id = typeof x === "object" ? x.id : x, name = typeof x === "object" ? x.name : x; return btn(act, id, name, picked.includes(id), { mark: act === "deskSection" }); }).join("") + `</div></div>` : "";
    let posBody;
    if (!mk) {
      const v = desk ? B.deskStance(b) || s.stance : s.stance;
      posBody = `<p class="rz-fact"${v ? tag(desk ? DK().CALL_SRC : rsrc) : " data-ui"}>${v ? `<b>${esc(v)}</b>` : `<span>None yet</span>`}</p>`;
    } else if (desk && admin && w) {
      const k = DK(), cur = db(() => k.position(b.key), null), d = drafts[b.key] || {};
      const pv = "pos" in d ? d.pos : cur ? cur.position : "", basis = "basis" in d ? d.basis : cur ? cur.basis : "";
      const recs = Object.values(db(() => k.bill(b.key).reviews, {}) || {}).map((x) => ACT[x.recommendation]).filter((x) => B.STANCES.includes(x));
      const tally = B.STANCES.map((x) => [x, recs.filter((y) => y === x).length]).filter(([, n]) => n);
      const rf = db(() => k.referral(b.key), null);
      posBody = (tally.length ? `<p class="rz-fact"${tag(k.SRC)}><span>Reviewers</span> ${tally.map(([x, n]) => `<b>${esc(x)} ${n}</b>`).join(" <span>·</span> ")}</p>` : "") +
        stancePills("orgpos", pv, B.POSITIONS) +
        (pv ? `<input class="sg-input rz-basis" id="${esc(key)}-basis" data-desk-basis data-src="${esc(k.CALL_SRC)}" maxlength="500" placeholder="Basis" aria-label="Basis" value="${esc(basis || "")}">` : "") +
        (pv && !String(basis || "").trim() ? `<p class="rz-hint" data-ui>A position saves with its basis.</p>` : "") +
        referRow("Refer to", "orgsec", (rf && rf.sections) || []);
    } else if (desk) {
      const ds = B.deskStance(b);
      const ids2 = (r.sections || []).map((n) => (DK().sections().find((x) => x.name === n) || {}).id).filter(Boolean);
      posBody = (ds ? `<p class="rz-fact"${tag(DK().CALL_SRC)}><span>Decided</span> <b>${esc(ds)}</b></p>` : "") +
        stancePills("action", s.stance, B.STANCES) + referRow("Suggest", "deskSection", ids2);
    } else posBody = stancePills("action", s.stance, B.STANCES);
    const saved = desk ? `<span class="bl-note bl-save" data-desk-save="${esc(b.key)}" aria-live="polite">${saveHTML(b.key)}</span>` : "";
    const z2 = zone("Position", `<div class="rz-h"><span class="rz-k" data-ui>Position</span>${saved || scope}</div>` + posBody);
    /* zone 3: Review. The status follows the work; a tap overrides it and Auto hands it back */
    const cur = B.REVIEW_STEPS.indexOf(s.step);
    const steps = `<div class="st" role="group" aria-label="Status"${tag("setting:bill-status")}>` + B.REVIEW_STEPS.map((x, i) =>
      `<button type="button" class="st-i" data-bills-act="step" data-val="${esc(x)}" data-on="${i <= cur ? 1 : 0}" aria-pressed="${i === cur}"${w ? "" : " disabled"} data-ui>${esc(x)}</button>`).join("") + `</div>`;
    const visOrg = r.noteVis === "organization";
    const aud = ws && mk
      ? `<div class="bi-aud" role="radiogroup" aria-label="Who sees the note">` +
        [["personal", "Private", "lock"], ["organization", ws.orgName(), "team"]].map(([v, l, ic]) =>
          `<label class="bi-aud-o"><input type="radio" class="vh" name="${esc(key)}-vis" id="${esc(key)}-vis-${v}" value="${v}" data-bills-set="noteVis"${(v === "organization") === visOrg ? " checked" : ""}>${ui.icon(ic)}<span data-ui>${esc(l)}</span></label>`).join("") + `</div>`
      : `<span class="bi-aud bi-aud--fixed"${tag(rsrc)}>${desk || (ws && visOrg) ? ui.icon("team") : ui.icon("lock")}<span>${esc(desk ? "Team" : ws && visOrg ? ws.orgName() : "Private")}</span></span>`;
    const note = `<div class="rz-h"><label class="rz-k" for="${esc(key)}-note" data-ui>Note</label>${aud}</div>` +
      `<textarea class="bi-ta" id="${esc(key)}-note" data-bills-note data-src="${esc([].concat(rsrc).join(" "))}" rows="1" maxlength="2000" placeholder="Add a note"${mro}>${esc(r.note || "")}</textarea>`;
    const rows = o.rows || "";
    const z3 = zone("Review", `<div class="rz-h"><span class="rz-k" data-ui>Review</span>${s.over && w ? `<button type="button" class="rz-auto" data-bills-act="auto" data-val="" title="Let the status follow the work" data-ui>Auto</button>` : ""}</div>` +
      steps + B.markupHTML(b) + note + (rows ? `<div class="rz-row rz-acts"><ul class="rz-list">${rows}</ul></div>` : "") +
      (ws ? notesHTML(b) : "") + ui.billsOthers(b, { inspector: true }) + linesHTML(b, null) + (o.outside || ""));
    return open + z1 + z2 + z3 + nextZone +
      `<p class="bl-vh" data-bills-sum data-ui>${esc(sum ? `Your call: ${sum}` : "No call yet")}</p></section>`;
  };

  /* W106H: "Done marking up" on a live desk bill (W106E). Pressed, the bill reads as marked up for the organization; a
     newer amendment filed after it reopens the bill, shown with how many came in. Editors, admins and team leaders */
  B.markupState = (b) => (B.onDesk(b) ? db(() => DK().markup(b.key), null) : null);
  B.canMarkup = () => { const w = SG.workspace; try { return !!(DK() && DK().me()) && (!w || !w.isOrg() || (typeof w.canMarkup === "function" ? w.canMarkup() : w.canWrite())); } catch (e) { return false; } };
  /* W106O: a desk bill's markup as a watch list row and the bill page read it: {state: "done" | "reopened" | "open",
     n (new amendments since), by (who marked it done), at, when ("Dec 8")}, or null off the live desk */
  B.markupInfo = (b) => {
    if (!b || !B.onDesk(b) || !(DK() && DK().me())) return null;
    const m = B.markupState(b), done = !!(m && m.done), reopened = !!(m && m.reopened);
    const me = DK().me(), by = done && m.completedBy ? (m.completedBy === me.userId ? me.name || "You" : DK().name(m.completedBy) || "") : "";
    const when = done && m.completedAt ? String(SG.time.date(m.completedAt)).replace(/^\w+, /, "") : "";
    return { state: done ? "done" : reopened ? "reopened" : "open", n: (m && m.newAmendments) || 0, by, at: done ? m.completedAt || null : null, when, src: DK().CALL_SRC || "setting:bill-review" };
  };
  B.markupHTML = (b) => {
    const i = B.markupInfo(b);
    if (!i) return "";
    const done = i.state === "done", reopened = i.state === "reopened", n = i.n, can = B.canMarkup();
    const who = done ? [i.by, i.when].filter(Boolean).join(" · ") : "";
    return `<div class="rz-row rz-mu" data-markup="${i.state}">` +
      `<button type="button" class="bi-pill rz-mu-b${done ? " is-on" : ""}" data-bills-act="markup" data-val="" aria-pressed="${done}"${can ? "" : " disabled"}${tag(i.src)}` +
      `${who ? ` title="${esc(`Marked up: ${who}`)}"` : ""} aria-label="Done marking up">${ui.icon("check")}<span class="rz-mu-l">Done marking up</span><span class="rz-mu-s" aria-hidden="true">Done</span></button>` +
      (who ? `<span class="rz-mu-who" data-markup-who${tag(i.src)}>${esc(who)}</span>` : "") +
      (reopened ? `<span class="rz-mu-re" data-markup-reopened${tag(i.src)}>Reopened · ${n} new ${n === 1 ? "amendment" : "amendments"}</span>` : "") + `</div>`;
  };
  /* W106O: Position and Priority as one-click pills, the two calls a markup makes: the reader's Comments and Review */
  B.quickHTML = (b) => {
    const src = B.onDesk(b) ? B.deskSrc() : "setting:bill-review";
    const row = (k, body) => `<div class="mk-quick-row"><span class="mk-quick-k" data-ui>${k}</span>${body}</div>`;
    return `<div class="mk-quick" data-bills-quick>` +
      row("Position", pills("Position", "data-bills-act", "action", B.STANCES, B.stance(b), { disabled: !B.canPosition(b), src })) +
      row("Priority", pills("Priority", "data-bills-act", "priority", B.PRIORITIES, B.priority(b), { disabled: !B.canPriority(), src: "setting:bill-priority" })) + `</div>`;
  };
  B.setMarkupDone = (b, done) => (B.onDesk(b) && DK() && DK().setMarkup ? DK().setMarkup(b.key, done) : Promise.resolve(null));

  /* SG.ui.billsMarkup(bill, {open, text}): markup beside the text in the reader: your status, tags, your review and the
     lines you marked. Folds to one line in a narrow reader (the toggle); always open beside the text when wide. */
  ui.billsMarkup = (b, o = {}) => {
    const wlRow = canList() && typeof ui.collegeBillListsRow === "function" ? ui.collegeBillListsRow(b.key, { cls: "cd-bl--mk" }) : "";
    if (o.reader) {
      return `<div class="mk-review" data-mark-scope>` + B.markupHTML(b) + callPanel(b, "rd", { status: true, tags: true, reader: true, lists: wlRow }) +
        linesHTML(b, o) + `</div>`;
    }
    const r = B.mine(b) || {};
    const C = SG.lane && SG.lane.college;
    const wls = C && typeof C.listsOf === "function" ? db(() => C.listsOf(b.key), []) : [];
    const sum = [B.dismissed(b) ? "Dismissed" : B.reviewStep(b), wls.length ? `${wls.length} ${wls.length === 1 ? "list" : "lists"}` : "", B.isTracked(b) ? "Tracked" : "", B.stance(b) ? `Position: ${B.stance(b)}` : "",
      (r.lines || []).length ? `${r.lines.length} marked ${r.lines.length === 1 ? "line" : "lines"}` : ""].filter(Boolean).join(" · ");
    return `<div class="bl-mkp" data-open="${o.open ? "1" : "0"}" data-mark-scope>` +
      `<button class="bl-mkp-tog" type="button" data-rd-act="markup" aria-expanded="${o.open ? "true" : "false"}"><span class="bl-mkp-tog-k" data-ui>Markup</span>` +
      `<span class="bl-mkp-sum" data-src="setting:bill-review">${esc(sum)}</span>${ui.icon("chev", "bl-mkp-chev")}</button>` +
      `<div class="bl-mkp-body">` +
      (wlRow ? `<div class="bl-mkp-sec">${wlRow}</div>` : "") +
      `<div class="bl-mkp-sec">` + callPanel(b, "rd", { status: true, tags: true }) + `</div>` +
      `<div class="bl-mkp-sec">${linesHTML(b, o)}</div>` +
      `</div></div>`;
  };

  /* SG.ui.billsOrgCall(bill): the organization's own call on a live desk bill, apart from any one reviewer's: its
     position with the basis, and its referral to sections (for comment, with a answer-by day, or for information). An
     admin sets it here; every member reads it. Nothing shows off the live desk. */
  B.POSITIONS = [{ value: "support", label: "Support" }, { value: "oppose", label: "Oppose" }, { value: "neutral", label: "Neutral" }, { value: "monitor", label: "Monitor" }, { value: "amend", label: "Amend" }];
  const posWord = (v) => (B.POSITIONS.find((x) => x.value === v) || {}).label || "";
  const drafts = {};
  const dayWords = (d) => (d ? SG.time.date(noon(d)).replace(/^\w+, /, "") : "");
  B.referralText = (rf) => {
    if (!rf || !(rf.sections || []).length) return "";
    const to = andList(rf.sections.map((id) => DK().sectionName(id)).filter(Boolean));
    if (rf.kind === "information") return `For information to ${to}`;
    return `Refer to ${to} for comment${rf.respondBy ? `, reply by ${dayWords(rf.respondBy)}` : ""}`;
  };
  /* the sections reviewers proposed for a bill, so the admin sees them while referring */
  const proposed = (b) => {
    const k = DK(), set = new Set();
    Object.values(k.bill(b.key).reviews || {}).forEach((r) => (r.sections || []).forEach((id) => set.add(id)));
    return [...set].map((id) => k.sectionName(id)).filter(Boolean);
  };
  ui.billsOrgCall = (b) => {
    if (!B.onDesk(b)) return "";
    const k = DK(), src = k.CALL_SRC, pos = k.position(b.key), rf = k.referral(b.key), key = `oc-${b.id}`;
    const head = `<div class="bill-sec-h"><h2 class="bl-rail-h" id="bl-org-h-${esc(b.id)}" data-ui>The organization's call</h2>` +
      `<span class="bl-note" data-ui>${k.admin() ? "You set this as an admin" : "Set by an admin"}</span></div>`;
    const open = `<section class="bill-sec bl-org" aria-labelledby="bl-org-h-${esc(b.id)}" data-k="bl-org" data-mark-scope>`;
    if (!k.admin()) {
      const fact = (label, v) => `<div class="bl-fact"><dt data-ui>${esc(label)}</dt><dd${v ? tag(src) : " data-ui"}>${esc(v || "None yet")}</dd></div>`;
      return open + head + `<dl class="bl-facts">` + fact("Position", pos ? posWord(pos.position) : "") +
        (pos && pos.basis ? fact("Basis", pos.basis) : "") + fact("Referral", B.referralText(rf)) + `</dl></section>`;
    }
    const d = drafts[b.key] || {};
    const pv = "pos" in d ? d.pos : pos ? pos.position : "", basis = "basis" in d ? d.basis : pos ? pos.basis : "";
    const secs = k.sections(), picks = (rf && rf.sections) || [], kind = (rf && rf.kind) || "comment", prop = proposed(b);
    return open + head + `<div class="bl-call">` +
      pickRow("Position", `${key}-pos`, 'data-desk-set="position"', [{ value: "", label: "No position" }, ...B.POSITIONS], pv, src) +
      `<div class="bl-call-note"><label class="bl-call-k" for="${esc(key)}-basis" data-ui>Basis</label>` +
      `<textarea class="bl-call-ta" id="${esc(key)}-basis" data-desk-basis data-src="${esc(src)}" rows="2" maxlength="500" placeholder="Why the organization takes this position. A position saves once it has a basis.">${esc(basis || "")}</textarea></div>` +
      (pv && !String(basis || "").trim() ? `<p class="bl-call-hint" data-ui>Add the basis to save the position.</p>` : "") +
      (secs.length
        ? pickRow("Referral", `${key}-kind`, 'data-desk-set="ref-kind"', B.KINDS, kind, src) +
          `<fieldset class="bl-call-set"><legend class="bl-call-k" data-ui>Refer to</legend>` +
          secs.map((x, i) => checkRow(x.name, `${key}-sec-${i}`, `data-desk-set="ref-section" value="${esc(x.id)}"`, picks.includes(x.id), src)).join("") + `</fieldset>` +
          (kind === "comment" ? `<div class="bl-call-row"><label class="bl-call-k" for="${esc(key)}-by" data-ui>Reply by</label><span class="bl-call-v"${tag(src)}><input class="bl-call-date" type="date" id="${esc(key)}-by" data-desk-set="respond" value="${esc((rf && rf.respondBy) || "")}"></span></div>` : "") +
          (prop.length ? `<p class="bl-call-hint"${tag(k.SRC)}>Reviewers proposed ${esc(andList(prop))}.</p>` : "")
        : "") +
      `<p class="bl-vh" data-ui>${esc([pos ? `Position: ${posWord(pos.position)}` : "No position", B.referralText(rf)].filter(Boolean).join(". "))}</p>` +
      `</div></section>`;
  };
  /* an admin's change to the organization's call: a position saves with its basis, a referral on every change */
  B.deskCall = async (b, root, what) => {
    const k = DK();
    if (!k || !k.admin() || !B.onDesk(b)) return null;
    const q = (sel) => root.querySelector(sel);
    if (what === "position" || what === "basis") {
      const sel = q('[data-desk-set="position"]'), dr = drafts[b.key] || {}, now = k.position(b.key);
      const pos = sel ? sel.value || "" : "pos" in dr ? dr.pos : now ? now.position : "";
      const basis = String((q("[data-desk-basis]") || {}).value || "").trim();
      drafts[b.key] = { pos, basis };
      const cur = k.position(b.key);
      if (!pos && !cur) { delete drafts[b.key]; return null; }
      if (pos && !basis) return null;
      if (cur && pos === cur.position && basis === cur.basis) { delete drafts[b.key]; return null; }
      const r = await k.setPosition(b.key, pos || null, basis.slice(0, 500));
      if (r.ok) delete drafts[b.key]; else if (r.error !== "feature_not_entitled" && ui.toast) ui.toast("The position did not save. Try again.");
      return r;
    }
    const picks = [...root.querySelectorAll('[data-desk-set="ref-section"]')].filter((x) => x.checked).map((x) => x.value);
    const kind = (q('[data-desk-set="ref-kind"]') || {}).value || "comment";
    const by = kind === "comment" ? (q('[data-desk-set="respond"]') || {}).value || null : null;
    const r = await k.setReferral(b.key, { sections: picks, kind, respondBy: by });
    if (!r.ok && r.error !== "feature_not_entitled" && ui.toast) ui.toast("The referral did not save. Try again.");
    return r;
  };

  /* W105B: the inspector's one position picker on a desk admin's seat: a pill sets the organization's position (it saves
     once it has a basis); a section pill refers the bill there, keeping the referral's kind and reply day */
  B.deskPick = async (b, root, what, val) => {
    const k = DK();
    if (!k || !k.admin() || !B.onDesk(b)) return null;
    if (what === "orgpos") {
      const cur = k.position(b.key), d = drafts[b.key] || {};
      const was = "pos" in d ? d.pos : cur ? cur.position : "";
      const pos = was === val ? "" : val;
      const el = root.querySelector("[data-desk-basis]");
      const basis = String((el ? el.value : "basis" in d ? d.basis : cur ? cur.basis : "") || "").trim();
      drafts[b.key] = { pos, basis };
      if (!pos && !cur) { delete drafts[b.key]; return null; }
      if (pos && !basis) return null;
      if (cur && pos === cur.position && basis === cur.basis) { delete drafts[b.key]; return null; }
      const r = await k.setPosition(b.key, pos || null, basis.slice(0, 500));
      if (r.ok) delete drafts[b.key]; else if (r.error !== "feature_not_entitled" && ui.toast) ui.toast("The position did not save. Try again.");
      return r;
    }
    const rf = k.referral(b.key) || {}, set = new Set(rf.sections || []);
    if (set.has(val)) set.delete(val); else set.add(val);
    const kind = rf.kind || "comment";
    const r = await k.setReferral(b.key, { sections: [...set], kind, respondBy: kind === "comment" ? rf.respondBy || null : null });
    if (!r.ok && r.error !== "feature_not_entitled" && ui.toast) ui.toast("The referral did not save. Try again.");
    return r;
  };

  /* SG.ui.billsOthers(bill): teammates' reviews. On the live desk, the organization's members' saved reviews; otherwise
     the ones the clock has reached (Demo: fictional reviewers, real bills) */
  ui.billsOthers = (b, o = {}) => {
    const list = B.others(b), desk = B.onDesk(b);
    if (!list.length) return "";
    /* o.inspector: under the note in the bill page's inspector, a quiet list with a small heading (no card in a card) */
    return `<section class="${o.inspector ? "bi-team " : "bill-sec "}bl-oth" aria-labelledby="bl-oth-h-${esc(b.id)}" data-k="bl-oth" data-mark-scope>` +
      `<div class="${o.inspector ? "bi-sub" : "bill-sec-h"}"><h${o.inspector ? 3 : 2} class="${o.inspector ? "bi-k" : "sg-sec"}" id="bl-oth-h-${esc(b.id)}" data-ui>Team reviews</h${o.inspector ? 3 : 2}>${desk ? "" : ui.flag("demo", { inline: !!o.inspector })}</div>` +
      `<ul class="bl-oth-list">${list.map((r) =>
        `<li class="bl-oth-i"${tag(r.src)}><span class="bl-oth-h"><span class="bl-oth-n"${tag(r.by)}>${esc(r.mate ? r.mate.name : "A teammate")}</span>` +
        `<span class="bl-oth-d"${tag(r.src)}>${esc(SG.time.dateTime(r.at))}</span></span>` +
        `<span class="bl-oth-a"${tag(r.src)}>${esc(B.actionText(r) || (desk ? "Read it, no call yet" : ""))}</span>` +
        (r.note ? `<p class="bl-oth-t"${tag(r.src)}>${esc(r.note)}</p>` : "") + `</li>`).join("")}</ul></section>`;
  };

  /* ---------- kit entries: real records at the kit's clock ---------- */
  const kit = SG.kit;
  if (kit && typeof kit.add === "function") {
    const page = (html) => `<div class="bill bill-kit">${html}</div>`;
    const hb = () => B.get("HB1001");
    kit.add({ id: "bills-row", group: "Blocks", name: "Bills list row", frame: "phone",
      helper: "SG.ui.billsRow(bill, {filed}) · SG.ui.billsMeter(bill, {labels}) · SG.lane.bills.all() · the Bills place (#/bills)",
      variants: ["number, title, where it stands and the sponsor", "your call or Needs review on your list (Demo)", "your status", "AI analysis mark"],
      demo: () => `<div class="bl-list sg-list">${["HB1001", "2026F:HB1103", "2026F:SR38"].map((k) => B.get(k)).filter(Boolean).map((b) => ui.billsRow(b, { filed: true })).join("")}</div>` });
    kit.add({ id: "bills-analysis", group: "Blocks", name: "Bill AI analysis", frame: "phone",
      helper: "SG.ui.billsAnalysis(bill, model) · labelled AI analysis, every sentence cites its section and line",
      variants: ["lead from the title and the effective dates", "what the text does, cited", "who it reaches", "not in the text", "the twin"],
      demo: () => { const b = hb(); return page(b ? ui.billsAnalysis(b, B.model(b)) : ""); } });
    kit.add({ id: "bills-review", group: "Blocks", name: "Bill review", frame: "phone",
      helper: "SG.ui.billsReview(bill) · SG.ui.billsOthers(bill) · SG.ui.billsOrgCall(bill) (the organization's position and referral, live desk only) · SG.ui.billsInspector(bill, {m, outside, rows}) (the bill page's Review inspector, every session) · SG.lane.bills.setMine(bill, patch)",
      variants: ["action, sections, for comment or information, note, needs discussion", "teammates' reviews (Demo)", "signed in to an organization: saves to its desk, names the lane, the organization's call", "the bill page's inspector for a bill from another session (#/bill/2027R:SB2)"],
      demo: () => { const b = hb(), o = B.get("2027R:SB2"); return page((b ? ui.billsReview(b) + ui.billsOthers(b) : "") + (o ? ui.billsInspector(o) : "")); } });
    kit.add({ id: "bills-peek", group: "Blocks", name: "Bills preview pane", frame: "phone",
      helper: "SG.ui.billsPeek(bill) · beside the Bills list from 1100 wide · Read the bill opens the text with your markup",
      variants: ["what it is, where it stands, the AI lead", "tags and status you can change here", "Read the bill, Bill page, Official PDF"],
      demo: () => { const b = hb(); return `<div class="bl-peek">${ui.billsPeek(b)}</div>`; } });
    kit.add({ id: "bills-markup", group: "Blocks", name: "Reader markup", frame: "phone",
      helper: "SG.ui.billsMarkup(bill, {open, text}) · inside the reader (SG.lane.bill.readerHost) · SG.lane.bills.markLine(bill, at)",
      variants: ["folded to one line in a narrow reader", "open: status, tags, review, marked lines", "a column beside the text when wide"],
      demo: () => { const b = hb(); return page(b ? `<div class="bl-mkp-kit">${ui.billsMarkup(b, { open: true })}</div>` : ""); } });
  }
})();
