import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { UnmatchedItem } from '../hooks/useMatchRun';
import type { UsageData } from '../hooks/useUsage';

// EE-04 (revenue gate) + EE-02 (candidate selection presence):
// In MatchPage's Ethical Exchange section, after a completed match run with
// unmatched items, Pro/Enterprise users must see the candidate table + Export
// PDF control, while Free users must see the upgrade teaser (ethicalexchange.com.au
// link + Upgrade button) and NOT the candidate table. This protects the paid
// feature boundary. We mock the data hooks (UploadModal.test.tsx pattern) and
// flip plan_tier between 'free' and 'pro'.

// --- Mocks: data hooks ---
vi.mock('../hooks/useMatchRun', () => ({
  useMatchRun: vi.fn(),
}));
vi.mock('../hooks/useUsage', () => ({
  useUsage: vi.fn(),
}));
vi.mock('../hooks/useStores', () => ({
  useStores: vi.fn(() => ({ stores: [], loading: false, error: null, refresh: vi.fn() })),
}));
vi.mock('../hooks/useDeadStockSummary', () => ({
  useDeadStockSummary: vi.fn(() => ({ summary: null, loading: false, error: null, refetch: vi.fn() })),
}));
vi.mock('../hooks/useFetch', () => ({
  useFetch: vi.fn(() => vi.fn(async () => ({ ok: true, json: async () => ({}) }))),
}));
vi.mock('@clerk/react', () => ({
  useOrganization: vi.fn(() => ({ organization: { name: 'Acme Pharmacy' } })),
}));

// --- Mocks: heavy child components (not under test; keep render stable) ---
vi.mock('../components/AppShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../components/PostMatchChart', () => ({
  PostMatchChart: () => <div data-testid="post-match-chart" />,
}));
vi.mock('../components/CostReport', () => ({
  CostReport: () => <div data-testid="cost-report" />,
}));

import MatchPage from './MatchPage';
import { useMatchRun } from '../hooks/useMatchRun';
import { useUsage } from '../hooks/useUsage';

const mockUseMatchRun = vi.mocked(useMatchRun);
const mockUseUsage = vi.mocked(useUsage);

const unmatchedFixture: UnmatchedItem[] = [
  {
    sku: 'SKU100',
    soh: 12,
    description: 'Dead Item A',
    cost: 50,
    isRanged: true,
    department: 'OTC',
    sourceStore: 'Balwyn',
  },
  {
    sku: 'SKU200',
    soh: 5,
    description: 'Dead Item B',
    cost: 80,
    isRanged: false,
    department: 'Vitamins',
    sourceStore: 'Carnegie',
  },
];

// A completed match run with unmatched items so the EE section renders.
function completedRun() {
  return {
    results: [],
    warnings: [],
    unmatched: unmatchedFixture,
    loading: false,
    error: null,
    hasRun: true,
    runMatch: vi.fn(),
    upgradeTo: null,
  };
}

function usageFor(plan_tier: UsageData['plan_tier']): UsageData {
  return { count: 0, limit: plan_tier === 'free' ? 1 : -1, plan_tier, store_count: 2 };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUseMatchRun.mockReturnValue(completedRun());
});

describe('MatchPage — Ethical Exchange free-tier gate', () => {
  it('PRO: shows candidate table + Export PDF, hides the upgrade teaser', () => {
    mockUseUsage.mockReturnValue({
      usage: usageFor('pro'),
      loading: false,
      error: null,
      refresh: vi.fn(),
    });

    render(<MatchPage />);

    // Candidate table present: heading with counts + Export PDF control + rows.
    expect(screen.getByText(/Ethical Exchange Candidates/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Export Ethical Exchange listing as PDF/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('SKU100')).toBeInTheDocument();
    expect(screen.getByText('SKU200')).toBeInTheDocument();

    // Teaser absent.
    expect(screen.queryByText(/Upgrade to Pro to unlock this feature/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ethicalexchange\.com\.au/i)).not.toBeInTheDocument();
  });

  it('FREE: shows upgrade teaser (ethicalexchange.com.au + Upgrade button), hides candidate table', () => {
    mockUseUsage.mockReturnValue({
      usage: usageFor('free'),
      loading: false,
      error: null,
      refresh: vi.fn(),
    });

    render(<MatchPage />);

    // Teaser present: external link + upgrade CTA.
    const link = screen.getByRole('link', { name: /ethicalexchange\.com\.au/i });
    expect(link).toHaveAttribute('href', 'https://ethicalexchange.com.au');
    expect(screen.getByText(/Upgrade to Pro to unlock this feature/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Upgrade to Pro$/i })).toBeInTheDocument();

    // Candidate table + export control absent (gate holds).
    expect(screen.queryByText(/Ethical Exchange Candidates/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Export Ethical Exchange listing as PDF/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('SKU100')).not.toBeInTheDocument();
  });
});
