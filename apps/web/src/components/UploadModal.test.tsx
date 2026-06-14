import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import UploadModal from './UploadModal';
import type { Store } from '../hooks/useStores';

// Mock useFetch so fetchApi is a controllable vi.fn
vi.mock('../hooks/useFetch', () => ({
  useFetch: vi.fn(),
}));

// Mock Clerk (useFetch internally uses useAuth — mock at useFetch level instead)
vi.mock('@clerk/react', () => ({
  useAuth: vi.fn(() => ({ getToken: vi.fn(async () => 'tok') })),
}));

import { useFetch } from '../hooks/useFetch';
const mockUseFetch = vi.mocked(useFetch);

// Minimal Store fixture matching the Store type
const existingStore: Store = {
  id: 'store-uuid-1234',
  name: 'Balwyn',
  storeNumber: '001',
  createdAt: '2026-01-01T00:00:00Z',
  rouUploadedAt: '2026-05-01T00:00:00Z',
  dsUploadedAt: '2026-05-01T00:00:00Z',
};

// A minimal File for file-input simulation
function makeFile(name = 'ds.csv') {
  return new File(['sku,qty\nSKU1,10'], name, { type: 'text/csv' });
}

// Helper: set up fetchApi mock with per-call responses keyed by URL prefix
function setupFetchMock(responses: Record<string, { ok: boolean; status?: number; json: () => Promise<unknown> }>) {
  const mockFetchApi = vi.fn(async (endpoint: string) => {
    for (const prefix of Object.keys(responses)) {
      if (endpoint.startsWith(prefix)) {
        const r = responses[prefix];
        return {
          ok: r.ok,
          status: r.status ?? (r.ok ? 200 : 400),
          json: r.json,
        } as Response;
      }
    }
    // Default: success with empty body
    return { ok: true, status: 200, json: async () => ({}) } as Response;
  });
  mockUseFetch.mockReturnValue(mockFetchApi);
  return mockFetchApi;
}

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  // Default: both endpoints succeed with no-op results
  setupFetchMock({
    '/api/snapshot-exists': { ok: true, json: async () => ({ exists: false }) },
    '/api/upload': { ok: true, json: async () => ({ rouRows: 0, dsRows: 1 }) },
  });
});

describe('UploadModal — reportingDate plumbing + snapshot-exists warning', () => {
  it('appends reportingDate as YYYY-MM-01 when a DS file + reporting month are set', async () => {
    const mockFetchApi = setupFetchMock({
      '/api/snapshot-exists': { ok: true, json: async () => ({ exists: false }) },
      '/api/upload': { ok: true, json: async () => ({ dsRows: 1 }) },
    });

    render(
      <UploadModal isOpen store={existingStore} onClose={noop} onUploadComplete={noop} />,
    );

    // Select a DS file
    const dsInput = document.getElementById('ds-file') as HTMLInputElement;
    fireEvent.change(dsInput, { target: { files: [makeFile()] } });

    // Set the reporting month
    const monthEl = document.getElementById('reporting-month') as HTMLInputElement;
    fireEvent.change(monthEl, { target: { value: '2026-05' } });

    // Click Upload
    const uploadBtn = screen.getByRole('button', { name: /upload files/i });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      const uploadCall = mockFetchApi.mock.calls.find(c => c[0] === '/api/upload');
      expect(uploadCall).toBeDefined();
      const fd = uploadCall![1]!.body as FormData;
      expect(fd.get('reportingDate')).toBe('2026-05-01');
    });
  });

  it('does NOT append reportingDate when the month input is empty', async () => {
    const mockFetchApi = setupFetchMock({
      '/api/snapshot-exists': { ok: true, json: async () => ({ exists: false }) },
      '/api/upload': { ok: true, json: async () => ({ dsRows: 1 }) },
    });

    render(
      <UploadModal isOpen store={existingStore} onClose={noop} onUploadComplete={noop} />,
    );

    // Select a DS file but leave month empty
    const dsInput = document.getElementById('ds-file') as HTMLInputElement;
    fireEvent.change(dsInput, { target: { files: [makeFile()] } });

    const uploadBtn = screen.getByRole('button', { name: /upload files/i });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      const uploadCall = mockFetchApi.mock.calls.find(c => c[0] === '/api/upload');
      expect(uploadCall).toBeDefined();
      const fd = uploadCall![1]!.body as FormData;
      expect(fd.get('reportingDate')).toBeNull();
    });
  });

  it('renders snapshot-exists warning when the API returns { exists: true } (existing-store mode)', async () => {
    setupFetchMock({
      '/api/snapshot-exists': { ok: true, json: async () => ({ exists: true }) },
      '/api/upload': { ok: true, json: async () => ({}) },
    });

    render(
      <UploadModal isOpen store={existingStore} onClose={noop} onUploadComplete={noop} />,
    );

    // Select a DS file to trigger the snapshot-exists effect
    const dsInput = document.getElementById('ds-file') as HTMLInputElement;
    fireEvent.change(dsInput, { target: { files: [makeFile()] } });

    await waitFor(() => {
      expect(screen.getByText(/uploading will replace it/i)).toBeInTheDocument();
    });
  });

  it('surfaces a reportingDate field error when the server returns field: reportingDate', async () => {
    setupFetchMock({
      '/api/snapshot-exists': { ok: true, json: async () => ({ exists: false }) },
      '/api/upload': {
        ok: false,
        status: 400,
        json: async () => ({
          error: 'Reporting date is invalid or in the future. Please choose a past or current month.',
          field: 'reportingDate',
        }),
      },
    });

    render(
      <UploadModal isOpen store={existingStore} onClose={noop} onUploadComplete={noop} />,
    );

    // Select a DS file and set a (would-be future) month — server rejects it
    const dsInput = document.getElementById('ds-file') as HTMLInputElement;
    fireEvent.change(dsInput, { target: { files: [makeFile()] } });

    const monthEl = document.getElementById('reporting-month') as HTMLInputElement;
    fireEvent.change(monthEl, { target: { value: '2030-12' } });

    const uploadBtn = screen.getByRole('button', { name: /upload files/i });
    fireEvent.click(uploadBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Reporting date is invalid or in the future/i,
      );
    });
  });

  it('month input max is the LOCAL current month (F11) and has placeholder="YYYY-MM"', () => {
    setupFetchMock({
      '/api/snapshot-exists': { ok: true, json: async () => ({ exists: false }) },
    });

    render(
      <UploadModal isOpen store={existingStore} onClose={noop} onUploadComplete={noop} />,
    );

    const monthEl = document.getElementById('reporting-month') as HTMLInputElement;
    expect(monthEl).not.toBeNull();

    // Compute expected max the LOCAL way (same as the component — NOT toISOString)
    const now = new Date();
    const expectedMax = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    expect(monthEl.max).toBe(expectedMax);
    expect(monthEl.getAttribute('placeholder')).toBe('YYYY-MM');
  });
});
