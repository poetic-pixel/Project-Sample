import type { Incident, IncidentSeverity, TriggerMetric } from '../../types';
import type { IncidentCandidate } from './detector';

export interface IncidentDeduplicationPlan {
  action: 'create' | 'update';
  targetIncidentId?: string;
  payload: {
    title: string;
    description: string;
    severity: IncidentSeverity;
    status: 'open';
    service: string;
    triggerMetric: TriggerMetric;
    observedValue: number;
    thresholdValue: number;
  };
}

/**
 * Pure domain planner for duplicate-open-incident prevention.
 * If an open incident already exists for the same (service, triggerMetric),
 * it plans an update instead of creating a duplicate incident.
 */
export function planOpenIncidentUpsert(
  existingOpenIncident: Pick<
    Incident,
    'id' | 'severity' | 'service' | 'triggerMetric' | 'status'
  > | null,
  candidate: IncidentCandidate
): IncidentDeduplicationPlan {
  const isMatchingOpen =
    existingOpenIncident !== null &&
    existingOpenIncident.status === 'open' &&
    existingOpenIncident.service === candidate.service &&
    existingOpenIncident.triggerMetric === candidate.triggerMetric;

  if (!isMatchingOpen) {
    return {
      action: 'create',
      payload: {
        title: candidate.title,
        description: candidate.description,
        severity: candidate.severity,
        status: 'open',
        service: candidate.service,
        triggerMetric: candidate.triggerMetric,
        observedValue: candidate.observedValue,
        thresholdValue: candidate.thresholdValue,
      },
    };
  }

  const nextSeverity: IncidentSeverity =
    existingOpenIncident.severity === 'critical' || candidate.severity === 'critical'
      ? 'critical'
      : 'warning';

  return {
    action: 'update',
    targetIncidentId: existingOpenIncident.id,
    payload: {
      title: candidate.title,
      description: candidate.description,
      severity: nextSeverity,
      status: 'open',
      service: candidate.service,
      triggerMetric: candidate.triggerMetric,
      observedValue: candidate.observedValue,
      thresholdValue: candidate.thresholdValue,
    },
  };
}
