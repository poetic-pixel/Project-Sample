# Project Sentinel — Deployment Guide

Project Sentinel targets three managed cloud services:
1. **Database:** MongoDB Atlas
2. **Backend API:** Render (`backend/` via `render.yaml`)
3. **Frontend UI:** Vercel (`frontend/`)

---

## 1. MongoDB Atlas Setup
1. Create a free M0 cluster in MongoDB Atlas.
2. Create a database user with read/write permissions on `project-sentinel`.
3. Under **Network Access**, allow Render egress IPs (or `0.0.0.0/0` for hackathon demos with strong credentials).
4. Copy the SRV connection string into `MONGODB_URI`:
   ```
   mongodb+srv://<username>:<password>@<cluster>.mongodb.net/project-sentinel?retryWrites=true&w=majority
   ```
5. Optionally run the idempotent seed script locally against Atlas:
   ```bash
   npm run seed
   ```
   *(The backend also executes `seedDatabaseIfEmpty()` automatically on startup when the collections are empty.)*

---

## 2. Backend Deployment on Render
The root `render.yaml` defines the `project-sentinel-api` Web Service pointing to `backend/`.

1. Push the repository to GitHub/GitLab.
2. In Render, choose **New + -> Blueprint** (or create a Web Service with Root Directory `backend`).
3. Configure environment variables in Render:
   - `NODE_ENV=production`
   - `PORT=5000` (Render may override `PORT`; `server.ts` binds `0.0.0.0` using `PORT`)
   - `MONGODB_URI=<your-atlas-connection-string>`
   - `CLIENT_ORIGIN=https://<your-vercel-app>.vercel.app`
   - `AI_BASE_URL=http://localhost:11434/v1` *(or a hosted OpenAI-compatible inference URL; if unreachable in cloud, the instant multi-metric deterministic reasoning engine runs automatically with zero token-cap failures)*
   - `AI_MODEL=llama3.2:3b`
   - `AI_API_KEY=` *(optional)*
   - `AI_TIMEOUT_MS=2500`
4. Preconfigured commands in `render.yaml`:
   - Build: `npm install && npm run build`
   - Start: `npm start`
   - Health check path: `/api/health`

---

## 3. Frontend Deployment on Vercel
1. Import the repository in Vercel.
2. Set **Root Directory** to `frontend`.
3. Framework preset: **Vite**.
4. Build command: `npm run build` | Output directory: `dist`.
5. Configure Environment Variable:
   - `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`
6. `frontend/vercel.json` handles SPA rewrites so `/incidents` and `/incidents/:id` load directly.

---

## 4. Production Smoke-Test Checklist
1. **Health Check:** `GET https://<render-url>/api/health` returns `{ "success": true, "data": { "status": "ok", "database": "connected" } }`.
2. **Dashboard Load:** Open `https://<vercel-url>/` and confirm:
   - Header badge reports `API OK` and `DB CONNECTED`.
   - Live metric cards and Recharts graphs (`1h`, `6h`, `24h`) display seeded telemetry.
3. **Custom & Preset Anomaly Injection:**
   - Test a custom resource consumption profile (e.g., `cpuPercent: 95`, `requestsPerMinute: 300`) via the **Demo Anomaly & Custom Resource Consumption Panel**.
   - Verify `overallStatus` turns `critical` and an open incident is created.
4. **Deduplication Check:** Inject another `cpuPercent` anomaly while the `open` CPU incident exists; confirm the open incident updates in-place instead of duplicating.
5. **Multi-Metric Diagnostic Reasoning:** Open the incident detail page and click **Run AI Root Cause Analysis**. Verify the analysis correlates full resource snapshot metrics (`cpuPercent` vs `requestsPerMinute` / `memoryPercent` / `latencyMs` / `errorRatePercent`) and provides trade-off-aware rectifications. Click again to confirm cached instant response.
6. **Human-Approved Simulated Recovery:** Click an allowlisted action (`Clear Demo Cache`, `Scale Demo Worker`, or `Restart Demo Service`), confirm in the human-in-the-loop modal, and verify `{ status: "simulated", verified: true }`.
7. **Status Transition:** Update incident status to `resolved` and confirm filtered views on `/incidents`.
