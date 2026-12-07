/* Stable URL slugs and whole-word rules. Bills may match several subjects.
   Only use the text on the bill record. An unmatched title has no inferred subject. */
(function () {
  "use strict";
  const rules = [
    ["taxation", "Taxation & Revenue", /tax(?:es|ation|able|payer[s]?)?|revenue stabilization|millage/],
    ["appropriations", "Appropriations & Budget", /(?:re)?appropriat(?:ions?|e|ed)|budget(?:ary)?|fiscal control|general improvement fund/],
    ["municipalities", "Municipalities", /municipal(?:ity|ities)?|cit(?:y|ies)|alderm[ae]n|mayors?|townships?|incorporated towns?/],
    ["counties", "Counties", /count(?:y|ies)|quorum courts?|justices? of the peace/],
    ["higher-education", "Higher Education", /higher education|universit(?:y|ies)|colleges?|postsecondary|endowments?|institutions? of higher learning/],
    ["k-12-education", "K-12 Education", /k[- ]?12|kindergarten|(?:public|charter|high|elementary|secondary|magnet) schools?|school (?:districts?|boards?|choice)|elementary and secondary education|educational freedom accounts?|department of education|teachers? retirement|school for mathematics|academ(?:y|ies)/],
    ["healthcare", "Healthcare", /health(?:care| care)?|medic(?:al|aid|are|ine)|hospitals?|physicians?|nurs(?:es?|ing)|pharmac(?:y|ies|ists?)|patients?|cancer|amyotrophic lateral sclerosis/],
    ["insurance", "Insurance", /insur(?:ance|ers?|ed)|underwriting/],
    ["agriculture", "Agriculture & Forestry", /agricultur(?:e|al)|forest(?:s|ry)?|livestock|farm(?:s|ers?|ing)?|poultry|timber/],
    ["utilities", "Utilities & Energy", /utilit(?:y|ies)|energy|electric(?:ity|al)?|power plants?|natural gas|public service commission|lineworkers?|generating arkansas jobs act/],
    ["transportation", "Transportation & Highways", /transportation|highways?|motor vehicles?|railroads?|aviation|trucking|drivers? licens(?:e|es|ing)/],
    ["real-estate", "Real Estate & Property", /real (?:estate|property)|property (?:tax|rights|interests)|residential property|homesteads?|land use|zoning|landlords?|tenants?|restrictive covenants?|eminent domain/],
    ["judiciary", "Courts & Judiciary", /(?<!quorum )courts?|public defenders?|judges?|judicial|judiciary|prosecut(?:ors?|ing attorneys?)|civil procedure/],
    ["public-safety", "Public Safety & Corrections", /public safety|correction(?:s|al)?|law enforcement|police|sheriffs?|prisons?|parole|criminal|sentencing|firefighters?|emergency management/],
    ["elections", "Elections & Ethics", /elections?|electoral|vot(?:ers?|ing)|ballots?|ethics|campaign finance|redistricting/],
    ["labor", "Labor & Workforce", /labor|workforce|wages?|employment|unemployment|workers?['’]? compensation|jobs/],
    ["commerce", "Business & Commerce", /business(?:es)?|commerce|corporations?|economic development|industrial development|small business/],
    ["banking", "Banking & Finance", /bank(?:s|ing)?|financial institutions?|credit unions?|securities|lending|consumer loans?/],
    ["environment", "Environment & Natural Resources", /environment(?:al)?|natural resources?|water (?:quality|usage|resources?)|pollution|conservation|game and fish|solid waste/],
    ["human-services", "Human Services", /human services|child (?:welfare|abuse|care|support)|foster care|developmental disabilities|food assistance|supplemental nutrition/],
    ["veterans", "Veterans & Military", /veterans?|military|national guard|armed forces/],
    ["state-agencies", "State Agencies & Procurement", /state agenc(?:y|ies)|procurement|state contracts?|department of transformation|boards and commissions|shared (?:administrative )?services|public servants?/],
    ["technology", "Technology & Telecom", /technolog(?:y|ies|ical)|telecom(?:munications?)?|broadband|cybersecurity|artificial intelligence|digital assets?|blockchain|data centers?/],
    ["alcohol-tobacco-gaming", "Alcohol, Tobacco & Gaming", /alcohol(?:ic)?|tobacco|liquor|vaping|casinos?|gaming|gambling|lotter(?:y|ies)/],
    ["constitutional-rules", "Constitutional & Rules", /constitution(?:al)?|rules of (?:the )?(?:house|senate|procedure)|joint rules|sine die|joint session|recesses of the|use of the chamber|introduction of a nonappropriation bill/],
    ["commemorations", "Commemorations & Honors", /(?:to |and )(?:honor|recognize|commend|congratulate|commemorate|remember)|congratulating|in respectful memory|awareness month|appreciation day/],
  ];
  const catalog = Object.freeze(rules.map(([slug, label]) => Object.freeze({ slug, label })));
  const normalize = value => String(value || "").trim().toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = new Map(catalog.flatMap(({ slug, label }) => [[normalize(slug), slug], [normalize(label), slug]]));
  const patterns = rules.map(([slug, , words]) => [slug, new RegExp(`\\b(?:${words.source})\\b`, "i")]);

  function of(bill) {
    if (!bill) return [];
    if (Array.isArray(bill.subjects)) {
      const supplied = new Set(bill.subjects.map(s => aliases.get(normalize(s?.slug || s?.label || s))).filter(Boolean));
      if (supplied.size) return catalog.filter(s => supplied.has(s.slug)).map(s => s.slug);
    }
    const committee = bill.current_committee || bill.committee || bill.assigned_committee;
    const name = typeof committee === "string" ? committee : committee?.name || committee?.name_plain || committee?.display;
    const committeeId = bill.current_committee_id || committee?.committee_id;
    const committeeName = bill.committee_name || name || (committeeId && window.SG.say?.text("committee", committeeId));
    const text = [bill.title, bill.subtitle, bill.summary, committeeName].filter(s => typeof s === "string").join("\n");
    return patterns.filter(([, pattern]) => pattern.test(text)).map(([slug]) => slug);
  }

  function counts(bills) {
    const bySlug = new Map(catalog.map(subject => [subject.slug, { ...subject, count: 0 }]));
    for (const bill of bills) for (const slug of of(bill)) bySlug.get(slug).count++;
    return [...bySlug.values()].filter(subject => subject.count);
  }

  window.SG_SUBJECTS = catalog;
  window.SG.subjects = { list: () => catalog, of, counts };
})();
