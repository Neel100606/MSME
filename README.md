# MSME Copilot AI

Multi-tenant business intelligence and financial operations platform for MSMEs.

## Layout

| Path | What it is |
|---|---|
| `server/` | Express 5 REST API: auth, businesses, ledger, documents, reports, ML proxy, notifications |
| `ai-service/` | Python FastAPI service: ML models (forecast, delay score, anomalies) and the Copilot |
| `client/` | React 18 + Tailwind + Vite frontend |
| `docs/` | Architecture notes |
| `.github/workflows/ci.yml` | CI: migrations, server tests, AI service tests, client build |

## Environment files

Secrets live only in `.env` files, which are gitignored. Only `.env.example` files are committed.

- `docker-compose.yml` requires `POSTGRES_PASSWORD` in the root `.env`.
- `server/.env` (copy from `server/.env.example`): `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_SECRET` (at least 32 characters), `AI_SERVICE_TOKEN`, `AI_SERVICE_URL`.
- `ai-service/.env` (copy from `ai-service/.env.example`): the same `AI_SERVICE_TOKEN`, `COPILOT_DATABASE_URL` (the read-only role), and the `TEST_*` URLs used by pytest.

Generate random secrets with `openssl rand -hex 32`. The AI service token must be at least 16 characters and identical in both files.

## Runbook (local development)

Start the services in this order.

1. **PostgreSQL 16**: `docker compose up -d postgres`, or any local Postgres 16.
2. **Migrate the owner database** (from `server/`):
   ```bash
   npm install
   npm run migrate
   ```
3. **Create the Copilot read-only role** (once per database, as a superuser). The password is passed with `-v`, never stored in the file:
   ```bash
   cd server
   psql "$ADMIN_DATABASE_URL" -v pw="$COPILOT_DB_PASSWORD" -f scripts/create_readonly_role.sql
   ```
4. **AI service** on port 8000 (from `ai-service/`):
   ```bash
   python3 -m venv .venv
   ./.venv/bin/pip install -r requirements.txt
   ./.venv/bin/uvicorn app.main:app --port 8000
   ```
5. **API** on port 4000 (from `server/`): `npm run dev`. The hourly notification job only runs when `ENABLE_JOBS=true`.
6. **Client** on port 5173 (from `client/`): `npm install && npm run dev`. Open http://localhost:5173.

## Tests

| Suite | Command | Needs |
|---|---|---|
| Server API (84 tests, Jest + supertest) | `cd server && npm test` | `TEST_DATABASE_URL`, migrations applied. Starts a mock AI service on `:8799` itself. |
| AI service (29 tests, pytest) | `cd ai-service && ./.venv/bin/python -m pytest -q` | `TEST_OWNER_DATABASE_URL`, `TEST_COPILOT_DATABASE_URL`, read-only role created |
| Client build | `cd client && npm run build` | nothing |
| Browser e2e, Phase 1 | `cd client && npm run test:e2e` | API on :4000, client on :5173 |
| Browser e2e, Phases 2–8 | `npm run test:e2e:phase2` … `npm run test:e2e:phase8` | same as above; Phase 7 and 8 also need the AI service on :8000 |

The e2e scripts use Playwright with the pre-installed Chromium at `/opt/pw-browsers/chromium`. They are plain Node scripts, not part of `npm test`. Run them against a running stack with the services above started.

## Security rules

- Every business-owned route is mounted under `/api/businesses/:businessId/...` and goes through `requireBusinessAccess`. Other users' businesses return 404, not 403, so IDs cannot be probed.
- Rows carry `business_id`, and composite foreign keys `(business_id, id)` stop cross-tenant references at the database level.
- The Copilot never queries with the owner role. It uses `msme_readonly` (SELECT only, `default_transaction_read_only=on`) and parameterised SQL templates.
- The AI service is internal and requires `X-Service-Token`. Its API docs are disabled.
- The API has rate limits on `/api/auth` (20 per 15 minutes) and on the Copilot ask route (30 per minute).
- Uploads are checked by magic bytes (PDF, PNG, JPEG) and limited to 10 MB.

## Known gaps

- No LLM is wired in. The Copilot answers from intent templates and never invents figures, but it does not generate free-form text.
- The S3 storage adapter is implemented but not tested against a live bucket. Local storage is the tested path.
- Email notifications are not built. Notifications appear in-app only.
- What-if scenarios are declined by design (out of scope).
- The delay risk model is a transparent weighted logistic score, not a trained model. Forecasts are computed on request and not persisted.
- `exceljs@4.4.0` has an unfixed high advisory (via `unzipper`, which exceljs pins to 0.10.x). The client's `react-router` 6.x line has a high advisory whose fix is the 7.x major upgrade.
