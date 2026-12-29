import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

let AppShell: typeof import('../components/AppShell').default;

const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));

vi.mock('@clerk/react', () => ({
  UserButton: () => <div />,
  SignOutButton: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../hooks/useFetch', () => ({
  useFetch: () => fetchApi,
}));

function renderShell() {
  return render(
    <MemoryRouter>
      <AppShell>
        <p>page</p>
      </AppShell>
    </MemoryRouter>
  );
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(async () => {
  fetchApi.mockReset();
  // The hook keeps the version in a module-level variable; reload it so tests stay independent.
  vi.resetModules();
  AppShell = (await import('../components/AppShell')).default;
});

describe('AppShell API version label', () => {
  it('shows the worker version from /api/health', async () => {
    fetchApi.mockResolvedValue(jsonResponse(200, { orgId: 'org_1', version: '9.8.7' }));
    renderShell();
    expect(await screen.findByText('API v9.8.7')).toBeInTheDocument();
    expect(fetchApi).toHaveBeenCalledWith('/api/health');
  });

  it('keeps the version when the user changes page', async () => {
    fetchApi.mockResolvedValue(jsonResponse(200, { orgId: 'org_1', version: '9.8.7' }));
    const first = renderShell();
    expect(await screen.findByText('API v9.8.7')).toBeInTheDocument();
    first.unmount();
    renderShell();
    expect(screen.getByText('API v9.8.7')).toBeInTheDocument();
    expect(fetchApi).toHaveBeenCalledTimes(1);
  });

  it('asks again on the next page when the first request failed', async () => {
    fetchApi.mockRejectedValueOnce(new Error('network'));
    const first = renderShell();
    await waitFor(() => expect(fetchApi).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 0));
    first.unmount();
    fetchApi.mockResolvedValue(jsonResponse(200, { orgId: 'org_1', version: '9.8.7' }));
    renderShell();
    expect(await screen.findByText('API v9.8.7')).toBeInTheDocument();
  });

  it.each([
    ['the API refuses the request', () => Promise.resolve(jsonResponse(403, { error: 'no', version: '9.8.7' }))],
    ['the request rejects', () => Promise.reject(new Error('network'))],
    ['the response has no version', () => Promise.resolve(jsonResponse(200, { orgId: 'org_1' }))],
    ['the version is a number', () => Promise.resolve(jsonResponse(200, { version: 5 }))],
    ['the version is an object', () => Promise.resolve(jsonResponse(200, { version: { major: 1 } }))],
    ['the body is not JSON', () => Promise.resolve(new Response('<html>', { status: 200 }))],
  ])('shows no version when %s', async (_name, respond) => {
    fetchApi.mockImplementation(respond);
    renderShell();
    await waitFor(() => expect(fetchApi).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(screen.queryByText(/API v/)).not.toBeInTheDocument();
    expect(screen.getByText('page')).toBeInTheDocument();
  });
});
