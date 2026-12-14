import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const clearRouteCache = vi.fn();
const auth = vi.hoisted(() => ({ user: { id: 7 } as { id: number } | null }));

vi.mock('@frogbotai/ui/admin', () => ({
  useAuth: () => ({ user: auth.user }),
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useListQuery: () => ({ collectionSlug: 'api-keys' }),
  useRouteCache: () => ({ clearRouteCache }),
}));

const { ApiKeyActions, RotateApiKey } =
  await import('../../../../packages/plugins/plugin-api-keys/src/client/RotateApiKey.js');

const reply = (body: unknown, ok = true) => ({ ok, json: () => Promise.resolve(body) }) as Response;

const rotateCalls = () =>
  vi.mocked(fetch).mock.calls.filter(([input]) => String(input).endsWith('/rotate'));

describe('Rotate API key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.user = { id: 7 };
    vi.stubGlobal('fetch', vi.fn());

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn() },
    });
  });

  it('shows Rotate before Revoke on the owner’s live key', () => {
    vi.mocked(fetch).mockResolvedValue(reply({ count: 0 }));
    render(<ApiKeyActions rowData={{ id: 'key-1', name: 'Deploy', owner: 7 }} />);

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Rotate',
      'Revoke',
    ]);
  });

  it('hides Rotate on someone else’s key, a revoked key, and when signed out', () => {
    const { rerender } = render(<RotateApiKey rowData={{ id: 'key-1', owner: { id: 8 } }} />);

    expect(screen.queryByRole('button', { name: 'Rotate' })).toBeNull();

    rerender(<RotateApiKey rowData={{ id: 'key-1', owner: 7, revokedAt: '2026-12-01' }} />);

    expect(screen.queryByRole('button', { name: 'Rotate' })).toBeNull();

    auth.user = null;
    rerender(<RotateApiKey rowData={{ id: 'key-2', owner: 7 }} />);

    expect(screen.queryByRole('button', { name: 'Rotate' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads hidden owners in one request for every row', async () => {
    vi.mocked(fetch).mockResolvedValue(
      reply({
        docs: [
          { id: 'a', owner: 7 },
          { id: 'b', owner: 8 },
        ],
      }),
    );

    render(
      <>
        <RotateApiKey rowData={{ id: 'a', name: 'Mine' }} />
        <RotateApiKey rowData={{ id: 'b', name: 'Theirs' }} />
      </>,
    );

    await screen.findByRole('button', { name: 'Rotate' });

    expect(screen.getAllByRole('button', { name: 'Rotate' })).toHaveLength(1);
    expect(fetch).toHaveBeenCalledOnce();

    const url = new URL(String(vi.mocked(fetch).mock.calls[0]?.[0]), 'http://x');

    expect(url.pathname).toBe('/api/api-keys');
    expect(url.searchParams.get('where[id][in]')).toBe('a,b');
    expect(url.searchParams.get('select[owner]')).toBe('true');
  });

  it('confirms, rotates, and shows the new key once', async () => {
    vi.mocked(fetch).mockResolvedValue(reply({ token: 'frogbot_new' }));
    render(<RotateApiKey rowData={{ id: 'key-1', name: 'Deploy', owner: 7 }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));

    expect(screen.getByRole('dialog', { name: 'Rotate API Key' })).toBeTruthy();
    expect(
      screen.getByText(/new key for Deploy with the same name, expiry and limits/),
    ).toBeTruthy();
    expect(rotateCalls()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Rotate key' }));

    await screen.findByText('frogbot_new');

    expect(rotateCalls()).toEqual([['/api/api-keys/key-1/rotate', { method: 'POST' }]]);
    expect(screen.getByText('The old key has stopped working.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copy API key' }));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('frogbot_new');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(clearRouteCache).toHaveBeenCalled();
  });

  it('shows the refusal and keeps the old key', async () => {
    vi.mocked(fetch).mockResolvedValue(reply({ detail: 'This API key has expired.' }, false));
    render(<RotateApiKey rowData={{ id: 'key-1', name: 'Deploy', owner: 7 }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rotate key' }));

    expect((await screen.findByRole('alert')).textContent).toBe('This API key has expired.');
    expect(screen.queryByText(/stopped working/)).toBeNull();
    expect(clearRouteCache).not.toHaveBeenCalled();
  });
});
