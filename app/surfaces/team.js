/* Team: what the firm is counting, saving and reporting this week. Routes: /team, /team/clips
   The firm, its people, notes and saves are fictional demo records (SG.db.team); every bill, vote and
   moment they point at is the public record. Blocks come from components/team.js (SG.ui.team*). */
(function () {
  "use strict";
  const SG = window.SG, ui = SG.ui, L = SG.lane.team;
  const esc = (s) => (SG.esc ? SG.esc(s) : String(s == null ? "" : s));
  const ids = (...x) => ui.ids(...x);
  const tag = (...x) => { const l = ids(...x); return l.length ? ` data-src="${esc(l.join(" "))}"` : " data-ui"; };
  const can = (k) => (SG.can ? SG.can(k) : true);
  const allow = (h) => !h || !(SG.features && SG.features.routeAllowed) || SG.features.routeAllowed(h);
  /* the sample account's team is demo records; a signed-in reader's is their own organization, with no Demo flag */
  const demo = () => (L.account() ? null : "demo");
  /* W54A: on the sample account a legislator, a reporter or one person sees the team without the firm's name.
     W57A: there are no clients; every seat's lists are its watch lists */
  const seat = () => { try { return SG.lane.onboarding.current().id || "lobbyist"; } catch (e) { return "lobbyist"; } };
  const firmSeat = () => !!L.account() || seat() === "lobbyist" || seat() === "organization";
  const SEAT_TITLE = { legislator: "Your office", reporter: "Your team", solo: "Your team" };

  /* ---------- #/team ---------- */
  /* the kicker: plain counts (the kit's .pg-kick-n lead, then .pg-kick-i parts): counts still open on the sample team,
     members, pending invites and alert recipients. L.landCount swaps .tm-intro-x's words when a count's vote lands */
  const intro = () => {
    const open = can("whip") ? openCounts() : [], a = L.access(), parts = [];
    if (open.length) {
      const said = SG.say && typeof SG.say.count === "function" ? SG.say.count(open, { key: "team-counts", one: "count open", many: "counts open" }) : "";
      parts.push(said || `<span${tag(open.map((e) => [e.assign && e.assign.src, e.count.src]))}>${open.length} ${open.length === 1 ? "count" : "counts"} open</span>`);
    }
    const n = (v, one, many) => `<span${tag(a.src)}>${v} ${v === 1 ? one : many}</span>`;
    parts.push(n(a.members.length, "member", "members"));
    if (a.invitations.length) parts.push(n(a.invitations.length, "pending invite", "pending invites"));
    if (a.recipients.length) parts.push(n(a.recipients.length, "alert recipient", "alert recipients"));
    return parts.map((x, i) => `<span class="${i ? "pg-kick-i" : "pg-kick-n"}">${x}</span>`).join("");
  };
  /* the page's one filled action: Invite member for an admin (the sample firm's partner too); a member gets their alerts */
  const primary = () => (L.accessAdmin()
    ? ui.button("Invite member", { kind: "fill", icon: "plus", act: "tm-invite", attrs: 'aria-haspopup="dialog"' })
    : L.account() ? ui.button("Alert settings", { kind: "quiet", icon: "bell", href: "#/settings?section=alerts", cls: "tm-my-al" }) : "");
  /* the kit's head: the counts in the kicker, the firm's name as the title with the Demo flag */
  const page = (body) => {
    const f = firmSeat() ? L.firm() || {} : { name: SEAT_TITLE[seat()] || "Your team", src: null };
    return ui.page({
      title: f.name || "Your team", titleSrc: f.src, flag: demo(), titleAttrs: 'data-head="content"', cls: "tm tm-team", attrs: "data-mark-scope",
      kicker: `<span class="tm-intro-x">${intro()}</span>`,
      actions: primary(),
      body,
    });
  };

  /* counts in progress only: a count leaves the list once its vote lands (L.landCount plays that on screen) */
  const openCounts = () => L.counts().filter((e) => !e.count.result);

  /* Members: every member with their access, and the search box once the list is longer than a screen's glance */
  const membersSec = (a) => {
    const q = L.accessQuery().trim().toLowerCase(), busyErr = (m) => ({ admin: a.admin, error: L.accessErr(m.uid), link: L.accessLink(m.uid) });
    const rows = a.members.map((m) => ui.teamMember(m, { ...busyErr(m), hidden: !!q && `${m.name} ${m.email}`.toLowerCase().indexOf(q) < 0 })).join("");
    const search = a.members.length > 5 ? `<label class="tm-q"><span class="tm-vh" data-ui>Search members</span>${ui.icon("search", "tm-q-i")}` +
      `<input class="sg-input tm-q-in" type="search" data-tm-q placeholder="Search members" autocomplete="off" spellcheck="false" value="${esc(L.accessQuery())}"></label>` : "";
    return L.sec("Members", `${search}<ul class="tm-people sg-list tm-rows tm-mems">${rows}</ul>`, { key: "members", flag: demo(), aside: `<span class="tm-sec-n"${tag(a.src)}>${a.members.length}</span>` });
  };
  /* Pending invitations: who was asked in and has not joined yet */
  const invitesSec = (a) => (a.invitations.length
    ? L.sec("Pending invitations", `<ul class="sg-list tm-rows tm-invs">${a.invitations.map((x) => ui.teamInvite(x, { admin: a.admin, busy: L.inviteBusy(x.id), error: L.inviteErr(x.id) })).join("")}</ul>`,
      { key: "invites", flag: demo(), aside: `<span class="tm-sec-n"${tag(a.src)}>${a.invitations.length}</span>` })
    : "");
  /* Also touching this account: the addresses outside the organization that get its watch-list alerts, and its outside reviewers */
  const touchingSec = (a) => {
    const rec = a.recipients.map((r) => `<li class="tm-tch"${tag(r.src)}><span class="tm-ini-pend" aria-hidden="true">${ui.icon("bell")}</span>` +
      `<span class="tm-tch-t"><span class="tm-tch-n"${tag(r.src)}>${esc(r.email)}</span>` +
      (r.lists && r.lists.length ? `<span class="tm-tch-m"${tag(r.src)}>${esc(r.lists.join(", "))}</span>` : "") + `</span></li>`).join("");
    const rv = can("feedback") ? a.reviewers.map((r) => `<li class="tm-tch"${tag(r.src)}>${L.initials({ name: r.name, src: r.src }, { size: "md" })}` +
      `<span class="tm-tch-t"><span class="tm-tch-n"${tag(r.src)}>${esc(r.name)}</span>` +
      `<span class="tm-tch-m"${tag(r.src)}>${esc([r.email, r.bills ? `${r.bills} ${r.bills === 1 ? "bill" : "bills"}` : "", r.status].filter(Boolean).join(" · "))}</span></span>` +
      ui.button("View feedback", { kind: "quiet", size: "s", href: "#/feedback", cls: "tm-tch-go", aria: `View feedback from ${r.name}` }) + `</li>`).join("") : "";
    const body = rec || rv
      ? (rec ? `<div class="tm-sub-h"><h3 class="tm-sub" data-ui>Alert recipients</h3></div><ul class="sg-list tm-rows tm-tchs" data-tm-tch="recipients">${rec}</ul>` : "") +
        (rv ? `<div class="tm-sub-h"><h3 class="tm-sub" data-ui>Outside reviewers</h3></div><ul class="sg-list tm-rows tm-tchs" data-tm-tch="reviewers">${rv}</ul>` : "")
      : `<p class="tm-none" data-ui>No outside alert recipients or reviewers.</p>`;
    return L.sec("Also touching this account", body, { key: "touching", flag: demo() && (rec || rv) ? "demo" : null });
  };

  /* the college desk (components/college.js): shared with you, outside reviews, an organization's watch lists */
  /* a signed-in reader's desk is their own: no Demo flag on its sections, and no Watch lists section before the first list */
  const deskSec = (t, b, o = {}) => (L.account() ? (o.key === "lists" && !listCount() ? "" : L.sec(t, b, { ...o, flag: null })) : L.sec(t, b, o));
  const listCount = () => { try { return SG.lane.college.lists().length; } catch (e) { return 0; } };
  const desk = () => {
    const d = typeof ui.collegeTeam === "function" ? ui.collegeTeam(deskSec) : { shared: "", reviews: "", lists: "" };
    return { ...d, reviews: can("feedback") ? d.reviews || "" : "", lists: can("watch_lists") ? d.lists || "" : "" };
  };
  const org = () => !!(SG.lane && SG.lane.college && SG.lane.college.ready() && SG.lane.college.isOrg());
  /* redesign B: section tabs over the column, jumping to each section on the page */
  const TABS = [["members", "Members"], ["counts", "Counts"], ["discussion", "Discussion"], ["reviews", "Outside reviews"], ["clips", "Clips and saves"]];
  const tabs = (html) => {
    const on = TABS.filter(([k]) => html.indexOf(`data-tm-sec="${k}"`) > -1);
    return on.length > 1 ? `<nav class="tm-tabs" aria-label="Sections">${on.map(([k, t0], i) => [k, k === "clips" && !can("clips") ? "Saved" : t0]).map(([k, t], i) => `<button type="button" class="tm-tab${i ? "" : " tm-tab-on"}" data-act="tm-jump" data-jump="${k}" data-ui>${esc(t)}</button>`).join("")}</nav>` : "";
  };
  const bodyOf = (t, b) => b;
  /* Counts: one row per open count, its seat strip and holder */
  const countRows = () => {
    const list = can("whip") ? openCounts() : [];
    if (!list.length) return "";
    return L.sec("Counts", `<div class="sg-list tm-crows">${list.map((e) => ui.teamCountRow(e, { item: SG.say && typeof SG.say.item === "function" ? SG.say.item("team-counts") : "" })).join("")}</div>`, { key: "counts", aside: `<span class="tm-sec-n"${tag(list.map((e) => [e.assign && e.assign.src, e.count.src]))}>${list.length}</span>` });
  };
  /* Discussion: the team's notes and what was shared with you, in one thread */
  const discussion = (d) => {
    const ns = L.notes().map(ui.teamNote).join("");
    const sh = d.sharedBody || "";
    if (!ns && !sh) return "";
    return L.sec("Discussion", `<div class="tm-disc">${ns ? `<div class="sg-list tm-rows tm-notes">${ns}</div>` : ""}${sh ? `<div class="tm-disc-sh">${sh}</div>` : ""}</div>`, { key: "discussion" });
  };
  /* Clips and saves: two to cut, then what the team saved */
  const clipsSaves = () => {
    const mine = L.clips();
    const savedIds = new Set(L.saved().map((s) => s.ref));
    const list = !can("clips") ? [] : (mine.length ? mine : L.ready().filter((x) => !savedIds.has(x.moment.id))).slice(0, 2);
    const rows = L.saved().map((s) => L.savedRow(s)).filter(Boolean);
    if (!list.length && !rows.length) return "";
    const clipH = list.length ? `<div class="tm-sub-h"><h3 class="tm-sub">${mine.length ? "Your clips" : "Ready to clip"}</h3><span class="tm-sec-n"${tag(list.map((x) => x.src))}>${list.length}</span></div><div class="tm-clips">${list.map((x) => ui.teamClip(x)).join("")}</div>` : "";
    const savedH = rows.length ? `<div class="tm-sub-h"><h3 class="tm-sub">Saved</h3><span class="tm-sec-n"${tag(L.saved().map((s) => s.src))}>${rows.length}</span></div>${ui.feed(rows, { label: "Saved by the team" })}` : "";
    return L.sec(can("clips") ? "Clips and saves" : "Saved", clipH + savedH, { key: "clips", aside: can("clips") ? `<a class="pg-sec-link" href="#/team/clips" data-ui>All clips</a>` : "" });
  };
  /* the seat's watch lists (W57A: every seat, the firm too); none yet, no section */
  const seatLists = () => {
    const C = SG.lane && SG.lane.college;
    if (!C || !C.ready() || !can("watch_lists") || typeof ui.collegeListCard !== "function") return "";
    const ls = C.lists();
    return ls.length ? L.sec("Watch lists", `<div class="cd-lcs">${ls.map((l) => ui.collegeListCard(l)).join("")}</div>`,
      { key: "lists", cls: "tm-phone-only", flag: C.anyDemo(ls) ? "demo" : null, aside: `<a class="pg-sec-link" href="#/lists" data-ui>All</a>` }) : "";
  };
  const teamPage = () => {
    const d = desk();
    const raw = typeof ui.collegeTeam === "function" ? ui.collegeTeam(bodyOf) : {};
    d.sharedBody = raw.shared || "";
    const a = L.access(), access = `${membersSec(a)}${invitesSec(a)}${touchingSec(a)}`;
    let body;
    if (org()) body = `${access}${countRows()}${discussion(d)}${d.reviews}${d.lists}`;
    else body = `${access}${countRows()}${discussion(d)}${d.reviews}${clipsSaves()}${seatLists()}`;
    return page(`${tabs(body)}${body}<div data-rail-fold></div>`);
  };
  /* the rail's Today card: each open count's bill, where it stands and what comes next */
  const today = () => {
    const rows = (can("whip") ? openCounts() : []).map((e) => {
      const st = L.status(e.count.bill_ref) || {};
      if (!st.head) return "";
      const head = st.head;
      /* the first place this row may open: the live room, the count, then Bills; none open makes it a plain row */
      const to = [st.route, e.count.route, "#/bills"].find((h) => h && allow(h));
      return `<${to ? "a" : "div"} class="tm-today-r"${to ? ` href="${esc(to)}"` : ""}${tag(st.src)}><b>${esc(e.count.bill)}</b>` +
        `<span class="tm-today-h">${st.live ? ui.kind(head, { live: true, src: st.src }) : esc(head)}</span>` +
        (st.next ? `<span class="tm-today-n"${tag(st.next.src)}>${esc(st.next.text)}</span>` : "") + `</${to ? "a" : "div"}>`;
    }).join("");
    return rows ? ui.panel({ title: "Today", cls: "tm-today", body: `<div class="tm-today-l">${rows}</div>` }) : "";
  };
  /* desktop: the day's counts, then who can get into this account */
  const teamRail = () => {
    const a = L.access();
    return `<div class="tm-railp" data-mark-scope>${today()}${ui.panel({
      title: "Account access", cls: "tm-acc-p", flag: demo(), body: ui.teamAccessSummary(a, { admin: a.admin }),
    })}</div>`;
  };

  /* ---------- #/team/clips ---------- */
  const dayGroups = (items) => L.byDay(items).map((g) =>
    `<section class="tm-dayg"><div class="tm-day-h"><h3 class="tm-day"${tag(g.src)}>${esc(g.label)}</h3></div><div class="tm-clips">${g.items.map((x) => ui.teamClip(x)).join("")}</div></section>`).join("");
  const clipsPage = () => {
    const mine = L.clips(), all = L.ready();
    /* the way back is the shell's (SG.shell.back("#/team") in render) */
    const list = all.length ? dayGroups(all) : `<p class="tm-none" data-ui>No moments on your bills yet.</p>`;
    const body = `<section class="pg-sec tm-sec" data-tm-sec="ready" aria-label="Ready to clip">${list}</section>` +
      (mine.length ? L.sec("Your clips", dayGroups(mine), { key: "mine" }) : "");
    return ui.page({ title: "Ready to clip", flag: demo(), cls: "tm tm-cliplist", attrs: "data-mark-scope", body });
  };

  SG.surface("team", {
    routes: ["/team", "/team/clips"],
    render(route, root) {
      /* Clips walled off: #/team/clips opens the Team page */
      if (/\/clips$/.test(route.path) && can("clips")) {
        if (SG.shell && typeof SG.shell.back === "function") SG.shell.back("#/team");
        const page = L.mount(root, { build: () => clipsPage(), on: ["tick", "saved", "clips"] });
        return { title: "Ready to clip", tab: "team", cleanup: page.cleanup };
      }
      let page = null, landing = null;
      const repaint = () => page && page.paint(true);
      /* the tick that crosses a count's vote lands it on screen (rule 36); repaints wait until the card has left */
      const hold = (ev, e) => {
        if (landing) {
          if (ev === "tick" && e && e.now != null && SG.time.ms(e.now) < landing.at) { landing.stop(); landing = null; repaint(); }
          return true;
        }
        if (ev !== "tick") return false;
        const x = L.crossing(e);
        landing = x ? L.landCount(root, x, { intro, done: () => { landing = null; repaint(); } }) : null;
        return !!landing;
      };
      page = L.mount(root, {
        build: teamPage, rail: teamRail, hold, on: ["tick", "saved", "follows", "clips", "people:team", "college", "team:members", "team:access", "amend-alerts"],
        acts: {
          "tm-count-menu": (el) => L.openCountMenu(el),
          "tm-invite": (el) => L.openInvite(el, repaint),
          "tm-revoke": (el) => L.revoke(el),
          "tm-resend": (el) => L.resend(el),
          "tm-signin": (el) => L.signin(el),
          "tm-copy-link": (el) => L.copyLink(el),
          "tm-remove": (el) => L.openRemove(el, el.getAttribute("data-uid"), repaint),
          "tm-jump": (el) => {
            const sec = root.querySelector(`[data-tm-sec="${el.getAttribute("data-jump")}"]`);
            root.querySelectorAll(".tm-tab").forEach((x) => x.classList.toggle("tm-tab-on", x === el));
            if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
          },
        },
        input: (el) => {
          if (!el || !root.contains(el)) return;
          /* the search box filters the rows in place, so the caret never moves */
          if (el.hasAttribute("data-tm-q")) {
            const q = L.accessQuery(el.value).trim().toLowerCase();
            root.querySelectorAll("[data-tm-row]").forEach((r) => { r.hidden = !!q && (r.getAttribute("data-q") || "").indexOf(q) < 0; });
            return;
          }
          /* a role change: the select keeps focus through the repaint; a refusal puts the old role back with its reason */
          const uid = el.getAttribute("data-tm-role");
          if (uid == null) return;
          el.disabled = true;
          L.accessRole(uid, el.value).then(() => {
            repaint();
            const s = [...root.querySelectorAll("[data-tm-role]")].find((x) => x.getAttribute("data-tm-role") === uid);
            if (s) { try { s.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
          });
        },
      });
      /* one title (rule 39): the firm's name is the page's own h1 at every width; the shell folds it into the nav bar on scroll */
      return { title: "Team", tab: "team", cleanup: page.cleanup };
    },
  });
})();
