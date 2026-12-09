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

  /* W106J: a member's alert channels read as one quiet line ("Email alerts", "Email and push alerts", "Custom"), not a
     row of four grey pills; the channels themselves stay in Alert settings. A channel the service blocked says so */
  const CH = [["email", "email"], ["sms", "text"], ["push", "push"]];
  const alertWords = (m) => {
    const c = m.channels || null, st = String(m.status || "");
    if (!c && !st) return "";
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const on = c ? CH.filter(([k]) => c[k] && c[k].ready && !c[k].blocked).map(([, w]) => w) : [];
    const blocked = c ? CH.filter(([k]) => c[k] && c[k].blocked).map(([k, w]) => (k === "email" ? "email suppressed" : `${w} opted out`)) : [];
    const list = on.length ? `${on.length > 1 ? `${on.slice(0, -1).join(", ")} and ${on[on.length - 1]}` : on[0]} alerts` : c && !blocked.length ? "in-app alerts only" : "";
    const parts = [list ? esc(cap(list)) : "", ...blocked.map((b) => `<span class="tm-mem-alt-x">${esc(cap(b))}</span>`),
      st === "custom" ? "Custom" : st === "admin_set" ? "Set by an admin" : ""].filter(Boolean);
    return parts.length ? parts.join('<span aria-hidden="true"> · </span>') : "";
  };
  const calmRow = (m, html) => {
    const w = alertWords(m);
    if (!w) return html;
    const line = `<span class="tm-mem-alt" data-tm-alerts${tag(m.src)}>${w}</span>`;
    return html.replace(/<\/span>(<span class="tm-mem-acts">|<p class="tm-mem-err")/, `${line}</span>$1`);
  };
  /* Members: every member with their access, and the search box once the list is longer than a screen's glance */
  const membersSec = (a) => {
    const q = L.accessQuery().trim().toLowerCase(), busyErr = (m) => ({ admin: a.admin, error: L.accessErr(m.uid), link: L.accessLink(m.uid) });
    const rows = a.members.map((m) => calmRow(m, ui.teamMember({ ...m, status: "", channels: null }, { ...busyErr(m), lead: L.lead(m), hidden: !!q && `${m.name} ${m.email}`.toLowerCase().indexOf(q) < 0 }))).join("");
    const search = a.members.length > 5 ? `<label class="tm-q"><span class="tm-vh" data-ui>Search members</span>${ui.icon("search", "tm-q-i")}` +
      `<input class="sg-input tm-q-in" type="search" data-tm-q placeholder="Search members" autocomplete="off" spellcheck="false" value="${esc(L.accessQuery())}"></label>` : "";
    return L.sec("Members", `${search}<ul class="tm-people sg-list tm-rows tm-mems">${rows}</ul>`, { key: "members", flag: demo(), aside: `<span class="tm-sec-n"${tag(a.src)}>${a.members.length}</span>` });
  };
  /* Pending invitations: who was asked in and has not joined yet */
  const invitesSec = (a) => (a.invitations.length
    ? L.sec("Pending invitations", `<ul class="sg-list tm-rows tm-invs">${a.invitations.map((x) => ui.teamInvite(x, { admin: a.admin, busy: L.inviteBusy(x.id), error: L.inviteErr(x.id) })).join("")}</ul>`,
      { key: "invites", flag: demo(), aside: `<span class="tm-sec-n"${tag(a.src)}>${a.invitations.length}</span>` })
    : "");
  /* W106F: Outside reviewers, read only: each review link sent, to whom, for which bill, when, and where it stands */
  const reviewersSec = () => {
    if (!can("feedback")) return "";
    const log = L.reviewLog();
    const to = ["#/reviews", "#/feedback"].find((h) => allow(h));
    const body = log.length ? `<ul class="sg-list tm-rows tm-rvs" data-tm-rvs>${log.map((x) => ui.teamReviewer(x)).join("")}</ul>`
      : `<p class="tm-none" data-tm-rvs-none data-ui>No review links sent yet.</p>`;
    return L.sec("Outside reviewers", body, { key: "reviewers", flag: demo() && log.length ? "demo" : null,
      aside: (log.length ? `<span class="tm-sec-n"${tag(log.map((x) => x.src))}>${log.length}</span>` : "") + (to ? `<a class="pg-sec-link" href="${to}" data-ui>All reviews</a>` : "") });
  };
  /* W106H: the addresses outside the organization that get its watch-list alerts (not review links: those are Outside
     reviewers above). No such address, no section */
  const touchingSec = (a) => {
    const rec = a.recipients.map((r) => `<li class="tm-tch"${tag(r.src)}><span class="tm-ini-pend" aria-hidden="true">${ui.icon("bell")}</span>` +
      `<span class="tm-tch-t"><span class="tm-tch-n"${tag(r.src)}>${esc(r.email)}</span>` +
      (r.lists && r.lists.length ? `<span class="tm-tch-m"${tag(r.src)}>${esc(r.lists.join(", "))}</span>` : "") + `</span></li>`).join("");
    if (!rec) return "";
    return L.sec("Outside alert recipients", `<ul class="sg-list tm-rows tm-tchs" data-tm-tch="recipients">${rec}</ul>`,
      { key: "touching", flag: demo() ? "demo" : null, aside: `<span class="tm-sec-n"${tag(a.recipients.map((r) => r.src))}>${a.recipients.length}</span>` });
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
  const TABS = [["members", "Members"], ["counts", "Counts"], ["discussion", "Discussion"], ["reviews", "Outside reviews"], ["clips", "Saved"]];
  const tabs = (html) => {
    const on = TABS.filter(([k]) => html.indexOf(`data-tm-sec="${k}"`) > -1);
    return on.length > 1 ? `<nav class="tm-tabs" aria-label="Sections">${on.map(([k, t0]) => [k, t0]).map(([k, t], i) => `<button type="button" class="tm-tab${i ? "" : " tm-tab-on"}" data-act="tm-jump" data-jump="${k}" data-ui>${esc(t)}</button>`).join("")}</nav>` : "";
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
  /* W106H: what the team saved. Clips live in Watch (My Clips, the clip service's list); the cards this browser used to
     keep are retired, so the page no longer lists them (they stay in storage untouched) */
  const clipsSaves = () => {
    const rows = L.saved().map((s) => L.savedRow(s)).filter(Boolean);
    if (!rows.length) return "";
    return L.sec("Saved", ui.feed(rows, { label: "Saved by the team" }), { key: "clips", aside: `<span class="tm-sec-n"${tag(L.saved().map((s) => s.src))}>${rows.length}</span>` });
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
    const a = L.access(), access = `${membersSec(a)}${invitesSec(a)}${reviewersSec()}${touchingSec(a)}`;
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
  /* W106J: the access card reads the three tiers: Admins, Team Leaders (members with chosen lists) and Outside
     Reviewers (people sent a review link, who are not members), then the invitations still out */
  const accessSummary = (a) => {
    const admins = a.members.filter((m) => m.role === "Admin").length;
    const leaders = a.members.filter((m) => m.role === L.LEADER).length;
    const log = can("feedback") ? L.reviewLog() : [];
    const outside = new Set(log.map((x) => String(x.email || x.name || x.id || "").toLowerCase()).filter(Boolean)).size;
    const r = (k, v, one, many, src) => `<div class="tm-acc-r"><dt data-ui>${esc(v === 1 ? one : many)}</dt><dd${tag(src)} data-acc="${k}">${v}</dd></div>`;
    return `<dl class="tm-acc">${r("admins", admins, "Admin", "Admins", a.src)}${r("leaders", leaders, "Team Leader", "Team Leaders", a.src)}` +
      (can("feedback") ? r("reviewers", outside, "Outside Reviewer", "Outside Reviewers", log.map((x) => x.src)) : "") +
      `${r("invites", a.invitations.length, "Pending invite", "Pending invites", a.src)}</dl>` +
      (a.admin ? `<a class="pg-sec-link tm-acc-l" href="#/settings?section=alerts&amp;tab=org" data-ui>Org alert defaults</a>` : "");
  };
  /* desktop: the day's counts, then who can get into this account */
  const teamRail = () => {
    const a = L.access();
    return `<div class="tm-railp" data-mark-scope>${today()}${ui.panel({
      title: "Account access", cls: "tm-acc-p", flag: demo(), body: accessSummary(a),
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
          "tm-lead": (el) => L.openLead(el, el.getAttribute("data-uid"), repaint),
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
