import type { ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DriveRequestError } from '../../../packages/plugins/plugin-drive/src/client/adapter.js';
import { DrivePage } from '../../../packages/plugins/plugin-drive/src/client/DrivePage.js';
import { entry, fakeAdapter } from './drive-fixture.js';

function Editor({ content, readOnly, setContent }: ArtifactViewProps<string>) {
  return (
    <textarea
      aria-label="Draft"
      onChange={(event) => setContent(event.target.value)}
      readOnly={readOnly}
      value={String(content)}
    />
  );
}

function openDrive(canEdit = true, kind = 'document') {
  const items = ['Brief', 'Proposal', 'Outline'].map((name, i) =>
    entry('artifact', i + 1, name, { artifactKind: kind }),
  );

  const adapter = fakeAdapter({ 'folder:': { items, breadcrumb: [], nextCursor: null } });

  adapter.details.mockImplementation(({ id }) => {
    const row = items[Number(id) - 1];

    return Promise.resolve({
      ...row,
      canEdit,
      canShare: canEdit,
      sharing: { editors: [], viewers: [], everyone: null },
      artifact: {
        kind,
        content: row.name,
        revision: Number(id) * 10,
        updatedBy: 'person' as const,
      },
    });
  });

  render(<DrivePage adapter={adapter} artifactKinds={{ [kind]: Editor }} />);

  return adapter;
}

const grid = () => within(screen.getByRole('grid', { name: 'Files' }));
const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close' }));
const edit = (value: string) =>
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value } });

const draft = () => (screen.getByLabelText('Draft') as HTMLTextAreaElement).value;

function slowSave() {
  let finish: () => void = () => undefined;

  const request = new Promise<{ content: unknown; revision: number }>((resolve) => {
    finish = () => resolve({ content: 'First change', revision: 11 });
  });

  return { request, finish };
}

describe('Drive artifact edits', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/drive?panel=artifact:1');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('explains what recipients can see before granting access to a live deck', async () => {
    openDrive(true, 'slides');
    await screen.findByLabelText('Draft');

    await userEvent.click(screen.getByRole('tab', { name: 'Sharing' }));

    expect(screen.getByText(/speaker notes and skipped slides/)).toBeTruthy();
    expect(screen.getByLabelText('Find a person by email')).toBeTruthy();
  });

  it('previews read-only artifacts and ignores edits from legacy viewers', async () => {
    const adapter = openDrive(false);
    const editor = await screen.findByLabelText('Draft');

    expect(editor.hasAttribute('readonly')).toBe(true);
    expect(screen.getByRole('tab', { name: 'Preview' })).toBeTruthy();

    edit('Attempted change');

    expect(draft()).toBe('Brief');

    await userEvent.click(screen.getByRole('tab', { name: 'Sharing' }));
    await screen.findByText('People with access');

    expect(screen.queryByLabelText('Find a person by email')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'General access' })).toBeNull();

    close();

    expect(adapter.saveArtifact).not.toHaveBeenCalled();
  });

  it('flushes the latest edit before closing, even before the debounce ends', async () => {
    const adapter = openDrive();

    await screen.findByLabelText('Draft');
    edit('Almost done');
    edit('Done');
    close();

    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());

    expect(adapter.saveArtifact).toHaveBeenCalledTimes(1);
    expect(adapter.saveArtifact).toHaveBeenCalledWith('1', { content: 'Done', revision: 10 });
  });

  it('serializes changes, then opens the most recently requested item with its own revision', async () => {
    const adapter = openDrive();
    const first = slowSave();

    adapter.saveArtifact.mockReturnValueOnce(first.request);
    await screen.findByLabelText('Draft');
    await screen.findByText('Proposal');
    vi.useFakeTimers();

    edit('First change');
    await act(() => vi.advanceTimersByTimeAsync(1100));

    edit('Second change');
    await act(() => vi.advanceTimersByTimeAsync(1100));

    expect(adapter.saveArtifact).toHaveBeenCalledTimes(1);
    expect(draft()).toBe('Second change');
    expect(screen.queryByText('Saved')).toBeNull();

    fireEvent.click(grid().getByText('Proposal'));
    fireEvent.click(grid().getByText('Outline'));

    expect(draft()).toBe('Second change');

    await act(() => {
      first.finish();

      return first.request.then(() => undefined);
    });

    vi.useRealTimers();

    await waitFor(() => expect(draft()).toBe('Outline'));

    expect(adapter.saveArtifact).toHaveBeenNthCalledWith(2, '1', {
      content: 'Second change',
      revision: 11,
    });
    expect(adapter.details.mock.calls.map(([item]) => item.id)).toEqual(['1', '3']);

    edit('Revised outline');
    close();
    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());

    expect(adapter.saveArtifact).toHaveBeenLastCalledWith('3', {
      content: 'Revised outline',
      revision: 30,
    });
  });

  it('keeps unsaved changes after a failed close and retries with the same revision', async () => {
    const adapter = openDrive();

    adapter.saveArtifact.mockRejectedValueOnce(new Error('Network unavailable'));
    await screen.findByLabelText('Draft');

    edit('Still here');
    close();

    const retry = await screen.findByRole('button', { name: 'Retry' });

    expect(draft()).toBe('Still here');
    expect(screen.getByText('Not saved')).toBeTruthy();
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false);

    fireEvent.click(retry);
    await screen.findByText('Saved');

    expect(adapter.saveArtifact).toHaveBeenCalledTimes(2);
    expect(adapter.saveArtifact).toHaveBeenLastCalledWith('1', {
      content: 'Still here',
      revision: 10,
    });
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  });

  it('holds a conflicting draft for recovery until the person confirms discard', async () => {
    const adapter = openDrive();

    adapter.saveArtifact.mockRejectedValue(new DriveRequestError(409, 'Conflict'));
    await screen.findByLabelText('Draft');

    edit('My version');
    close();

    await screen.findByText(/newer version/);

    expect(draft()).toBe('My version');
    expect(screen.getByRole('button', { name: 'Download edits' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));

    expect(draft()).toBe('My version');

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard and close' }));

    await waitFor(() => expect(screen.queryByLabelText('Draft')).toBeNull());

    expect(adapter.saveArtifact).toHaveBeenCalledTimes(1);
  });
});
