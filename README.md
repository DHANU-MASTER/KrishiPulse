<div align="center">

<img src="client/src/assets/krishi-ai-avatar.jpg" alt="Krishi AI & KrishiPulse Logo" width="260" />

# KrishiPulse

**AI-Driven Seasonal Agronomy, Anti-Herd Market Intelligence & Multi-Crop Profit Optimizer for Smallholder Farmers**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.0.0-1B5E20?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19.1%20%2B%20Vite%206-1B5E20?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Gemini AI](https://img.shields.io/badge/Google_GenAI-Multi--Model-1976D2?style=flat-square&logo=google&logoColor=white)](https://ai.google.dev/)
[![Cloud Firestore](https://img.shields.io/badge/Google_Cloud-Firestore-FFCA28?style=flat-square&logo=firebase&logoColor=black)](https://cloud.google.com/firestore)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Cloud_SQL_%2B_JSONB-336791?style=flat-square&logo=postgresql&logoColor=white)](https://cloud.google.com/sql)
[![Docker & Cloud Run](https://img.shields.io/badge/Docker%20%26%20Cloud_Run-Ready-2496ED?style=flat-square&logo=docker&logoColor=white)](Dockerfile)

**[Watch the Narrated Demo Video (`KrishiPulse_Demo.mp4`)](KrishiPulse_Demo.mp4)** · **[Architecture](#system-architecture)** · **[API Reference](#api-reference)** · **[Quick Start](#quick-start)**

</div>

---

## Overview

**KrishiPulse** is a voice-first, multilingual web application and offline-capable Progressive Web App (PWA) designed for Indian smallholder farmers across **English, Kannada (`ಕನ್ನಡ`), Hindi (`हिन्दी`), and Tamil (`தமிழ்`)**.

It solves the three biggest income killers in small-acreage farming inside one closed-loop workflow:
1. **Blind Seasonal Sowing:** Replaces expensive lab soil tests and complex English forms with voice-driven onboarding, camera-based soil & leaf diagnostics, live GPS `0–1 cm` soil moisture telemetry, 7-day spray/irrigation windows, and 14-day monsoon pivot alerts.
2. **The Market-Glut Trap:** Aggregates real registered crop selections per district (`districtStats`) to detect oversupply before harvest, pairs it with live Google Search-grounded APMC mandi rates, and lets neighboring farmers pool produce together in **Sell Together Harvest Pools** for bulk buyer leverage.
3. **Underutilized Small Plots:** Generates custom 3-layer multi-cropping blueprints (`Top Canopy + Middle Cash Crop + Ground Nitrogen-Fixer`) sized to exact `acres`, `guntas`, or `hectares` and input budgets—complete with an AI farm diagram, interactive 2D SVG blueprint, print export, and native-language audio playback.

---

## Visual Walkthrough

<p align="center">
  <img src="docs/screenshots/02-home-dashboard.jpg" alt="KrishiPulse Home Dashboard — Live Telemetry, Monsoon Alert & Leaf/Pest Doctor" width="100%" />
</p>

| Screen | What It Does | Preview |
| :--- | :--- | :---: |
| **Voice & OTP Auth** | Phone verification (`+91`) with spoken 6-digit OTP support, language toggle (`EN / ಕನ್ನಡ / हिन्दी / தமிழ்`), and HttpOnly JWT session cookies. | <img src="docs/screenshots/01-verify-otp.jpg" width="420" alt="Verify OTP Screen" /> |
| **7-Day Calendar & Scans** | Live 7-day irrigation & spray suitability forecast (Open-Meteo), multimodal **Soil Photo Scan** (`pH`, `N`, crop fit), **Leaf & Pest Doctor**, and **Expense Ledger**. | <img src="docs/screenshots/03-calendar-and-scans.jpg" width="420" alt="7-Day Spray Calendar and Scans" /> |
| **Market & Glut Watch** | Real Google Search-grounded APMC prices, profitability match scores, **District Sowing Saturation** counts, and supply alerts. | <img src="docs/screenshots/04-market-advisory.jpg" width="420" alt="Market Advisory & Saturation" /> |
| **Sell Together Pools** | Community **Harvest Pools** showing real participating farmers, pooled quintals, live bulk mandi quotes, per-farmer payout splits, and WhatsApp sharing. | <img src="docs/screenshots/05-harvest-pools.jpg" width="420" alt="Sell Together Harvest Pools" /> |
| **3-Layer Plot Optimizer** | Custom spacing (`Top`, `Mid`, `Ground`), interactive 2D SVG layout, Gemini plot illustration, seed quantities, print-ready header, and offline WAV guide. | <img src="docs/screenshots/06-plot-optimizer.jpg" width="420" alt="3-Layer Multi-Crop Plot Map" /> |
| **Krishi AI Assistant** | Context-aware farming advisor modal grounded in the farmer's active soil scan, weather, acreage, and Google Search with route shortcuts and TTS audio. | <img src="docs/screenshots/07-krishi-ai-assistant.jpg" width="420" alt="Krishi AI Assistant Modal" /> |

> Full 2-minute (131s) narrated end-to-end walkthrough with Gemini TTS voiceover: [`KrishiPulse_Demo.mp4`](KrishiPulse_Demo.mp4)

---

## Core Innovations

- **Zero Hardcoded Telemetry or Mock Market Numbers:** Every weather reading, `0–1 cm` soil moisture value, 7-day spray score, district saturation percentage, crop recommendation, and harvest pool total comes live from Open-Meteo, Gemini + Google Search Grounding, and persisted farmer records.
- **Anti-Herd District Saturation Engine (`getDistrictSowingStats`):** Tracks real active crop choices across farmers in the same district so farmers see neighborhood oversupply risk *before* buying seeds.
- **Sell Together Collective Harvest Pools:** Smallholders combine `10–20 qtl` yields into `50+ qtl` district lots, fetch live bulk APMC mandi quotes, compute exact proportional payouts per farmer, and share pool invites on WhatsApp.
- **3-Layer Small-Plot Optimizer + Interactive SVG & Print:** Combines Gemini structural reasoning + image generation with an inspectable 2D canopy SVG (`Top / Mid / Ground` layer selector), `window.print()` print layout, and IndexedDB-cached regional TTS audio.
- **Resilient Field UX:** Mobile PWA + desktop web sidebar layout, automatic local/offline fallbacks (`localStorage` + IndexedDB WAV cache), and live/offline status indicator.

---

## System Architecture

```mermaid
flowchart LR
    Client["React 19 + Vite 6 PWA / Web App<br/>(Desktop Sidebar + Mobile Bottom Nav + Offline Audio Cache)"]
    API["Node.js 20 + Express 5 API<br/>(JWT HttpOnly Auth, Zod Validation, Multer Uploads, Rate Limiting)"]
    Weather["Open-Meteo API<br/>(Geocoding, Forecast, 0-1cm Soil Moisture, 14-Day Monsoon Alert, 7-Day Spray)"]
    Gemini["Google GenAI SDK (@google/genai)<br/>gemini-4-hydrogen (Vision, Audio, Search Grounding)<br/>gemini-decision-1 | gemini-nano-banana-2.1 | gemini-3.8-flash-tts"]
    DB[("Google Cloud Firestore (Native Firebase)<br/>or Cloud SQL PostgreSQL (pg + JSONB)<br/>(+ local JSON DATA_DIR fallback)")]

    Client -->|"REST / Cookies"| API
    API --> Weather
    API --> Gemini
    API --> DB
```

### Multi-Model Gemini Allocation

| Capability | Model / API | Endpoint |
| :--- | :--- | :--- |
| Soil Scan, Leaf/Pest Doctor, Plot Optimizer & Krishi AI | `gemini-4-hydrogen` (`v1` / `v1beta` + Google Search Grounding) | `/api/soil-scan`, `/api/leaf-scan`, `/api/multi-crop-plan`, `/api/krishi-ai` |
| Harvest Glut Risk Scoring | `gemini-decision-1` | `/api/market-advisory` |
| Top-Down Farm Blueprint Diagram | `gemini-nano-banana-2.1` | `/api/multi-crop-plan` |
| Vernacular Speech Synthesis (EN / KN / HI / TA) | `gemini-3.8-flash-tts` | `/api/tts` |
| Regional Voice Transcription & Onboarding Parsing | `gemini-4-hydrogen` | `/api/transcribe`, `/api/farmer/parse-voice` |

---

## Google Cloud Database Design (Firestore + PostgreSQL)

KrishiPulse supports **three clean storage tiers** with zero route or API changes:

1. **Google Cloud Firestore (`FIRESTORE_ENABLED=true` / `FIRESTORE_PROJECT_ID`)** — Implemented in [`server/src/storage/firestore.js`](server/src/storage/firestore.js) via `@google-cloud/firestore`:
   - `farmers/{phone}` collections with atomic `db.runTransaction(...)` updates for profile saves, soil/leaf scans, expense ledger transactions, multi-crop plans, and district-indexed `districtKey` saturation queries.
   - `harvest_pools/{open__district__crop}` deterministic transaction locks preventing duplicate farmer memberships cleanly across Cloud Run replicas without requiring custom composite indexes.
2. **PostgreSQL / Google Cloud SQL (`DATABASE_URL`)** — Implemented in [`server/src/storage/db.js`](server/src/storage/db.js) and [`server/src/storage/schema.sql`](server/src/storage/schema.sql):
   - Auto-creates `farmers`, `farmer_expenses` (`NUMERIC(14,2)`), `harvest_pools`, and `pool_members` (`PRIMARY KEY (pool_id, phone)`).
3. **Local JSON Persistence (`DATA_DIR`)** — Zero-config fallback when neither Firestore nor `DATABASE_URL` is configured, keeping local dev and automated tests completely self-contained.

`GET /api/health` checks the active database connectivity live (`database: "firestore" | "postgresql" | "file"`).

---

## API Reference

| Group | Method & Path | Description |
| :--- | :--- | :--- |
| **Health** | `GET /api/health` | Server status + live PostgreSQL/file backend health |
| **Auth** | `POST /api/auth/send-otp`, `POST /api/auth/verify-otp`, `GET /api/auth/me`, `POST /api/auth/logout` | Mobile OTP flow + HttpOnly JWT session cookie |
| **Farmer & Ledger** | `GET/POST /api/farmer/profile`, `POST /api/farmer/parse-voice`, `POST /api/farmer/crop-plan`, `GET /api/farmer/district-stats`, `GET/POST/DELETE /api/farmer/expenses`, `POST /api/farmer/parse-expense` | Profile, voice field extraction, district saturation stats, and INR budget/expense ledger |
| **Telemetry** | `GET /api/dashboard` | Live Open-Meteo weather, `0–1 cm` soil moisture, 14-day monsoon alert, and 7-day spray/irrigation calendar |
| **Harvest Pools** | `GET /api/pools`, `POST /api/pools/join`, `POST /api/pools/:poolId/bulk-quote`, `GET /api/pools/photos/:filename` | District produce pooling, collective mandi quote estimator, and produce photos |
| **AI & Voice** | `POST /api/krishi-ai`, `POST /api/ask`, `POST /api/soil-scan`, `POST /api/leaf-scan`, `GET /api/market-advisory`, `POST /api/plot-plan`, `POST /api/multi-crop-plan`, `POST /api/transcribe`, `POST /api/tts` | Grounded Q&A, image diagnostics, market advisory, 3-layer blueprints, STT, and TTS |

---

## Quick Start

### Prerequisites
- **Node.js `>= 20.0.0`**
- **Gemini API Key** from Google AI Studio (`GEMINI_API_KEY`)
- *(Optional for DB mode)* **PostgreSQL 16** or **Docker Desktop**

### 1. Local Development

```bash
# Configure environment
cp server/.env.example server/.env
# Edit server/.env and set GEMINI_API_KEY, JWT_SECRET, and optional DATABASE_URL

# Install dependencies
cd server && npm install
cd ../client && npm install

# Terminal 1: Start backend (http://localhost:3001)
cd server && npm run dev

# Terminal 2: Start frontend Vite dev server (http://localhost:5173)
cd client && npm run dev
```

### 2. Full-Stack Docker + PostgreSQL (Production)

```bash
export GEMINI_API_KEY="your-gemini-api-key"
export JWT_SECRET="your-strong-random-jwt-secret-at-least-32-chars"

docker compose up --build -d
```

App runs on `http://localhost:8080` backed by PostgreSQL 16 with persistent `krishipulse_pgdata` volume.

### 3. Deploy to Google Cloud Run + Firestore (Recommended on GCP Sprint Credits)

Build and deploy the single-container production image defined in [`Dockerfile`](Dockerfile) (which bundles the Vite client static build into the Node 20 Express server on port `8080`):

- Pass `NODE_ENV=production`
- Set `GEMINI_API_KEY`, `JWT_SECRET`, and `CORS_ORIGIN=https://<your-service-url>`
- Set `FIRESTORE_ENABLED=true` and `FIRESTORE_PROJECT_ID=<your-gcp-project-id>` (uses Cloud Run Application Default Credentials automatically — zero extra database VM billing)
- *(Or pass `DATABASE_URL` if using Cloud SQL for PostgreSQL)*

---

## Project Structure

```text
KrishiPulse/
├── client/                     # React 19 + Vite 6 + Tailwind CSS PWA & Desktop Web App
│   ├── src/
│   │   ├── assets/             # Custom Krishi AI logo & splash artwork
│   │   ├── components/         # AppLayout, KrishiAIModal, DistrictSaturationCard, HarvestPoolSection,
│   │   │                       # WeatherActionCalendar, ExpenseLedgerCard, PlotSvgBlueprint, CropSparkline
│   │   ├── context/            # AppContext (session hydration, offline caches, i18n)
│   │   ├── data/               # Multi-language strings (en/kn/hi/ta) & Indian state/district catalogs
│   │   ├── hooks/              # useVoiceRecorder (MediaRecorder + Web Speech API)
│   │   └── pages/              # Splash, Verify, Onboarding, Guide, Home, Market, PlotMap
├── server/                     # Express 5 backend + Gemini AI + PostgreSQL/JSON persistence
│   ├── src/
│   │   ├── config/             # Environment validation & multi-version @google/genai client setup
│   │   ├── middleware/         # JWT auth cookies, Multer uploads, rate limiting, error handling
│   │   ├── routes/             # ai, auth, dashboard, farmer, pool endpoints
│   │   ├── services/           # Open-Meteo weather, moisture, monsoon alert & 7-day calendar engine
│   │   ├── storage/            # PostgreSQL pool (db.js, schema.sql) + dual-mode farmer/pool stores
│   │   └── utils/              # State normalization, land-unit conversion, language & Gemini parsers
│   └── test/                   # Node native test runner suite (app.test.js)
├── docs/screenshots/           # Verified 1440x900 live UI captures used in this README
├── docker-compose.yml          # Production PostgreSQL 16 + App compose stack
├── Dockerfile                  # Multi-stage Node 20 Alpine build (client dist + Express server)
└── KrishiPulse_Demo.mp4        # 131s live end-to-end narrated demo video
```

---

## Testing & Verification

```bash
# Backend syntax & unit + API integration suite (8/8 tests)
cd server
node --check src/index.js
npm test

# Frontend production bundle
cd ../client
npm run build
```

---

## Author

Built by **Dhanush C S** for **Open Innovation / AI for India — Google DeepMind | Google Cloud Sprint**.
