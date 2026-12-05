# Project Sentinel — Database Schema (MongoDB Atlas / Mongoose)

Project Sentinel persists three collections in MongoDB via Mongoose schemas (`backend/src/models/`).

## 1. `metricsnapshots` (`MetricSnapshotModel`)

Stores simulated point-in-time infrastructure telemetry.

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `timestamp` | `Date` | Required, default `now` | Serialized as ISO 8601 string in API DTOs |
| `service` | `String` | Required, default `'sentinel-demo-service'` | Monitored demo service identifier |
| `cpuPercent` | `Number` | Required, `0–100` | Simulated CPU utilization |
| `memoryPercent` | `Number` | Required, `0–100` | Simulated memory utilization |
| `latencyMs` | `Number` | Required, `>= 0` | Simulated P95 request latency |
| `errorRatePercent` | `Number` | Required, `0–100` | Simulated HTTP error rate |
| `requestsPerMinute` | `Number` | Required, `>= 0` | Simulated request throughput |

**Indexes:**
- `{ timestamp: -1 }` — fast latest-snapshot and time-window queries (`1h`, `6h`, `24h`).
- `{ service: 1, timestamp: -1 }` — service-scoped telemetry queries.

---

## 2. `incidents` (`IncidentModel`)

Stores threshold-breach incidents, lifecycle status, and embedded root-cause analysis.

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `title` | `String` | Required | Human-readable incident summary |
| `description` | `String` | Required | Observed vs threshold explanation + resource context |
| `severity` | `String` | Enum: `'warning' \| 'critical'` | Computed strictly from threshold rules |
| `status` | `String` | Enum: `'open' \| 'investigating' \| 'resolved'`, default `'open'` | Incident lifecycle state |
| `service` | `String` | Required, default `'sentinel-demo-service'` | Target demo service |
| `triggerMetric` | `String` | Enum: `'cpuPercent' \| 'memoryPercent' \| 'latencyMs' \| 'errorRatePercent'` | Breached metric |
| `observedValue` | `Number` | Required | Measured telemetry value |
| `thresholdValue` | `Number` | Required | Threshold breached (`>` rule) |
| `analysis` | Subdocument | Optional (`{ summary, probableCause, recommendations[] }`) | Populated by Ollama or multi-metric deterministic fallback |
| `createdAt` | `Date` | Mongoose `timestamps: true` | Serialized as ISO string |
| `updatedAt` | `Date` | Mongoose `timestamps: true` | Serialized as ISO string |

**Indexes:**
- `{ createdAt: -1 }`
- `{ status: 1, updatedAt: -1 }` — efficient status filtering and recent incident sorting.
- `{ service: 1, triggerMetric: 1, status: 1 }` — duplicate-open-incident prevention lookup.

---

## 3. `simulatedrecoveryrecords` (`SimulatedRecoveryRecordModel`)

Audit trail for human-approved simulated recovery actions.

| Field | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `incidentId` | `ObjectId` | Ref `'Incident'`, required | Linked incident |
| `service` | `String` | Required, default `'sentinel-demo-service'` | Target demo service |
| `actionId` | `String` | Enum: `'clear_demo_cache' \| 'scale_demo_worker' \| 'restart_demo_service'` | Strict allowlist |
| `status` | `String` | Enum: `'simulated'`, default `'simulated'` | Guarantees non-destructive simulation |
| `message` | `String` | Required | Verification summary |
| `verified` | `Boolean` | Required, default `true` | Backend verification flag |
| `approvedAt` | `Date` | Required, default `now` | Operator approval timestamp |

**Indexes:**
- `{ incidentId: 1, approvedAt: -1 }`
- `{ approvedAt: -1 }`
