# Project Sentinel — Architecture & AI Diagnostic Reasoning

## 1. System Architecture & Safety Boundaries

Project Sentinel is a controlled demonstration environment for autonomous operations. **It never connects to, restarts, reconfigures, or executes shell/OS/cloud commands against real infrastructure.**

```text
+-----------------------------------+     HTTPS/JSON (/api)     +-------------------------------------------+
|  React + Vite Operations Console  | <-----------------------> |  Express + TypeScript Backend             |
|  - Dashboard Overview & Charts    |                           |  - Zod Validation (params/query/body)     |
|  - Preset & Custom Anomaly Panel  |                           |  - Strict > Threshold Detection Engine    |
|  - Incidents Queue & Filters      |                           |  - Duplicate-Open-Incident Planner        |
|  - Multi-Metric AI & Recovery UI  |                           |  - Fingerprinted Cache + Ollama + Fallback|
+-----------------------------------+                           |  - Simulated Recovery Allowlist           |
                                                                +---------------------+---------------------+
                                                                                      |
                                                       +------------------------------+------------------------------+
                                                       |                                                             |
                                                       v                                                             v
                                        +-----------------------------+                             +------------------------------------+
                                        | MongoDB Atlas (Mongoose)    |                             | Local Ollama (OpenAI-Compatible)   |
                                        | - MetricSnapshots           |                             | - AI_BASE_URL (localhost:11434/v1) |
                                        | - Incidents                 |                             | - AI_MODEL (llama3.2:3b)           |
                                        | - SimulatedRecoveryRecords  |                             | - AI_TIMEOUT_MS (2500ms)           |
                                        +-----------------------------+                             | - Zero cloud token caps            |
                                                                                                    +------------------------------------+
```

---

## 2. Telemetry & Detection Data Flow

1. **Preset or Custom Telemetry Ingestion (`POST /api/demo/anomaly`):**
   - Accepts either a preset `(metric, level)` spike or custom resource consumption overrides (`customMetrics`: `cpuPercent`, `memoryPercent`, `latencyMs`, `errorRatePercent`, `requestsPerMinute`).
   - Evaluates strict `>` thresholds deterministically:
     - `cpuPercent`: Warning `> 80`, Critical `> 92`
     - `memoryPercent`: Warning `> 82`, Critical `> 94`
     - `latencyMs`: Warning `> 500`, Critical `> 1000`
     - `errorRatePercent`: Warning `> 3`, Critical `> 7`
   - Persists the full `MetricSnapshot` to MongoDB.
2. **Duplicate Open Incident Prevention (`incidentDeduplicator.ts`):**
   - Queries `{ service, triggerMetric, status: 'open' }` backed by the compound MongoDB index `{ service: 1, triggerMetric: 1, status: 1 }`.
   - Updates an existing `open` incident for the same `(service, triggerMetric)` instead of emitting duplicate alerts.

---

## 3. Zero-Token-Cap AI Reasoning, Caching & Multi-Metric Fallback

Project Sentinel eliminates external cloud AI token limits and latency spikes through a 3-stage diagnostic pipeline (`backend/src/services/analysis/analyzer.ts`):

1. **State-Fingerprinted In-Memory Cache:**
   - Computes a fingerprint key from `(incident.id, incident.severity, incident.triggerMetric, rounded observed metrics)`.
   - Repeated `POST /api/incidents/:id/analyze` requests for the same telemetry state return instantaneously without hitting the LLM (unless `{ "force": true }` is explicitly passed).
2. **Local OpenAI-Compatible Ollama Reasoning (`AI_BASE_URL`):**
   - Defaults to `http://localhost:11434/v1` (`llama3.2:3b`) with a strict `AI_TIMEOUT_MS` (`2500ms`) timeout.
   - Feeds the **full observed resource snapshot** (`cpuPercent`, `memoryPercent`, `latencyMs`, `errorRatePercent`, `requestsPerMinute`) **plus recent telemetry trends** (deltas vs. prior samples) into the prompt.
   - Validates output strictly with Zod (`summary`, `probableCause`, `recommendations[]`).
3. **Instant Multi-Metric Heuristic Fallback:**
   - When Ollama is offline, times out, or returns malformed JSON, the engine falls back in sub-millisecond time to `generateMultiMetricDeterministicAnalysis()`, which evaluates cross-metric correlations:
     - **High CPU + Low/Flat RPM:** Diagnoses internal compute loops / GC thrashing rather than traffic growth; warns that `scale_demo_worker` has low payoff vs. `restart_demo_service` + code profiling.
     - **High CPU + Surging RPM:** Diagnoses concurrency saturation; prescribes `scale_demo_worker` while noting downstream DB connection pool trade-offs.
     - **High Latency + Rising Errors:** Diagnoses downstream queue/timeout cascades; prescribes `restart_demo_service` + circuit breakers rather than scaling workers into a retry storm.
     - **High/Climbing Memory + Latency:** Diagnoses cache/buffer bloat triggering GC pauses; prescribes `clear_demo_cache` (noting cold-cache warm-up trade-off).
     - **High Error Rate + Healthy CPU/Mem/Latency:** Diagnoses fast-failing upstream rejections or config drift; warns against scaling workers.

---

## 4. Human-in-the-Loop Simulated Self-Healing

- Strict allowlist in `recoveryService.ts`: `clear_demo_cache`, `scale_demo_worker`, `restart_demo_service`.
- Unknown action IDs fail immediately with `400 INVALID_RECOVERY_ACTION`.
- In the UI, operators confirm selection in a native `<dialog>` modal (`showModal()`) before calling `POST /api/incidents/:id/recovery/approve`, which writes an audit record and returns `{ actionId, status: "simulated", message, verified: true }`.

---

## 5. Cloud Scalability & Cost Profile

- **Zero AI API Token Spend:** Runs locally via Ollama when available and deterministically in-process otherwise, guaranteeing `$0` variable token cost and zero rate-limit failures.
- **MongoDB Atlas M0 Friendly:** Indexed time-range queries (`{ timestamp: -1 }`, `{ service: 1, timestamp: -1 }`) and fingerprinted analysis caching keep both database IOPS and compute overhead minimal.
