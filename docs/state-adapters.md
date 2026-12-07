# Bring Your State: StateGov Data Adapter Specification

StateGov's frontend is completely decoupled from Arkansas-specific scrapers. Every screen in `app/` reads a deterministic set of static data files (`app/data/`) loaded before `core/sg.js`. Any U.S. state legislature (TX, MO, OK, TN, FL, CA, etc.) can run in StateGov with **zero changes to the core UI** by emitting the data contract below.

## 1. Architecture Overview

```text
Official State Sources (bills, roll calls, calendars, hearings, transcripts)
        |
        v
  State Adapter Script (Python / Node / Go)
        |
        v
  Standard Data Bundle (app/data/*.js)
        |
        v
  node adapters/validate.mjs app/data   <-- Contract Gate
        |
        v
  StateGov Web App (zero-build static bundle / Docker)
```

## 2. Required Data Files (`app/data/`)

All files are classic browser scripts assigning well-known globals on `window` so StateGov works from static hosting, Docker/nginx, local HTTP servers, and `file://` alike.

| File | Window Global(s) | Purpose | Required |
|---|---|---|---|
| `sessions.js` | `window.__SESSIONS__` | Legislative sessions list with `live` flag | Yes |
| `bundle.js` | `window.__DATA__`, `window.__PROV__` | Core state snapshot: clock, active session, bills, votes, actions, events, hearings, committees, legislators, provenance map | Yes |
| `bills.js` | `window.__BILLS__` | Full searchable bill index across sessions | Yes |
| `billtext.js` | `window.__BILLTEXT__` | Featured bill versions and version diffs | Yes (can be `{}`) |
| `billtext/index.js` | `window.__BILLTEXT_IDX__` | Map of `SESSION:BILL` to `{ pages, lines }` for lazy-loaded full bill texts | Yes (can be `{}`) |
| `billtext/facts.js` | `window.__BILLFACTS__` | Emergency clause & effective date facts per bill | Optional |
| `transcripts.js` | `window.__TRANSCRIPTS__` | Hearing transcripts keyed by `hearing_id` with timed `segments[]` | Yes (can be `{}`) |
| `feed.js` | `window.__FEED__` | Scored hearing pointers (`vote`, `amendment`, `debate`, `testimony`) | Yes (`{ meta, pointers: [] }`) |
| `floor/index.js` | `window.__FLOOR_IDX__` | Daily House/Senate floor calendar index keyed by `YYYY-MM-DD` | Yes |
| `college.js` | `window.__COLLEGE__` | Optional extended watch-list / amendment tracking dataset | Optional (can be minimal stub) |

## 3. Core Schemas

Machine-readable JSON Schemas live in `adapters/schema/`:
- [sessions.schema.json](../adapters/schema/sessions.schema.json)
- [bills.schema.json](../adapters/schema/bills.schema.json)
- [bundle.schema.json](../adapters/schema/bundle.schema.json)
- [transcripts.schema.json](../adapters/schema/transcripts.schema.json)

### 3.1 Session Codes & Bill Keys
- **Session code:** `<YEAR><KIND>` — e.g. `2027R` (Regular), `2026F` (Fiscal), `2026S1` (1st Special/Extraordinary).
- **Bill ID:** Uppercase prefix + number, no spaces — e.g. `HB1001`, `SB1`, `HJR1002`.
- **Canonical Bill Key:** `<SESSION>:<BILL_ID>` — e.g. `2027R:HB1001`.

### 3.2 Provenance Rule (`window.__PROV__`)
Every official fact shown on screen should carry a `src` array of provenance keys registered in `window.__PROV__`:

```json
{
  "bill:2027R:HB1001": {
    "kind": "record",
    "title": "HB1001 (2027R) official bill record",
    "url": "https://capitol.texas.gov/BillLookup/History.aspx?LegSess=89R&Bill=HB1",
    "pulled_at": "2027-02-14T15:00:00Z"
  }
}
```

Allowed `kind` values: `"record"` (official primary record), `"derived"` (deterministic computation from records), `"generated"` (AI summary checked against primary records), `"asset"` (video still/portrait), `"demo"` (sample workspace item).

### 3.3 Clock & Timezone (`window.__DATA__.clock`)
Set `clock.tz` to the state capitol's IANA timezone (e.g. `"America/Chicago"`, `"America/New_York"`, `"America/Denver"`, `"America/Los_Angeles"`), and `clock.now` / `clock.replay_date` to the snapshot timestamp.

## 4. Building a New State Adapter in 5 Minutes

1. Copy the starter template:
   ```bash
   cp -r adapters/starter-template adapters/my-state
   ```
2. Edit `adapters/my-state/build-state.mjs` to fetch or load your state's official bills, legislators, committees, votes, and hearings (for example from Open States, LegiScan bulk data, or your state legislature's official XML/JSON/FTP feeds).
3. Run your builder to emit a data directory:
   ```bash
   node adapters/my-state/build-state.mjs --out /tmp/my-state-data
   ```
4. Validate your output against the contract:
   ```bash
   node adapters/validate.mjs /tmp/my-state-data
   ```
5. Mount your data directory directly into the StateGov Docker container:
   ```bash
   docker run --rm -p 8080:8080 -v /tmp/my-state-data:/usr/share/nginx/html/data:ro stategov:local
   ```
   Open `http://localhost:8080` and verify Today, Bills, Calendar, Hearings, People, and Committees.

## 5. Submitting Your State Adapter

Open a PR adding `adapters/<two-letter-state>/` with:
- `README.md` naming the official legislative data sources and update cadence
- Your builder script + unit test / sample fixture
- Passing `node adapters/validate.mjs <output-dir>` output
- Signed-off commits (`git commit -s`) per [CONTRIBUTING.md](../CONTRIBUTING.md)
