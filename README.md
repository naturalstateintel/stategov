<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.webp">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/banner-light.webp">
    <img alt="StateGov: legislative intelligence for state capitols" src="docs/images/banner-light.webp" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/naturalstateintel/stategov/actions/workflows/oss-ci.yml"><img alt="CI" src="https://github.com/naturalstateintel/stategov/actions/workflows/oss-ci.yml/badge.svg"></a>
  <a href="https://github.com/naturalstateintel/stategov/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/naturalstateintel/stategov?style=flat-square&color=D9A23C"></a>
  <a href="LICENSE"><img alt="License: AGPL v3" src="https://img.shields.io/badge/license-AGPL--3.0-18181B?style=flat-square"></a>
  <a href="#quickstart"><img alt="One-command Docker" src="https://img.shields.io/badge/docker-one%20command-18181B?style=flat-square&logo=docker&logoColor=white"></a>
  <img alt="No build step" src="https://img.shields.io/badge/build%20step-none-18181B?style=flat-square">
  <a href="docs/state-adapters.md"><img alt="Bring your state" src="https://img.shields.io/badge/states-bring%20yours-D9A23C?style=flat-square"></a>
</p>

<p align="center">
  <a href="#quickstart"><b>Quickstart</b></a> ·
  <a href="#tour"><b>Tour</b></a> ·
  <a href="#architecture"><b>Architecture</b></a> ·
  <a href="#bring-your-state"><b>Bring your state</b></a> ·
  <a href="#ecosystem"><b>Ecosystem</b></a> ·
  <a href="https://stategov.io"><b>StateGov Cloud</b></a>
</p>

---

StateGov puts a state legislature in one workspace: bills and their full text, amendments, roll-call votes, floor calendars, committee agendas, and hearing video with searchable transcripts. Every claim links back to its primary source.

It is plain HTML, CSS and JavaScript. There is no build step, no runtime npm dependency and no tracking script. It ships with a full Arkansas session, so it runs offline the moment you start it.

## Quickstart

```bash
git clone https://github.com/naturalstateintel/stategov.git
cd stategov
docker compose up --build
```

Open **http://localhost:8080**.

No Docker? Any static file server works:

```bash
python3 -m http.server 8080 --directory app
```

The default boot is a single-user local workspace:

| | |
|---|---|
| Sign-in | None. Open it and go. |
| Network calls on boot | Zero |
| Data | Bundled Arkansas session (bills, votes, hearings, transcripts) |
| Your work | Watch lists, follows, marks and notes stay in your browser |

## Tour

### Today

Floor action, new filings and what moved on the bills you follow, all on one screen.

<img alt="The Today screen" src="docs/images/today-light.webp" width="100%">

### Every bill, end to end

Status, sponsors, the path through both chambers, live floor counts, full text, diffs between versions, amendments and every hearing where it came up.

<img alt="A bill page for HB1001, Income tax cut" src="docs/images/bill-light.webp" width="100%">

### Hearings you can search

Committee and floor video next to a timestamped transcript. Find what was said, jump to the moment, and see which bill was up.

<img alt="A Senate floor hearing with video, agenda and transcript" src="docs/images/hearing-light.webp" width="100%">

### And the rest of the session

<img alt="Calendar, Amendments, Watch lists and Search" src="docs/images/mosaic-light.webp" width="100%">

### Built for the phone, too

The same app, laid out for the committee room and the hallway.

<p align="center">
  <img alt="Today, a bill and Watch on a phone" src="docs/images/phones-light.webp" width="88%">
</p>

## Architecture

```mermaid
flowchart LR
  subgraph data["State data adapter"]
    AR["Arkansas<br/>(bundled)"]
    YS["Your state<br/>(adapter spec)"]
  end

  subgraph app["StateGov web app (app/)"]
    UI["Today · Bills · Amendments<br/>Calendar · Hearings · People<br/>Committees · Watch lists · Reports"]
    PV["Provenance drawer<br/>every claim → source ID"]
  end

  subgraph opt["Optional backends"]
    MCP["stategov-mcp<br/>MCP server for AI assistants"]
    API["Workspace & media APIs"]
    AUTH["Clerk or OIDC sign-in"]
  end

  AR --> UI
  YS --> UI
  UI --- PV
  UI -. "config.js / SG_* env" .-> MCP
  UI -.-> API
  UI -.-> AUTH
```

