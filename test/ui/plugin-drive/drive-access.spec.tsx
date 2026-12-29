import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DriveRequestError } from '../../../packages/plugins/plugin-drive/src/client/adapter.js';
import { DrivePage } from '../../../packages/plugins/plugin-drive/src/client/DrivePage.js';
import { DRAG_TYPE } from '../../../packages/plugins/plugin-drive/src/client/format.js';
import { entry, fakeAdapter } from './drive-fixture.js';

function openShared() {
  const items = [
    entry('folder', 1, 'Archive', { owner: 2, canEdit: false }),
    entry('artifact', 1, 'Brief', { owner: 2, canEdit: false, artifactKind: 'slides' }),
    entry('artifact', 2, 'Proposal', { owner: 2, canEdit: true, artifactKind: 'slides' }),
  ];

  const adapter = fakeAdapter({ 'view:shared': { items, breadcrumb: [], nextCursor: null } });

  render(<DrivePage adapter={adapter} />);

  return adapter;
}

describe('Drive item access', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/drive?view=shared');
  });

  it.each([403, 404])('gives a safe way back from an unavailable link (%i)', async (status) => {
    window.history.replaceState(null, '', '/admin/drive?view=shared&panel=artifact:8712');

    const adapter = fakeAdapter({ 'view:shared': { items: [], breadcrumb: [], nextCursor: null } });

    adapter.details.mockRejectedValue(new DriveRequestError(status, 'Private item title'));

    render(<DrivePage adapter={adapter} />);

    expect(await screen.findByText('Item unavailable')).toBeTruthy();
    expect(screen.queryByText('Private item title')).toBeNull();
    expect(screen.queryByText('8712')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Back to Drive' }));

    expect(screen.queryByText('Item unavailable')).toBeNull();
    expect(window.location.search).not.toContain('panel=');
  });

  it('also uses access learned on open from an adapter without browse permissions', async () => {
    const item = entry('artifact', 7, 'Campaign', { artifactKind: 'slides' });
    const adapter = fakeAdapter({
      'view:shared': { items: [item], breadcrumb: [], nextCursor: null },
    });

    adapter.details.mockResolvedValue({
      ...item,
      canEdit: false,
      sharing: { everyone: null, viewers: [], editors: [] },
      artifact: { kind: 'slides', revision: 1, updatedBy: 'agent', content: {} },
    });

    render(<DrivePage adapter={adapter} />);
    await userEvent.click(await screen.findByText('Campaign'));

    expect(await screen.findByText(/View only/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move to trash' })).toBeNull();
    expect(adapter.details).toHaveBeenCalledOnce();
  });

  it('keeps viewer actions available without offering edits or fetching every item', async () => {
    const adapter = openShared();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'More actions for Brief' }));
    const menu = within(await screen.findByRole('menu'));

    expect(menu.getByText('Open')).toBeTruthy();
    expect(menu.getByText('Add to Starred')).toBeTruthy();
    expect(menu.queryByText('Rename')).toBeNull();
    expect(menu.queryByText('Move to…')).toBeNull();
    expect(menu.queryByText('Move to trash')).toBeNull();
    expect(menu.queryByText('Share')).toBeNull();
    expect(adapter.details).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'More actions for Proposal' }));

    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Move to trash' })).toBeTruthy();
  });

  it('blocks viewer edits and mixed bulk moves via the toolbar, shortcuts and drag and drop', async () => {
    const adapter = openShared();
    const user = userEvent.setup();
    const viewer = await screen.findByRole('checkbox', { name: 'Select Brief' });
    const editor = screen.getByRole('checkbox', { name: 'Select Proposal' });
    const row = (checkbox: HTMLElement) => checkbox.closest('[role="row"]') as HTMLElement;

    await user.click(viewer);

    expect(screen.getByText(/View only/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move to…' })).toBeNull();
    expect(row(viewer).draggable).toBe(false);

    fireEvent.keyDown(row(viewer), { key: 'F2' });

    expect(screen.queryByLabelText('Rename Brief')).toBeNull();

    await user.click(editor);

    expect(screen.getByText(/2 selected/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move to trash' })).toBeNull();

    fireEvent.keyDown(row(editor), { key: 'Delete' });
    fireEvent.keyDown(row(editor), { key: 'Backspace', metaKey: true });

    expect(adapter.trash).not.toHaveBeenCalled();

    const dataTransfer = { setData: vi.fn(), types: [DRAG_TYPE] };
    fireEvent.dragStart(row(editor), { dataTransfer });

    expect(dataTransfer.setData).not.toHaveBeenCalled();

    await user.click(viewer);

    expect(screen.getByRole('button', { name: 'Move to…' })).toBeTruthy();

    fireEvent.dragStart(row(editor), { dataTransfer });

    expect(dataTransfer.setData).toHaveBeenCalledOnce();
    expect(adapter.details).not.toHaveBeenCalled();
  });
});
