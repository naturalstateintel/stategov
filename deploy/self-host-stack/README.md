# StateGov Complete Self-Host Stack

One-command Docker Compose deployment combining all four open-source StateGov repositories:

1. **`stategov`** (Core Web App — port `8080`)
2. **`stategov-platform`** (Workspace Backend & Legislative Scrapers — port `8000`)
3. **`stategov-asr`** (Hearing Media, Local Whisper/Diarization & Transcript API — port `8001`)
4. **`stategov-mcp`** (52-Tool Model Context Protocol Server — port `8765`)
5. **`pgvector/pgvector:pg16`** (PostgreSQL + pgvector for platform and media databases)

## Quickstart

Clone all four sibling repositories into one parent directory alongside this folder:

```bash
cp .env.example .env
docker compose up --build
```

Verify services:
- Web app: `http://localhost:8080`
- Platform API: `http://localhost:8000/api/health`
- ASR Media API: `http://localhost:8001/health`
- MCP Server: `http://localhost:8765/health`

## Notes

- Defaults to zero-auth single-user local mode (`SG_AUTH_MODE=local`, `MCP_ENTITLEMENTS_MODE=legacy`, `MCP_SELF_HOSTED_UNLIMITED=1`).
- For multi-user organizations, supply your own `SG_CLERK_PUBLISHABLE_KEY` / `CLERK_JWKS_URL` and set `SG_AUTH_MODE=clerk`.
- All four repositories are licensed under **GNU AGPLv3**; see `TRADEMARK.md` for branding guidelines.
