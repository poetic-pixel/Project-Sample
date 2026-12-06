import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  CustomMetricsInput,
  DashboardData,
  DemoAnomalyResult,
  HealthData,
  Incident,
  IncidentAnalysis,
  IncidentSeverity,
  IncidentStatus,
  MetricRange,
  MetricSnapshot,
  RecoveryActionId,
  SimulatedRecoveryReceipt,
  TriggerMetric,
} from '../types';

const DEFAULT_API_BASE_URL = import.meta.env.DEV ? 'http://localhost:5000/api' : '/api';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  const base = (configured?.trim() || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
  return base;
}

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly isNetworkError: boolean;

  constructor(options: {
    code: string;
    message: string;
    status: number;
    isNetworkError?: boolean;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.code = options.code;
    this.status = options.status;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

async function requestApi<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 12000
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });

    let body: ApiSuccessResponse<T> | ApiErrorResponse | null = null;
    try {
      body = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
    } catch {
      body = null;
    }

    if (!response.ok || !body || !body.success) {
      const errorCode = body && !body.success ? body.error.code : `HTTP_${response.status}`;
      const errorMessage =
        body && !body.success
          ? body.error.message
          : `Request failed with status ${response.status}.`;
      throw new ApiClientError({
        code: errorCode,
        message: errorMessage,
        status: response.status,
      });
    }

    return body.data;
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }

    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiClientError({
      code: isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      message: isAbort
        ? 'API request timed out. Check backend responsiveness and retry.'
        : 'Unable to reach Project Sentinel API. Verify the backend server is running.',
      status: 0,
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchHealth(): Promise<HealthData> {
  return requestApi<HealthData>('/health', { method: 'GET' }, 6000);
}

export async function fetchDashboard(): Promise<DashboardData> {
  return requestApi<DashboardData>('/dashboard', { method: 'GET' });
}

export async function fetchMetrics(range: MetricRange): Promise<{ points: MetricSnapshot[] }> {
  return requestApi<{ points: MetricSnapshot[] }>(
    `/metrics?range=${encodeURIComponent(range)}`,
    { method: 'GET' }
  );
}

export async function fetchIncidents(
  status?: IncidentStatus
): Promise<{ incidents: Incident[] }> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestApi<{ incidents: Incident[] }>(`/incidents${query}`, { method: 'GET' });
}

export async function fetchIncidentById(id: string): Promise<{ incident: Incident }> {
  return requestApi<{ incident: Incident }>(`/incidents/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
}

export async function updateIncidentStatus(
  id: string,
  status: IncidentStatus
): Promise<{ incident: Incident }> {
  return requestApi<{ incident: Incident }>(`/incidents/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function analyzeIncident(
  id: string,
  options: { force?: boolean } = {}
): Promise<{ analysis: IncidentAnalysis }> {
  return requestApi<{ analysis: IncidentAnalysis }>(
    `/incidents/${encodeURIComponent(id)}/analyze`,
    {
      method: 'POST',
      body: JSON.stringify({ force: Boolean(options.force) }),
    },
    15000
  );
}

export async function approveRecovery(
  id: string,
  actionId: RecoveryActionId
): Promise<{ recovery: SimulatedRecoveryReceipt }> {
  return requestApi<{ recovery: SimulatedRecoveryReceipt }>(
    `/incidents/${encodeURIComponent(id)}/recovery/approve`,
    {
      method: 'POST',
      body: JSON.stringify({ actionId }),
    }
  );
}

export async function triggerDemoAnomaly(
  metric: TriggerMetric,
  level: IncidentSeverity,
  customMetrics?: CustomMetricsInput
): Promise<DemoAnomalyResult> {
  const payload: {
    metric: TriggerMetric;
    level: IncidentSeverity;
    customMetrics?: CustomMetricsInput;
  } = { metric, level };

  if (customMetrics && Object.keys(customMetrics).length > 0) {
    payload.customMetrics = customMetrics;
  }

  return requestApi<DemoAnomalyResult>('/demo/anomaly', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
