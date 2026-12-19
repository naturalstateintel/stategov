/* Read-only index for first sign-in. Keep the order of onboarding.choices()
   for ties. Its prewritten subtitles can mention bills outside the selection,
   so neither search nor evidence uses those lines. Rebuild on scope changes. */
(function () {
  "use strict";
  const SG = window.SG;
  const issues = [
    ["education", "Education", /\b(education(al)?|schools?|teachers?|students?|universit(y|ies)|colleges?)\b/i],
    ["jobs", "Jobs", /\b(jobs?|employment|workforce|unemployment|wages?|apprenticeships?)\b/i],
    ["taxes", "Taxes", /\b(tax(es|ation|able)?|taxpayers?)\b/i],
    ["land", "Land use", /\b(land use|zoning|rezoning|annexation|eminent domain)\b/i],
    ["health", "Health", /\b(health(care)?|medicaid|hospitals?|physicians?|pharmac(y|ies))\b/i],
    ["housing", "Housing", /\b(housing|tenants?|landlords?|evictions?|mortgages?)\b/i],
  ];
  const roles = new Map([["chair", "Chair"], ["co_chair", "Co-chair"], ["vice_chair", "Vice chair"], ["member", "Member"]]);
  const normalize = value => String(value || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/\bsenate bill\b/g, "sb").replace(/\bhouse bill\b/g, "hb")
    .replace(/\b([hs](?:b|r|jr|cr|mr)) (\d+)/g, "$1$2")
    .replace(/\bsenator\b/g, "sen").replace(/\brepresentative\b/g, "rep")
    .replace(/\bdist\b/g, "district").replace(/\bcounties\b/g, "county")
    .replace(/\btaxes\b/g, "tax").replace(/\bjobs\b/g, "job")
    .replace(/\balc\b/g, "legislative council").replace(/\bjbc\b/g, "joint budget");

  function build(choices) {
    const { ids } = SG.ui;
    const groups = new Map(), people = new Map(), sponsors = new Map(), bySponsor = new Map();
    const live = SG.liveSession();
    const available = row => row && SG.can(row.group.toLowerCase()) && (row.group !== "Bills" ||
      (!SG.isHiddenBill(row.ref) && !SG.hidesSession(row.ref.split(":")[1])));
    const rows = group => groups.get(group) || [];
    const committees = new Map(SG.can("committees") ? SG.db.committees().map(c => [c.id, c]) : []);
    for (const row of choices.values()) {
      if (!available(row)) continue;
      const p = row.person, c = committees.get(row.ref);
      if (p?.name) people.set(p.name, people.has(p.name) ? null : row);
      const name = normalize(row.name);
      const number = row.group === "Bills" && name.match(/^[a-z]+(\d+)$/)?.[1];
      const detail = [number, row.title, row.keywords, row.catalog?.sponsor, p?.name,
        p?.district_label, c?.name, c?.chamber_name].filter(Boolean).join(" ");
      const words = (name + " " + normalize(detail)).split(" ");
      const topics = row.group === "Bills" ? issues.filter(([, , re]) => re.test(row.title)).map(([id]) => id) : [];
      if (!groups.has(row.group)) groups.set(row.group, []);
      rows(row.group).push({ row, name, words, topics, alias: number || normalize(p?.name) });
    }

    for (const { row } of rows("Bills")) {
      // Only today's roster can disambiguate a current catalog name. Never
      // attribute archived bills to today's members by name alone.
      const b = row.catalog ? null : SG.db.bill(row.ref);
      const lead = b?.ref === row.ref ? b.lead_sponsor : null;
      const person = lead ? choices.get(lead.id) :
        live && row.ref.split(":")[1] === live && people.get(row.catalog?.sponsor);
      if (person?.group !== "People" || !available(person)) continue;
      const proof = ids(lead ? lead.src : row.catalog.src);
      if (!proof.length) continue;
      sponsors.set(row.ref, { person, proof });
      if (!bySponsor.has(person.ref)) bySponsor.set(person.ref, []);
      bySponsor.get(person.ref).push(row);
    }

    function search(group, query, topicId) {
      const text = normalize(query), terms = text ? text.split(" ").map(t => ({ t, exact: /\d$/.test(t) })) : [];
      const exact = [], prefix = [], rest = [];
      for (const { row, name, alias, words, topics } of rows(group)) {
        if (topicId && !topics.includes(topicId)) continue;
        if (!terms.every(term => words.some(w => term.exact ? w === term.t : w.startsWith(term.t)))) continue;
        if (!available(row)) continue;
        if (text && (name === text || alias === text)) exact.push(row);
        else if (name.startsWith(text) || alias.startsWith(text)) prefix.push(row);
        else rest.push(row);
      }
      return exact.concat(prefix, rest);
    }

    // Load only the selected public record. The roster, not attendance or
    // a committee mention in a title, establishes membership in either direction.
    function memberships(row) {
      const isCommittee = row.group === "Committees", group = isCommittee ? "People" : "Committees";
      if (!rows(group).length || !SG.can(group.toLowerCase())) return [];
      const record = isCommittee ? SG.db.committee(row.ref) : SG.db.person(row.ref);
      if (record?.id !== row.ref) return [];
      const out = [];
      for (const entry of (isCommittee ? record.roster : record.committees) || []) {
        const other = choices.get(entry.id), role = roles.get(entry.role), proof = ids(entry.src);
        if (other?.group === group && available(other) && role && proof.length) {
          out.push({ ref: other.ref, reason: role + " · " + row.name, src: ids(proof, row.titleSrc, other.titleSrc) });
        }
      }
      return out;
    }

    function related(ref) {
      const row = choices.get(ref), out = [];
      if (!available(row)) return out;
      if (row.group === "Committees") return memberships(row);
      const lead = sponsors.get(ref), person = lead?.person || row;
      if (!available(person)) return out;
      if (lead) out.push({ ref: person.ref, reason: "Sponsors " + row.name, src: ids(lead.proof, person.titleSrc) });
      for (const bill of bySponsor.get(person.ref) || []) {
        if (bill.ref === ref || !available(bill)) continue;
        out.push({ ref: bill.ref, reason: lead ? "Also sponsored by " + person.name : "Sponsors " + bill.name,
          src: ids(lead?.proof, sponsors.get(bill.ref).proof, person.titleSrc) });
      }
      return row.group === "People" ? out.concat(memberships(row)) : out;
    }

    function nextMeeting(ref) {
      const row = choices.get(ref);
      if (row?.group !== "Committees" || !available(row) || !SG.can("hearings")) return null;
      const now = SG.clock.now();
      let next = null, earliest = Infinity;
      for (const h of SG.db.hearings({ from: new Date(now).toISOString() })) {
        const at = Date.parse(h.scheduled?.at);
        if (h.status === "upcoming" && at >= now && at < earliest && h.committees.some(c => c.id === ref)
            && ids(h.scheduled.src).length) {
          next = h;
          earliest = at;
        }
      }
      return next;
    }

    return {
      get topics() {
        const counts = new Map();
        for (const { row, topics } of rows("Bills")) {
          if (available(row)) for (const id of topics) counts.set(id, (counts.get(id) || 0) + 1);
        }
        return issues.map(([id, label]) => ({ id, label, count: counts.get(id) })).filter(t => t.count);
      },
      search, related, nextMeeting,
    };
  }
  SG.startRecords = { build };
})();
