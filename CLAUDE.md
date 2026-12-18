# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Backend (Express + MongoDB, port 3001)
```bash
cd backend
npm run dev       # nodemon watch mode
npm run seed      # one-time seed of historical draws into MongoDB
npm run backfill:prizes   # fetch Caixa prize data for every draw that lacks it (safe to re-run)
npm start         # production (no watch)
```

### Frontend (React + Vite, port 5173)
```bash
cd frontend
npm run dev       # Vite dev server with HMR
npm run build     # production build
npm run preview   # preview production build
```

Both servers must run concurrently for local development. The frontend Vite config proxies all `/api/*` requests to `http://localhost:3001`, so there is no CORS friction in dev.

## Environment

Backend requires `backend/.env` with:
```
MONGODB_URI=mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/lotofacil?retryWrites=true&w=majority
PORT=3001
```

Copy from `backend/.env.example`. MongoDB Atlas is required — there is no local DB fallback.

## Architecture

**Data flow:** `asloterias.com.br` → `backend/services/scraper.js` (Axios + Cheerio) → `backend/services/classifier.js` → MongoDB (`Draw` collection) → REST API → React frontend.

**Gravity classification** (`backend/services/classifier.js`) is the core business logic. It takes an array of 15 numbers and returns a category based solely on `min` and `max`:
- `small-gravity`: max ≤ 21 (all numbers in 1–21)
- `high-gravity`: min ≥ 4 AND max ≥ 22 (no numbers 1–3, spans into upper range)
- `mid-gravity`: min ≤ 3 AND max ≥ 22 (spans full range 1–25)

The `min`, `max`, and `category` fields are computed at write time (scrape or seed) and stored denormalised on the `Draw` document — do not recompute them on reads.

**Backend routes** (`backend/routes/draws.js`):
- `GET /api/draws` — paginated list, supports `page`, `limit`, `category`, `month` (YYYY-MM) query params
- `GET /api/draws/stats` — aggregated KPIs + monthly breakdown via MongoDB aggregation pipeline; `nextDraw` (next jackpot estimate, rollover flag) is present once the latest draw has prize data
- `GET /api/draws/public-popularity` — which numbers the betting public plays more or less than average (`backend/services/popularity.ts`)
- `POST /api/draws/fetch` — triggers scrape and upserts new draws via `bulkWrite`, then tops up prize data for up to 10 draws that lack it

**Prize share** (`prizeShare` on `Draw`: sales, rollover, next jackpot estimate, winners and prize per tier) comes only from the Caixa API — asloterias lists numbers alone — and is filled by `backend/services/prizeShare.ts`. It is optional: a draw exists as soon as its numbers are known. `GET /api/tickets/money-summary` (`backend/services/ticketMoney.ts`) uses it to total what the saved tickets cost and paid; the bet price is the `SIMPLE_BET_PRICE` constant there.

**Public popularity** (`backend/services/popularity.ts`) is inferred, not observed: it regresses each draw's 11-hit winners per R$ wagered on the 15 numbers drawn, so it needs `prizeShare` and returns empty lists below 60 such draws. It describes how many people share a prize, never which numbers will be drawn.

**Chance baselines** shown beside the observed stats (9 hits per ticket, 9 repeats, 35% per pair, the category mix of a fair draw) are computed in `frontend/src/utils/chance.ts`. Its category rule mirrors the classifier — change both together.

**Frontend** has no API layer abstraction beyond direct `axios` calls in component files. Recharts is used for the donut and stacked-bar charts. Tailwind for styling.

There are no tests and no linter configured in either package.
