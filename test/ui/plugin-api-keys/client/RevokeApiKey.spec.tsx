import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const clearRouteCache = vi.fn();

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useListQuery: () => ({ collectionSlug: 'api-keys' }),
  useRouteCache: () => ({ clearRouteCache }),
}));

const { RevokeApiKey } =
  await import('../../../../packages/plugins/plugin-api-keys/src/client/RevokeApiKey.js');

function keysMade(count: number | null, revoke: Partial<Response> = { ok: true }) {
  vi.mocked(fetch).mockImplementation((input) =>
    Promise.resolve(
      String(input).endsWith('/revoke')
        ? (revoke as Response)
        : ({
            ok: count !== null,
            json: () => Promise.resolve(count === null ? {} : { count }),
          } as Response),
    ),
  );
}

async function clickRevokeKey() {
  const button = screen.getByRole('button', { name: 'Revoke key' });

  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
}

const revokeCalls = () =>
  vi.mocked(fetch).mock.calls.filter(([input]) => String(input).endsWith('/revoke'));

describe('Revoke API key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('confirms before revoking an active key, with no body when it made no keys', async () => {
    keysMade(0);
    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(
      screen.getByText(
        'This will immediately disable Deploy. Any scripts or tools using this key will stop working. This cannot be undone.',
      ),
    ).toBeTruthy();
    expect(revokeCalls()).toEqual([]);
    expect(fetch).toHaveBeenCalledWith('/api/api-keys/key-1/minted-count');

    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    expect(screen.queryByRole('checkbox')).toBeNull();

    await clickRevokeKey();

    await waitFor(() => expect(screen.getByText('Revoked')).toBeTruthy());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(clearRouteCache).toHaveBeenCalled();
    expect(revokeCalls()).toEqual([['/api/api-keys/key-1/revoke', { method: 'POST' }]]);
  });

  it('offers to revoke the keys it made, checked by default', async () => {
    keysMade(2);
    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Also revoke the 2 keys it made',
    });

    expect(checkbox.getAttribute('aria-checked')).toBe('true');

    await clickRevokeKey();

    await waitFor(() => expect(screen.getByText('Revoked')).toBeTruthy());

    expect(revokeCalls()).toEqual([
      [
        '/api/api-keys/key-1/revoke',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cascade: true }),
        },
      ],
    ]);
  });

  it('keeps the keys it made when the box is cleared', async () => {
    keysMade(1);
    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Also revoke the key it made' }));
    await clickRevokeKey();

    await waitFor(() => expect(screen.getByText('Revoked')).toBeTruthy());

    expect(revokeCalls()[0]?.[1]).toMatchObject({ body: JSON.stringify({ cascade: false }) });
  });

  it('still offers the box, checked, when the count fails', async () => {
    keysMade(null);
    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));

    const checkbox = await screen.findByRole('checkbox', { name: 'Also revoke the keys it made' });

    expect(checkbox.getAttribute('aria-checked')).toBe('true');
  });

  it('keeps the revoke dialog open with the error when revoking fails', async () => {
    keysMade(0, { ok: false, json: () => Promise.resolve({ detail: 'Key is in use' }) });

    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await clickRevokeKey();

    expect((await screen.findByRole('alert')).textContent).toBe('Key is in use');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(clearRouteCache).not.toHaveBeenCalled();
  });

  it("shows the Problem's detail when revoking fails", async () => {
    keysMade(0, {
      ok: false,
      json: () => Promise.resolve({ code: 'api-keys.not-found', detail: 'API key not found' }),
    });

    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await clickRevokeKey();

    expect((await screen.findByRole('alert')).textContent).toBe('API key not found');
  });

  it('cancels revocation without calling the revoke endpoint', async () => {
    keysMade(0);
    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();

    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());

    expect(revokeCalls()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeTruthy();
  });

  it('waits for the count before Revoke key works', async () => {
    let answer: (response: Response) => void = () => undefined;

    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );

    render(<RevokeApiKey rowData={{ id: 'key-1', name: 'Deploy' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));

    const button = screen.getByRole('button', { name: 'Revoke key' }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);

    fireEvent.click(button);

    expect(revokeCalls()).toEqual([]);

    answer({ ok: true, json: () => Promise.resolve({ count: 1 }) } as Response);

    expect(
      (await screen.findByRole('checkbox', { name: 'Also revoke the key it made' })).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');

    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it('offers the box when the only live key it made sits under a key revoked on its own', async () => {
    type Key = { id: string; mintedBy: string | null; revokedAt: string | null };
    const keys: Key[] = [
      { id: 'P', mintedBy: null, revokedAt: null },
      { id: 'K', mintedBy: 'P', revokedAt: '2026-11-01T00:00:00.000Z' },
      { id: 'C', mintedBy: 'K', revokedAt: null },
    ];

    const below = (id: string): Key[] =>
      keys.filter((key) => key.mintedBy === id).flatMap((key) => [key, ...below(key.id)]);

    vi.mocked(fetch).mockImplementation((input, init) => {
      const url = String(input);
      const answer = (body: unknown) =>
        Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);

      if (url.endsWith('/P/revoke')) {
        const body: { cascade?: boolean } = init?.body
          ? (JSON.parse(String(init.body)) as { cascade: boolean })
          : {};

        const now = new Date().toISOString();

        keys[0].revokedAt = now;
        if (body.cascade !== false) below('P').forEach((key) => (key.revokedAt ??= now));

        return answer({});
      }

      if (url.endsWith('/P/minted-count')) {
        return answer({ count: below('P').filter((key) => !key.revokedAt).length });
      }

      return answer({
        totalDocs: keys.filter((key) => key.mintedBy === 'P' && !key.revokedAt).length,
      });
    });

    render(<RevokeApiKey rowData={{ id: 'P', name: 'Parent' }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));

    const checkbox = await screen.findByRole('checkbox', { name: 'Also revoke the key it made' });

    fireEvent.click(checkbox);
    await clickRevokeKey();

    await waitFor(() => expect(keys[0].revokedAt).not.toBeNull());

    expect(keys[2].revokedAt).toBeNull();
  });

  it('shows revoked keys without an action', () => {
    render(<RevokeApiKey rowData={{ id: 'key-1', revokedAt: '2026-07-29' }} />);

    expect(screen.getByText('Revoked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  });
});
