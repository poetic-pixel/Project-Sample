import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IncidentStatusBadge, SeverityBadge, SimulatedBadge } from './StatusBadge';

describe('StatusBadge Components', () => {
  it('renders readable labels for all severity levels', () => {
    render(
      <div>
        <SeverityBadge severity="healthy" />
        <SeverityBadge severity="warning" />
        <SeverityBadge severity="critical" />
      </div>
    );

    expect(screen.getByText('HEALTHY')).toBeInTheDocument();
    expect(screen.getByText('WARNING')).toBeInTheDocument();
    expect(screen.getByText('CRITICAL')).toBeInTheDocument();
  });

  it('renders incident status and simulated badges', () => {
    render(
      <div>
        <IncidentStatusBadge status="open" />
        <IncidentStatusBadge status="investigating" />
        <IncidentStatusBadge status="resolved" />
        <SimulatedBadge />
      </div>
    );

    expect(screen.getByText('OPEN')).toBeInTheDocument();
    expect(screen.getByText('INVESTIGATING')).toBeInTheDocument();
    expect(screen.getByText('RESOLVED')).toBeInTheDocument();
    expect(screen.getByText('SIMULATED ONLY')).toBeInTheDocument();
  });
});
