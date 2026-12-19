/* Read-only first-list suggestions from current-session public records. The
   objective stays in this call. No profile, workspace text or list reads. */
(function () {
  "use strict";
  const SG = window.SG;
  // Give each example an honest preview. Only offer it if a current title
  // supports the entire phrase, and avoid repeating examples for the same bill.
  const prompts = [
    ["Track school instruction", "School instruction"],
    ["Track county funding", "County funding"],
    ["Follow land use", "Land use"],
    ["Watch jobs legislation", "Jobs"],
    ["Monitor endowments", "Endowments"],
    ["Track hospital funding", "Hospital funding"],
    ["Monitor Medicaid", "Medicaid"],
    ["Watch housing costs", "Housing costs"],
    ["Track transportation", "Transportation"],
    ["Follow education", "Education"],
    ["Monitor taxes", "Taxes"],
  ];
  const ignore = new Set(("a an the and or to for by at in of into with on from my our your their me us i we please help need want like " +
    "what how that these which all any about related relating impact impacts affecting affects changes change " +
    "acts act bills bill legislation proposals proposal legislative arkansas state this session law laws " +
    "follow following track tracking watch watching monitor monitoring support oppose protect preserve keep eye " +
    "concerning show find list see sponsor sponsored sponsors").split(" "));
  const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").toLowerCase();
  const key = word => {
    const w = fold(word);
    if (w === "educational") return "education";
    if (w === "taxation") return "tax";
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 4 && /(x|ch|sh|ss|z)es$/.test(w)) return w.slice(0, -2);
    return w.length > 3 && !/(ss|is|us)$/.test(w) ? w.replace(/s$/, "") : w;
  };
  const words = s => String(s || "").match(/[a-z0-9'’]+/gi) || [];
  const terms = text => [...new Set(words(text).filter(w => !ignore.has(fold(w))).map(key))];
  const personal = "Session priorities";
  const none = () => ({ name: personal, matches: [], partial: [] });
  const isGeneric = t => SG.lane.college.isGenericTerm({ t });

  function build(choices, records = SG.startRecords.build(choices)) {
    const session = SG.liveSession();
    const { ids } = SG.ui;
    const eligible = row => session && row.ref.startsWith("bill:" + session + ":") &&
      !SG.isHiddenBill(row.ref) && !SG.hidesSession(session);
    const index = records.search("Bills", "").filter(eligible).flatMap(row => {
      const src = ids(row.titleSrc);
      if (!src.length) return [];
      const title = new Map(words(row.title).map(w => [key(w), w]));
      return [{ row, src, title }];
    });

    // Use the same sponsor links as the record picker, including its ambiguity,
    // source and permission checks. A role choice alone is never an identity.
    function sponsored(ref) {
      const person = choices.get(ref);
      if (!SG.can("people") || person?.group !== "People") return null;
      const links = records.related(ref).filter(link => choices.get(link.ref)?.group === "Bills");
      return { person, proof: new Map(links.map(link => [link.ref, link.src])) };
    }

    function match(value, { sponsorRef } = {}) {
      if (!SG.can("bills") || !session || SG.liveSession() !== session) return none();
      const query = fold(value).trim();
      // Never suggest a positive match for an exclusion or an archived reference.
      if (/\b(exclude|excluding|except|without|not|omit|ignore|dont)\b/.test(query)) return none();
      const numbers = query.replace(/\bsenate bill\b/g, "sb").replace(/\bhouse bill\b/g, "hb");
      const named = [...numbers.matchAll(/\b([hs])\.?\s*(b|jr|cr|mr|r)\.?\s*(?:no\.?\s*)?[-#]?\s*0*(\d{1,5})\b/g)]
        .map(m => (m[1] + m[2] + m[3]).toUpperCase());
      if (named.length && [...query.matchAll(/\b(20\d\d[a-z0-9]*)\b/g)].some(m =>
        m[1].length === 4 ? !session.startsWith(m[1]) : session !== m[1].toUpperCase())) return none();

      // A named sponsor may be typed, but ambiguous names must not select one
      // legislator arbitrarily. Restrict the entire query to the matching name.
      let sponsor = sponsorRef ? sponsored(sponsorRef) : null;
      if (sponsorRef && !sponsor) return none();
      const who = query.replace(/\b(bills?|sponsored|by|from|track|follow|watch|legislation|all)\b/g, " ").trim();
      const subject = terms(query);
      let byName = false;
      if (who && !named.length && SG.can("people")) {
        const people = records.search("People", who);
        if (people.length === 1) {
          const p = people[0];
          const name = fold(p.person?.name || p.name).replace(/\s+/g, " ");
          const target = who.replace(/^(sen|senator|representative|rep)\.?\s+/, "").replace(/\s+/g, " ");
          if (target === name || target === name.split(" ").pop()) {
            if (sponsorRef && sponsorRef !== p.ref) return none();
            sponsor = sponsored(p.ref);
            byName = true;
          }
        }
      }
      if (!subject.length && !named.length && !sponsor) return none();
      const direct = [], related = [];
      const specific = subject.some(t => !isGeneric(t));
      for (const { row, src, title } of index) {
        if (!eligible(row)) continue;
        const ref = row.ref, proof = sponsor?.proof.get(ref);
        if (sponsor && !proof) continue;
        const hit = { row, ref, src: proof ? ids(src, proof) : src };
        if (named.length) {
          if (named.includes(row.name)) direct.push({ ...hit, reason: "Named in your goal" });
        } else if (sponsor && (byName || !subject.length)) {
          direct.push({ ...hit, reason: "Sponsored by " + sponsor.person.name });
        } else {
          const found = subject.filter(t => title.has(t));
          if (!found.length || (specific && found.every(isGeneric))) continue;
          // Quote only actual words in the published title, including their
          // original spelling. A nearby bill is never a claim about an effect.
          const quote = found.slice(0, 2).map(t => "“" + title.get(t) + "”").join(" and ");
          const entry = { ...hit, reason: "Title mentions " + quote };
          if (found.length === subject.length) direct.push(entry);
          else related.push({ entry, count: found.length });
        }
      }
      const recent = (a, b) => String(b.row.catalog?.filed || "").localeCompare(String(a.row.catalog?.filed || ""));
      direct.sort(recent);
      related.sort((a, b) => b.count - a.count || recent(a.entry, b.entry));
      // Never copy a private goal or client name into a potentially shared title.
      let name = personal;
      if (direct.length) {
        if (named.length) name = direct.length === 1 ? direct[0].row.name : "Selected bills";
        else if (sponsor && (byName || !subject.length)) name = "Sponsored bills";
        else name = prompts.find(([prompt]) => terms(prompt).every(t => subject.includes(t)))?.[1] || personal;
      }
      return { name, matches: direct, partial: related.map(item => item.entry) };
    }

    function examples() {
      const shown = new Set(), out = [];
      for (const [query] of prompts) {
        const { matches } = match(query);
        if (!matches.some(m => !shown.has(m.ref))) continue;
        matches.forEach(m => shown.add(m.ref));
        out.push({ label: query, query, count: matches.length });
        if (out.length === 5) break;
      }
      return out;
    }
    return { match, get examples() { return examples(); } };
  }

  SG.goalMatch = { build };
})();
