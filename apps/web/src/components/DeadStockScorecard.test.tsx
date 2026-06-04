import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DeadStockScorecard } from './DeadStockScorecard';
import type { ScoreData } from '../hooks/useScorecard';

// Mock the data source rather than the network (LOW review item #8).
vi.mock('../hooks/useScorecard', () => ({
  useScorecard: vi.fn(),
}));

import { useScorecard } from '../hooks/useScorecard';

const mockUseScorecard = vi.mocked(useScorecard);

// Base fixture matching the ScoreData shape — overridden per test.
function makeScore(overrides: Partial<ScoreData> = {}): ScoreData {
  return {
    topSkus: [
      { storeName: 'Balwyn', sku: 'SKU1', description: 'Item One', value: 500 },
    ],
    topDepartments: [{ dept: 'Vitamins', value: 500 }],
    monthlyTrend: [
      { month: '2026-01-01', totalValue: 1000 },
      { month: '2026-02-01', totalValue: 800 },
    ],
    mom: { currentTotal: 800, priorTotal: 1000, hasPriorData: true },
    hasCostData: true,
    ...overrides,
  };
}

function mockReturn(scorecard: ScoreData) {
  mockUseScorecard.mockReturnValue({
    scorecard,
    loading: false,
    error: null,
    refetch: vi.fn(),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DeadStockScorecard — MoM, ranked lists, and collecting states', () => {
  it('no prior period: shows muted label and no arrow', () => {
    mockReturn(
      makeScore({ mom: { currentTotal: 800, priorTotal: 0, hasPriorData: false } }),
    );

    render(<DeadStockScorecard />);

    expect(screen.getByText(/No prior period to compare yet/)).toBeInTheDocument();
    // No ▲/▼ arrow anywhere in the rendered output.
    expect(screen.queryByText(/[▲▼]/)).not.toBeInTheDocument();
  });

  it('delta DOWN (good): renders a ▼ arrow in teal #0F766E', () => {
    mockReturn(
      makeScore({ mom: { currentTotal: 800, priorTotal: 1000, hasPriorData: true } }),
    );

    render(<DeadStockScorecard />);

    // The delta paragraph contains the ▼ glyph and carries the teal colour.
    const deltaEl = screen.getByText(/vs prior 30 days/).closest('p');
    expect(deltaEl).not.toBeNull();
    expect(deltaEl!.textContent).toContain('▼');
    expect(deltaEl).toHaveStyle({ color: '#0F766E' });
  });

  it('delta UP (bad): renders a ▲ arrow in red #DC2626', () => {
    mockReturn(
      makeScore({ mom: { currentTotal: 1200, priorTotal: 1000, hasPriorData: true } }),
    );

    render(<DeadStockScorecard />);

    const deltaEl = screen.getByText(/vs prior 30 days/).closest('p');
    expect(deltaEl).not.toBeNull();
    expect(deltaEl!.textContent).toContain('▲');
    expect(deltaEl).toHaveStyle({ color: '#DC2626' });
  });

  it('trend with <2 points: shows collecting message and no AreaChart', () => {
    mockReturn(
      makeScore({ monthlyTrend: [{ month: '2026-01-01', totalValue: 1000 }] }),
    );

    const { container } = render(<DeadStockScorecard />);

    expect(screen.getByText('Trend builds as you upload over time.')).toBeInTheDocument();
    // recharts renders an <svg> for the AreaChart; none should be present.
    expect(container.querySelector('svg')).toBeNull();
  });

  it('missing cost data: shows the amber missing-cost notice', () => {
    mockReturn(makeScore({ hasCostData: false }));

    render(<DeadStockScorecard />);

    expect(screen.getByText(/Some items have no cost data/)).toBeInTheDocument();
  });
});
