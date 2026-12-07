#!/usr/bin/env node
/**
 * StateGov State Adapter Bundle Validator
 *
 * Evaluates a StateGov data directory (default: app/data) in an isolated Node VM
 * and verifies that all required globals, schemas, keys, dates, and provenance
 * entries match the StateGov data contract.
 *
 * Usage:
 *   node adapters/validate.mjs [path/to/data-dir]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const dir = path.resolve(process.argv[2] || "app/data");
const errors = [];
const warnings = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };
const warn = (cond, msg) => { if (!cond) warnings.push(msg); };

const REQUIRED_FILES = [
  "sessions.js",
  "bundle.js",
  "bills.js",
  "billtext.js",
  "transcripts.js",
  "feed.js",
  "billtext/index.js",
  "floor/index.js",
];

const OPTIONAL_FILES = [
  "college.js",
  "billtext/facts.js",
];

if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
  console.error(`ERROR: Data directory not found: ${dir}`);
  process.exit(1);
}

const sandbox = { window: {}, console };
sandbox.globalThis = sandbox;

const BUNDLE_FILES = new Set(["bundle.js", "bills.js", "billtext.js", "transcripts.js", "feed.js", "college.js"]);
const hasPresentDir = fs.existsSync(path.join(dir, "present", "bundle.js"));
const resolveDataFile = (rel) => {
  if (hasPresentDir && BUNDLE_FILES.has(rel)) {
    const p = path.join(dir, "present", rel);
    if (fs.existsSync(p)) return p;
  }
  return path.join(dir, rel);
};

for (const rel of REQUIRED_FILES) {
  const full = resolveDataFile(rel);
  if (!fs.existsSync(full)) {
    errors.push(`Missing required file: ${rel}`);
    continue;
  }
  try {
    vm.runInNewContext(fs.readFileSync(full, "utf8"), sandbox, { filename: path.relative(dir, full) });
  } catch (e) {
    errors.push(`Failed to evaluate ${rel}: ${e.message}`);
  }
}

for (const rel of OPTIONAL_FILES) {
  const full = resolveDataFile(rel);
  if (!fs.existsSync(full)) continue;
  try {
    vm.runInNewContext(fs.readFileSync(full, "utf8"), sandbox, { filename: path.relative(dir, full) });
  } catch (e) {
    errors.push(`Failed to evaluate optional file ${rel}: ${e.message}`);
  }
}

const w = sandbox.window;

// 1. __SESSIONS__
check(w.__SESSIONS__ && Array.isArray(w.__SESSIONS__.sessions) && w.__SESSIONS__.sessions.length > 0,
  "window.__SESSIONS__.sessions must be a non-empty array");
if (w.__SESSIONS__ && Array.isArray(w.__SESSIONS__.sessions)) {
  for (const s of w.__SESSIONS__.sessions) {
    check(typeof s.code === "string" && /^[0-9]{4}[A-Z0-9]+$/.test(s.code), `Invalid session code: ${JSON.stringify(s.code)}`);
    check(typeof s.name === "string" && s.name.length > 0, `Session ${s.code} missing name`);
    check(typeof s.short === "string" && s.short.length > 0, `Session ${s.code} missing short label`);
  }
}

// 2. __DATA__
const D = w.__DATA__;
check(D && typeof D === "object", "window.__DATA__ must be an object");
if (D) {
  check(typeof D.built_at === "string" && D.built_at.length > 0, "__DATA__.built_at must be an ISO timestamp string");
  check(D.clock && typeof D.clock.replay_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(D.clock.replay_date),
    "__DATA__.clock.replay_date must be YYYY-MM-DD");
  check(D.clock && typeof D.clock.now === "string" && !Number.isNaN(Date.parse(D.clock.now)),
    "__DATA__.clock.now must be a valid ISO timestamp");
  check(D.clock && typeof D.clock.tz === "string" && D.clock.tz.includes("/"),
    "__DATA__.clock.tz must be a valid IANA timezone (e.g. America/Chicago)");

  check(D.state && typeof D.state === "object", "__DATA__.state must be an object");
  if (D.state) {
    for (const k of ["session", "bills", "votes", "actions", "hearings", "committees"]) {
      check(D.state[k] !== undefined, `__DATA__.state.${k} is required`);
    }
  }
  check(D.people && typeof D.people === "object", "__DATA__.people must be an object");
  if (D.people) {
    check(D.people.legislators !== undefined, "__DATA__.people.legislators is required");
    check(D.people.committees !== undefined, "__DATA__.people.committees is required");
  }
}

// 3. __PROV__
check(w.__PROV__ && typeof w.__PROV__ === "object" && Object.keys(w.__PROV__).length > 0,
  "window.__PROV__ must be a non-empty provenance map");
if (w.__PROV__) {
  const sampleKeys = Object.keys(w.__PROV__).slice(0, 50);
  const badProv = sampleKeys.filter((k) => !w.__PROV__[k] || typeof w.__PROV__[k].kind !== "string");
  warn(badProv.length === 0, `${badProv.length} sampled provenance records missing 'kind'`);
}

// 4. __BILLS__
const B = w.__BILLS__;
check(B && Array.isArray(B.bills), "window.__BILLS__.bills must be an array");
if (B && Array.isArray(B.bills)) {
  check(Array.isArray(B.sessions), "window.__BILLS__.sessions must be an array");
  for (const bill of B.bills.slice(0, 200)) {
    check(typeof bill.key === "string" && bill.key.includes(":"), `Bill missing canonical key (<session>:<id>): ${JSON.stringify(bill.id)}`);
    check(typeof bill.id === "string" && bill.id.length > 0, `Bill ${bill.key} missing id`);
    check(typeof bill.title === "string" && bill.title.length > 0, `Bill ${bill.key} missing title`);
  }
}

// 5. __TRANSCRIPTS__
const T = w.__TRANSCRIPTS__;
check(T && typeof T === "object", "window.__TRANSCRIPTS__ must be an object");
if (T) {
  for (const [hid, tr] of Object.entries(T)) {
    check(typeof tr.hearing_id === "string", `Transcript ${hid} missing hearing_id`);
    check(typeof tr.title_plain === "string", `Transcript ${hid} missing title_plain`);
    check(typeof tr.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tr.date), `Transcript ${hid} invalid date: ${tr.date}`);
    check(Array.isArray(tr.segments), `Transcript ${hid} missing segments array`);
  }
}

// 6. __FEED__
const F = w.__FEED__;
check(F && typeof F === "object" && Array.isArray(F.pointers), "window.__FEED__.pointers must be an array");

// 7. __BILLTEXT__ & __BILLTEXT_IDX__ & __FLOOR_IDX__
check(w.__BILLTEXT__ && typeof w.__BILLTEXT__ === "object", "window.__BILLTEXT__ must be an object");
check(w.__BILLTEXT_IDX__ && typeof w.__BILLTEXT_IDX__ === "object", "window.__BILLTEXT_IDX__ must be an object");
check(w.__FLOOR_IDX__ && typeof w.__FLOOR_IDX__ === "object", "window.__FLOOR_IDX__ must be an object");

const summary = {
  dir,
  sessions: w.__SESSIONS__?.sessions?.length || 0,
  bills: B?.bills?.length || 0,
  transcripts: T ? Object.keys(T).length : 0,
  feedPointers: F?.pointers?.length || 0,
  provenanceRecords: w.__PROV__ ? Object.keys(w.__PROV__).length : 0,
  billTextIndexed: w.__BILLTEXT_IDX__ ? Object.keys(w.__BILLTEXT_IDX__).length : 0,
  errors: errors.length,
  warnings: warnings.length,
};

console.log(`StateGov Adapter Validator: ${dir}`);
console.log(`  sessions=${summary.sessions} bills=${summary.bills} transcripts=${summary.transcripts} feedPointers=${summary.feedPointers} prov=${summary.provenanceRecords} billtextIdx=${summary.billTextIndexed}`);
if (warnings.length) {
  console.log(`  WARNINGS (${warnings.length}):`);
  for (const msg of warnings) console.log(`    - ${msg}`);
}
if (errors.length) {
  console.error(`  FAIL (${errors.length} errors):`);
  for (const msg of errors) console.error(`    - ${msg}`);
  process.exit(1);
}
console.log("  PASS (0 errors)");