| Path | What lives there |
|---|---|
| `app/` | The web app: vanilla JS, CSS design tokens, no bundler |
| `app/data/` | The bundled Arkansas session |
| `adapters/` | JSON Schemas, a starter template and a validator for new states |
| `docker/` | Nginx image and the entrypoint that writes `config.js` from env |

## Configuration

You never edit core JavaScript to configure StateGov. In Docker, copy `.env.example` to `.env` and set what you need; the container writes `config.js` on boot.

| Variable | Default | Purpose |
|---|---|---|
| `SG_AUTH_MODE` | `local` | `local` for a single user with no sign-in, or `clerk` for multi-user sign-in |
| `SG_DEFAULT_MODE` | `past` | `past` replays the bundled session; `present` follows the wall clock |
| `SG_PLATFORM_API` | empty | Workspace and search API |
| `SG_MEDIA_API` | empty | Hearing media and transcript API |
| `SG_MCP_URL` | empty | A `stategov-mcp` Streamable HTTP endpoint |
| `SG_CLERK_PUBLISHABLE_KEY` | empty | Clerk publishable key, when `SG_AUTH_MODE=clerk` |
| `SG_SECURITY_CONTACT` | `security@naturalstateintel.com` | Address shown on `#/security` |

## Bring your state

StateGov does not care which capitol the data comes from. To add Texas, Missouri, Oklahoma or any other state, you write an adapter that produces the data bundle. You do not touch the UI.

1. Read [docs/state-adapters.md](docs/state-adapters.md) and the schemas in `adapters/schema/`.
2. Start from `adapters/starter-template/build-state.mjs`.
3. Validate your bundle:
   ```bash
   node adapters/validate.mjs /path/to/your-state-data
   ```
4. Run StateGov on it:
   ```bash
   docker run --rm -p 8080:8080 \
     -v /path/to/your-state-data:/usr/share/nginx/html/data:ro stategov:local
   ```

Open a pull request when your state validates. We will help you get it merged.

## Ecosystem

StateGov is part of the open-source stack published by [Natural State Intelligence](https://github.com/naturalstateintel):

| Repository | Role |
|---|---|
| **`stategov`** *(this repo)* | Core legislative web app + Bring Your State adapters + [`deploy/self-host-stack/`](deploy/self-host-stack/) |
| [**`stategov-mcp`**](https://github.com/naturalstateintel/stategov-mcp) | 52-tool MCP server over Streamable HTTP for Claude, ChatGPT, Grok, and Cursor |
| [**`stategov-asr`**](https://github.com/naturalstateintel/stategov-asr) | Local legislative hearing transcription, diarization, and media API |
| [**`stategov-platform`**](https://github.com/naturalstateintel/stategov-platform) | FastAPI + PostgreSQL/pgvector workspace backend, state scrapers, and Docket collectors |

## Open source and StateGov Cloud

| | Open source (AGPLv3) | [StateGov Cloud](https://stategov.io) |
|---|---|---|
| Today, Bills, Amendments, Calendar, Hearings, People, Committees, Watch lists, Reports | ✓ | ✓ |
| Full bill text, version diffs, provenance drawer | ✓ | ✓ |
| Data | Bundled Arkansas session, plus any state you adapt | Live ingestion, refreshed around the clock |
| Hosting | Self-host with Docker | Managed, multi-tenant, SSO |
| `stategov-mcp` for AI assistants | ✓ | Managed, with OAuth |
| Live transcription, speaker ID, video clips | Bring your own backend | ✓ |
| Draft Room and enterprise modules | | ✓ on qualifying plans |
| Support | Community | SLA and a HECVAT package for procurement |

## Contributing

Pull requests are welcome. Each commit needs a DCO sign-off (`git commit -s`), and first-time contributors sign the [CLA](CLA.md). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Please report vulnerabilities privately to **security@naturalstateintel.com**. See [SECURITY.md](SECURITY.md).

## License and trademark

StateGov is licensed under the [GNU Affero General Public License v3.0](LICENSE). Vendored libraries keep their own licenses: Geist (OFL-1.1), hls.js (Apache-2.0), pdf.js (Apache-2.0), mp4-muxer (MIT) and modern-screenshot (MIT).

"StateGov", the wordmark and the Capitol-diamond emblem are trademarks of Natural State Intelligence. Forks and hosted derivatives need their own name and branding. See [TRADEMARK.md](TRADEMARK.md).

<p align="center"><sub>Made in Arkansas by <a href="https://stategov.io">Natural State Intelligence</a>.</sub></p>
