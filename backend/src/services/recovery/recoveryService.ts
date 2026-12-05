import type { Incident, RecoveryActionId, SimulatedRecoveryReceipt } from '../../types';

export const ALLOWED_RECOVERY_ACTIONS: readonly RecoveryActionId[] = [
  'clear_demo_cache',
  'scale_demo_worker',
  'restart_demo_service',
] as const;

export interface RecoveryActionMetadata {
  actionId: RecoveryActionId;
  label: string;
  description: string;
  simulatedOutcome: string;
}

export const RECOVERY_ACTION_CATALOG: Readonly<Record<RecoveryActionId, RecoveryActionMetadata>> = {
  clear_demo_cache: {
    actionId: 'clear_demo_cache',
    label: 'Clear Demo Cache',
    description: 'Simulates flushing stale in-memory application cache entries for the demo service.',
    simulatedOutcome: 'Simulated cache flush completed cleanly; transient memory buffers released.',
  },
  scale_demo_worker: {
    actionId: 'scale_demo_worker',
    label: 'Scale Demo Worker',
    description: 'Simulates adding a horizontal demo worker replica to absorb traffic spikes.',
    simulatedOutcome:
      'Simulated worker pool scaled from 2 to 3 demo replicas; request queue pressure reduced.',
  },
  restart_demo_service: {
    actionId: 'restart_demo_service',
    label: 'Restart Demo Service',
    description: 'Simulates a graceful rolling recycle of the demo service worker process.',
    simulatedOutcome: 'Simulated rolling restart verified; demo service health probes passed.',
  },
};

export function isAllowedRecoveryAction(actionId: string): actionId is RecoveryActionId {
  return (ALLOWED_RECOVERY_ACTIONS as readonly string[]).includes(actionId);
}

export class InvalidRecoveryActionError extends Error {
  public readonly code = 'INVALID_RECOVERY_ACTION';
  public readonly statusCode = 400;

  constructor(actionId: string) {
    super(
      `Recovery action "${actionId}" is not in the allowlist (${ALLOWED_RECOVERY_ACTIONS.join(', ')}).`
    );
    this.name = 'InvalidRecoveryActionError';
  }
}

export type PersistRecoveryFn = (record: {
  incidentId: string;
  service: string;
  actionId: RecoveryActionId;
  status: 'simulated';
  message: string;
  verified: true;
}) => Promise<void>;

/**
 * Executes a strictly simulated recovery action against the allowlist.
 * Never invokes OS, shell, container, or cloud commands.
 */
export async function executeSimulatedRecovery(
  incident: Pick<Incident, 'id' | 'service' | 'title'>,
  actionId: string,
  persistRecord?: PersistRecoveryFn
): Promise<SimulatedRecoveryReceipt> {
  if (!isAllowedRecoveryAction(actionId)) {
    throw new InvalidRecoveryActionError(actionId);
  }

  const metadata = RECOVERY_ACTION_CATALOG[actionId];
  const message = `[SIMULATED] ${metadata.simulatedOutcome} (Target: ${incident.service}, Incident: ${incident.id}). No real infrastructure was modified.`;

  if (persistRecord) {
    await persistRecord({
      incidentId: incident.id,
      service: incident.service,
      actionId,
      status: 'simulated',
      message,
      verified: true,
    });
  }

  return {
    actionId,
    status: 'simulated',
    message,
    verified: true,
  };
}
