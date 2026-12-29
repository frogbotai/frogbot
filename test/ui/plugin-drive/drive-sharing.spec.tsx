import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createRestDriveAdapter } from '../../../packages/plugins/plugin-drive/src/client/adapter.js';
import { SharingEditor } from '../../../packages/plugins/plugin-drive/src/client/SharingEditor.js';
import { fakeAdapter } from './drive-fixture.js';

function sharing() {
  const adapter = fakeAdapter({});
  const onSaved = vi.fn();
  const submit = vi.fn((event) => event.preventDefault());

  render(
    <form onSubmit={submit}>
      <SharingEditor
        adapter={adapter}
        details={{
          kind: 'artifact',
          id: 6,
          name: 'Launch brief',
          owner: 1,
          sharing: { everyone: null, editors: [], viewers: [] },
          updatedAt: '2026-12-01T00:00:00.000Z',
        }}
        onSaved={onSaved}
        user={1}
      />
    </form>,
  );

  return { adapter, onSaved, submit, input: screen.getByLabelText('Find a person by email') };
}

describe('Drive sharing', () => {
  it('uses document and field access independently and falls back to read only if unavailable', async () => {
    const access = vi
      .fn<(method?: string) => Promise<Response>>()
      .mockResolvedValueOnce(
        Response.json({
          update: { permission: true, where: { owner: { equals: 1 } } },
          fields: { content: true, viewers: { read: true } },
        }),
      )
      .mockResolvedValueOnce(Response.json({ fields: true }))
      .mockResolvedValueOnce(Response.json({ fields: true, update: true }))
      .mockRejectedValueOnce(new Error('Access check unavailable'));

    const adapter = createRestDriveAdapter({
      fetch: (input, init) => {
        if (input === '/api/drive/config') {
          return Promise.resolve(Response.json({ artifactsSlug: 'work', folderField: 'folder' }));
        }

        if (input === '/api/work/access/6') return access(init?.method);

        return Promise.resolve(
          Response.json({ id: 6, title: 'Launch brief', folder: null, content: 'Sample' }),
        );
      },
    });

    const load = () => adapter.details({ kind: 'artifact', id: 6 });

    expect(await load()).toMatchObject({ canEdit: true, canShare: false });
    expect(await load()).toMatchObject({ canEdit: false, canShare: false });
    expect(await load()).toMatchObject({ canEdit: true, canShare: true });
    expect(await load()).toMatchObject({ canEdit: false, canShare: false, name: 'Launch brief' });
    expect(access).toHaveBeenCalledWith('POST');
  });

  it('never grants access to an ambiguous or stale search result when pressing Enter', async () => {
    const { input, adapter, onSaved, submit } = sharing();
    const sam = { id: 2, label: 'Sam Lee', email: 'sam@cedar.test' };
    const another = { id: 3, label: 'Sam Lee', email: 'sam@elm.test' };

    adapter.people
      .mockResolvedValueOnce([sam, another])
      .mockResolvedValueOnce([sam])
      .mockResolvedValueOnce([another]);

    fireEvent.change(input, { target: { value: 'sam' } });
    await screen.findByText(sam.email);

    expect(screen.getByText(another.email)).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(adapter.share).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'cedar' } });
    await waitFor(() => expect(screen.queryByText(another.email)).toBeNull());
    await screen.findByText(sam.email);
    fireEvent.change(input, { target: { value: 'elm' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(adapter.share).not.toHaveBeenCalled();

    await screen.findByText(another.email);
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith({ viewers: [another], editors: [], everyone: null }),
    );

    expect(adapter.share).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('keeps the searched address after a rejected grant and prevents adding the owner', async () => {
    const { input, adapter, onSaved } = sharing();
    const sam = { id: 2, label: 'Sam' };
    adapter.people.mockResolvedValue([{ id: 1, label: 'Casey' }, sam]);
    adapter.share.mockRejectedValueOnce(new Error('Could not share. Try again.'));

    fireEvent.change(input, { target: { value: 'team.test' } });
    const owner = await screen.findByRole('button', { name: /Casey Already added/ });

    expect(owner.hasAttribute('disabled')).toBe(true);

    const share = screen.getByRole('button', { name: 'Sam Share' });
    fireEvent.click(share);
    await screen.findByRole('alert');

    expect((input as HTMLInputElement).value).toBe('team.test');
    expect(onSaved).not.toHaveBeenCalled();

    fireEvent.click(share);

    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith({ viewers: [sam], editors: [], everyone: null }),
    );
  });
});
