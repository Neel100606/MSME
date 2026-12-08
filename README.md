# MSME Copilot AI

Multi-tenant business intelligence and financial operations platform for MSMEs.

## Layout

| Path | What it is |
|---|---|
| `server/` | Express REST API (auth, businesses, ledger, documents, reports) |
| `ai-service/` | Python FastAPI service for ML models and the AI Copilot (scaffold only) |
| `client/` | React + Tailwind frontend (scaffold only) |
| `docs/` | Architecture notes |

## Local setup

1. Start PostgreSQL: `docker compose up -d postgres` (or use a local server).
2. `cp server/.env.example server/.env` and fill in values. Never commit `.env`.
3. `cd server && npm install && npm run migrate`
4. `npm run dev` starts the API on port 4000.
5. `npm test` runs the test suite. It uses `TEST_DATABASE_URL`.

## Security rules

- Secrets live only in `.env` files. Only `.env.example` files are committed.
- Every business-owned route is mounted under `/api/businesses/:businessId/...` and goes through `requireBusinessAccess`.
- Other users' businesses return 404, not 403, so their IDs cannot be probed.
