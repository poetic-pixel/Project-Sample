import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import * as api from '../services/api';
import { DemoAnomalyPanel } from './DemoAnomalyPanel';

describe('DemoAnomalyPanel', () => {
  it('allows switching to Custom Resource Profile and submitting custom metrics', async () => {
    const spy = vi.spyOn(api, 'triggerDemoAnomaly').mockResolvedValue({
      incident: {
        id: 'inc-custom-1',
        title: 'Critical: CPU Utilization threshold breached on sentinel-demo-service',
        description: 'Simulated custom breach',
        severity: 'critical',
        status: 'open',
        service: 'sentinel-demo-service',
        triggerMetric: 'cpuPercent',
        observedValue: 95.5,
        thresholdValue: 92,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      currentMetrics: {
        timestamp: new Date().toISOString(),
        service: 'sentinel-demo-service',
        cpuPercent: 95.5,
        memoryPercent: 62,
        latencyMs: 240,
        errorRatePercent: 0.5,
        requestsPerMinute: 280,
      },
    });

    const onTriggered = vi.fn();

    render(
      <MemoryRouter>
        <DemoAnomalyPanel onAnomalyTriggered={onTriggered} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Custom Resource Profile/i }));

    const rpmInput = screen.getByLabelText(/Throughput \(Requests \/ min\)/i);
    fireEvent.change(rpmInput, { target: { value: '280' } });

    fireEvent.click(screen.getByRole('button', { name: /Inject Custom Resource Profile/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        'cpuPercent',
        'critical',
        expect.objectContaining({
          cpuPercent: 95.5,
          requestsPerMinute: 280,
        })
      );
      expect(onTriggered).toHaveBeenCalledTimes(1);
    });
  });
});
