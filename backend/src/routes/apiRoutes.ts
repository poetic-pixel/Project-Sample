import { Router } from 'express';
import { z } from 'zod';
import type { ControllerDeps } from '../controllers/sentinelController';
import { createSentinelController } from '../controllers/sentinelController';
import { createRequireDatabaseMiddleware } from '../middleware/requireDatabase';
import { validateRequest } from '../middleware/validate';

const idParamSchema = z.object({
  id: z.string().trim().min(1, 'Incident id is required'),
});

const metricsQuerySchema = z.object({
  range: z.enum(['1h', '6h', '24h']).optional().default('1h'),
});

const incidentsQuerySchema = z.object({
  status: z.enum(['open', 'investigating', 'resolved']).optional(),
});

const updateStatusBodySchema = z.object({
  status: z.enum(['open', 'investigating', 'resolved']),
});

const analyzeBodySchema = z
  .object({
    force: z.boolean().optional(),
  })
  .optional();

const approveRecoveryBodySchema = z.object({
  actionId: z.string().trim().min(1, 'actionId is required'),
});

const customMetricsSchema = z
  .object({
    cpuPercent: z.number().min(0).max(100).optional(),
    memoryPercent: z.number().min(0).max(100).optional(),
    latencyMs: z.number().min(0).max(60000).optional(),
    errorRatePercent: z.number().min(0).max(100).optional(),
    requestsPerMinute: z.number().min(0).max(1000000).optional(),
  })
  .strict()
  .optional();

const demoAnomalyBodySchema = z.object({
  metric: z.enum(['cpuPercent', 'memoryPercent', 'latencyMs', 'errorRatePercent']),
  level: z.enum(['warning', 'critical']),
  customMetrics: customMetricsSchema,
});

export function createApiRouter(deps: ControllerDeps): Router {
  const router = Router();
  const controller = createSentinelController(deps);
  const requireDb = createRequireDatabaseMiddleware(deps.isStoreAvailable ?? deps.isDatabaseConnected);

  // Health endpoint always accessible so operators can inspect database connectivity
  router.get('/health', controller.getHealth);

  // Database-backed operational routes
  router.get('/dashboard', requireDb, controller.getDashboard);

  router.get(
    '/metrics',
    requireDb,
    validateRequest({ query: metricsQuerySchema }),
    controller.getMetrics
  );

  router.get(
    '/incidents',
    requireDb,
    validateRequest({ query: incidentsQuerySchema }),
    controller.getIncidents
  );

  router.get(
    '/incidents/:id',
    requireDb,
    validateRequest({ params: idParamSchema }),
    controller.getIncidentById
  );

  router.patch(
    '/incidents/:id/status',
    requireDb,
    validateRequest({ params: idParamSchema, body: updateStatusBodySchema }),
    controller.updateIncidentStatus
  );

  router.post(
    '/incidents/:id/analyze',
    requireDb,
    validateRequest({ params: idParamSchema, body: analyzeBodySchema }),
    controller.analyzeIncidentById
  );

  router.post(
    '/incidents/:id/recovery/approve',
    requireDb,
    validateRequest({ params: idParamSchema, body: approveRecoveryBodySchema }),
    controller.approveRecovery
  );

  router.post(
    '/demo/anomaly',
    requireDb,
    validateRequest({ body: demoAnomalyBodySchema }),
    controller.triggerDemoAnomaly
  );

  return router;
}
