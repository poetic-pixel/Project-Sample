import { describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_RECOVERY_ACTIONS,
  executeSimulatedRecovery,
  InvalidRecoveryActionError,
  isAllowedRecoveryAction,
} from './recoveryService';

describe('Simulated Self-Healing Recovery Allowlist', () => {
  const incident = {
    id: 'inc-recovery-1',
    service: 'sentinel-demo-service',
    title: 'Critical CPU breach',
  };

  it('accepts all three allowlisted simulated actions and returns verified receipt', async () => {
    const persistMock = vi.fn().mockResolvedValue(undefined);

    for (const actionId of ALLOWED_RECOVERY_ACTIONS) {
      expect(isAllowedRecoveryAction(actionId)).toBe(true);
      const receipt = await executeSimulatedRecovery(incident, actionId, persistMock);

      expect(receipt.actionId).toBe(actionId);
      expect(receipt.status).toBe('simulated');
      expect(receipt.verified).toBe(true);
      expect(receipt.message).toContain('[SIMULATED]');
    }

    expect(persistMock).toHaveBeenCalledTimes(3);
  });

  it('rejects unknown or arbitrary recovery action IDs', async () => {
    const persistMock = vi.fn().mockResolvedValue(undefined);
    const disallowed = ['reboot_server', 'exec_shell', 'delete_pod', ''];

    for (const badAction of disallowed) {
      expect(isAllowedRecoveryAction(badAction)).toBe(false);
      await expect(
        executeSimulatedRecovery(incident, badAction, persistMock)
      ).rejects.toBeInstanceOf(InvalidRecoveryActionError);
    }

    expect(persistMock).not.toHaveBeenCalled();
  });
});
