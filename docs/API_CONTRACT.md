# Project Sentinel — API Contract (`/api`)

All backend API endpoints are mounted under the `/api` prefix.

## Response Envelope

Every **success** response returns:
```json
{
  "success": true,
  "data": {}
}
```

Every **error** response returns:
```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Readable message"
  }
}
```

Common error codes:
- `VALIDATION_ERROR` (`400`): Zod parameter, query, or body validation failed, or custom metrics did not breach any warning/critical threshold.
- `INVALID_RECOVERY_ACTION` (`400`): Recovery action ID is not in the allowlist.
- `INVALID_JSON` (`400`): Malformed JSON request payload.
- `NOT_FOUND` (`404`): Incident ID or route does not exist.
- `DATABASE_UNAVAILABLE` (`503`): MongoDB Atlas connection is disconnected.
- `INTERNAL_ERROR` (`500`): Controlled unexpected server error (never leaks stack traces or secrets).

---

## Endpoints

### 1. `GET /api/health`
Returns service health and live MongoDB connectivity state. Always available even when the database is disconnected.

Response (`200`):
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "database": "connected"
  }
}
```
`database` is `"connected"` or `"disconnected"`.

---

### 2. `GET /api/dashboard`
Returns the latest simulated metric snapshot, overall health classification, count of open incidents, and recent incidents.

Response (`200`):
```json
{
  "success": true,
  "data": {
    "currentMetrics": {
      "timestamp": "2026-12-05T16:30:00.000Z",
      "service": "sentinel-demo-service",
      "cpuPercent": 42.5,
      "memoryPercent": 56.2,
      "latencyMs": 148,
      "errorRatePercent": 0.4,
      "requestsPerMinute": 1240
    },
    "overallStatus": "healthy",
    "openIncidents": 1,
    "recentIncidents": []
  }
}
```

---

### 3. `GET /api/metrics?range=1h`
Returns chronological simulated telemetry points for the requested time window.

- Query param `range`: `"1h"` | `"6h"` | `"24h"` (defaults to `"1h"`).

Response (`200`):
```json
{
  "success": true,
  "data": {
    "points": [
      {
        "timestamp": "2026-12-05T16:00:00.000Z",
        "service": "sentinel-demo-service",
        "cpuPercent": 44.1,
        "memoryPercent": 58.0,
        "latencyMs": 152,
        "errorRatePercent": 0.5,
        "requestsPerMinute": 1280
      }
    ]
  }
}
```

---

### 4. `GET /api/incidents?status=open`
Lists incidents ordered by most recently updated.

- Optional query param `status`: `"open"` | `"investigating"` | `"resolved"`.

Response (`200`):
```json
{
  "success": true,
  "data": {
    "incidents": []
  }
}
```

---

### 5. `GET /api/incidents/:id`
Fetches a single incident by ID.

Response (`200`):
```json
{
  "success": true,
  "data": {
    "incident": {
      "id": "6751a...",
      "title": "Warning: Memory Utilization threshold breached on sentinel-demo-service",
      "description": "Simulated telemetry observed Memory Utilization at 84.6%...",
      "severity": "warning",
      "status": "open",
      "service": "sentinel-demo-service",
      "triggerMetric": "memoryPercent",
      "observedValue": 84.6,
      "thresholdValue": 82,
      "createdAt": "2026-12-05T16:00:00.000Z",
      "updatedAt": "2026-12-05T16:00:00.000Z"
    }
  }
}
```

---

### 6. `PATCH /api/incidents/:id/status`
Updates an incident's lifecycle status.

Request body:
```json
{
  "status": "investigating"
}
```
Valid statuses: `"open"` | `"investigating"` | `"resolved"`.

Response (`200`):
```json
{
  "success": true,
  "data": {
    "incident": { "...": "..." }
  }
}
```

---

### 7. `POST /api/incidents/:id/analyze`
Generates and persists a multi-metric diagnostic analysis for an incident using:
1. State-fingerprinted in-memory cache (`(incident.id, incident.severity, incident.triggerMetric, rounded observed metrics)`), unless `{ "force": true }` is supplied.
2. Local OpenAI-compatible Ollama endpoint (`AI_BASE_URL`, `AI_MODEL`, `AI_TIMEOUT_MS`).
3. Instant multi-metric deterministic reasoning fallback when Ollama is offline or times out.

Optional request body:
```json
{
  "force": false
}
```

Response (`200`):
```json
{
  "success": true,
  "data": {
    "analysis": {
      "summary": "...",
      "probableCause": "...",
      "recommendations": ["...", "...", "..."]
    }
  }
}
```

---

### 8. `POST /api/incidents/:id/recovery/approve`
Records human-in-the-loop approval for a **strictly simulated** recovery action from the allowlist.

Request body:
```json
{
  "actionId": "clear_demo_cache"
}
```
Allowed `actionId` values:
- `"clear_demo_cache"`
- `"scale_demo_worker"`
- `"restart_demo_service"`

Response (`200`):
```json
{
  "success": true,
  "data": {
    "recovery": {
      "actionId": "clear_demo_cache",
      "status": "simulated",
      "message": "[SIMULATED] Simulated cache flush completed cleanly; transient memory buffers released. (Target: sentinel-demo-service, Incident: ...). No real infrastructure was modified.",
      "verified": true
    }
  }
}
```

---

### 9. `POST /api/demo/anomaly`
Injects a simulated anomaly snapshot (preset or custom resource consumption profile), runs deterministic threshold detection, and creates or updates an open incident (with duplicate-open-incident prevention).

Request body:
```json
{
  "metric": "cpuPercent",
  "level": "critical",
  "customMetrics": {
    "cpuPercent": 96.5,
    "memoryPercent": 64.0,
    "latencyMs": 310,
    "errorRatePercent": 0.5,
    "requestsPerMinute": 420
  }
}
```
- `metric`: `"cpuPercent"` | `"memoryPercent"` | `"latencyMs"` | `"errorRatePercent"`
- `level`: `"warning"` | `"critical"`
- `customMetrics` (optional): `Partial<Pick<MetricSnapshot, "cpuPercent" | "memoryPercent" | "latencyMs" | "errorRatePercent" | "requestsPerMinute">>`

Response (`201`):
```json
{
  "success": true,
  "data": {
    "incident": { "...": "..." },
    "currentMetrics": { "...": "..." }
  }
}
```
