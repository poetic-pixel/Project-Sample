# Project Sentinel — Autonomous Operations & Self-Healing Infrastructure Dashboard

> **TRIVORA 2026 Hackathon** — Controlled, human-in-the-loop AI operations console featuring deterministic threshold detection, duplicate-open-incident prevention, zero-token-cap multi-metric diagnostic reasoning (local Ollama + fingerprinted caching + instant multi-metric deterministic fallback), and simulated self-healing recovery.

**Safety Notice:** All telemetry, anomaly injection, diagnostic reasoning, and self-healing recovery actions are **strictly simulated** inside this application. Project Sentinel never connects to, restarts, or runs commands against real servers, operating systems, or cloud infrastructure.

---

## Monorepo Structure

```text
.
├── backend/                # Node.js + Express + TypeScript + Zod + Mongoose API
├── frontend/               # React + Vite + TypeScript + Tailwind CSS + Recharts UI
├── docs/                   # API contract, DB schema, architecture & deployment guides
├── .env.example            # Environment variable template
├── render.yaml             # Render backend deployment blueprint
└── package.json            # Monorepo convenience scripts
```

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+ and npm 10+
- A MongoDB Atlas cluster (or local MongoDB URI)
- Optional: [Ollama](https://ollama.com/) running locally for live local LLM diagnostic reasoning (no cloud API keys or token caps required)

### 2. Configure Environment
Copy `.env.example` to `.env` at the repo root (or inside `backend/` and `frontend/`):

```bash
cp .env.example .env
```

Update `MONGODB_URI` with your MongoDB Atlas connection string.

### 3. Optional Local Ollama Setup (Zero-Token-Cap AI Reasoning)
1. Install Ollama and pull the default lightweight model:
   ```bash
   ollama pull llama3.2:3b
   ```
2. Ensure Ollama is serving on `http://localhost:11434` (`AI_BASE_URL=http://localhost:11434/v1`, `AI_MODEL=llama3.2:3b`, `AI_TIMEOUT_MS=2500`).
3. If Ollama is not running or times out, Project Sentinel automatically falls back to its multi-metric heuristic reasoning engine without errors.

### 4. Install Dependencies & Seed Data
```bash
npm --prefix backend install
npm --prefix frontend install
npm run seed   # Idempotent 24h simulated telemetry & sample incidents (also auto-seeds if DB is empty)
```

### 5. Run Backend & Frontend
```bash
npm run dev:backend   # Starts Express API on http://localhost:5000
npm run dev:frontend  # Starts Vite console on http://localhost:5173
```

---

## Verification Scripts

```bash
npm run typecheck       # Type-checks both backend and frontend
npm test                # Runs Vitest unit & Supertest API integration tests
npm run build           # Builds production artifacts for backend and frontend
```

---

## Reproducible Demo Walkthrough (Preset & Custom Resource Consumption)

1. **Verify Health:** Confirm the header badge shows `API OK` and `DB CONNECTED` (`GET /api/health`).
2. **Inspect Telemetry:** Review live metric cards (`CPU`, `Memory`, `Latency`, `Error Rate`, `Requests/min`) and switch Recharts time windows across `1h`, `6h`, and `24h`.
3. **Test Preset or Custom Resource Anomalies:**
   - Open the **Demo Anomaly & Custom Resource Consumption** panel on the Dashboard.
   - Switch to **Custom Resource Profile**, enter `CPU: 96%`, `Memory: 58%`, `Latency: 210ms`, `Error Rate: 0.4%`, `Requests/min: 220` (high CPU with low RPM), and click **Inject Simulated Anomaly**.
   - Click the generated incident to inspect its full resource snapshot and click **Run AI Root Cause Analysis**. Observe how Project Sentinel correlates high CPU + low RPM to diagnose an internal compute/serialization loop rather than horizontal traffic saturation, and explains why restarting beats blind scaling.
   - Repeat **Run AI Root Cause Analysis** to observe instant state-fingerprinted cache retrieval, or click **Force Re-analyze** (`{ force: true }`).
4. **Verify Duplicate-Open-Incident Prevention:** Inject another `cpuPercent` anomaly while the `open` CPU incident exists and confirm it updates the open incident instead of creating a duplicate.
5. **Approve Simulated Self-Healing:** Select an allowlisted action (`Clear Demo Cache`, `Scale Demo Worker`, or `Restart Demo Service`), confirm in the human-in-the-loop modal, and verify the backend receipt (`status: "simulated"`, `verified: true`).
6. **Resolve Incident:** Transition status to `resolved` via the lifecycle controls and confirm filtering on `/incidents`.

---

## Documentation
- [API Contract](docs/API_CONTRACT.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Architecture & AI Reasoning](docs/ARCHITECTURE_AND_AI.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
