import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Breadcrumb, Dropzone, UploadProgress } from '../../../../packages/ui/src/index';

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

describe('Breadcrumb', () => {
  it('keeps the first and last places and collapses the middle into a menu', async () => {
    const user = userEvent.setup();
    const picked = vi.fn();
    const items = ['My Drive', 'A', 'B', 'C', 'D'].map((label) => ({
      key: label,
      label,
      title: label,
      onSelect: () => picked(label),
    }));

    render(<Breadcrumb items={items} />);

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });

    expect(nav.textContent).toBe('My DriveCD');
    expect(screen.getByText('D').getAttribute('aria-current')).toBe('page');

    await user.click(screen.getByRole('button', { name: 'Show hidden folders' }));
    await user.click(await screen.findByRole('menuitem', { name: 'B' }));
    await user.click(screen.getByRole('button', { name: 'C' }));

    expect(picked.mock.calls).toEqual([['B'], ['C']]);
  });
});

describe('Dropzone', () => {
  it('takes files dragged in from outside, and ignores drags from inside the page', () => {
    const onFiles = vi.fn();
    const file = new File(['x'], 'a.txt');

    render(
      <Dropzone data-testid="zone" onFiles={onFiles}>
        <p>Folder</p>
      </Dropzone>,
    );

    const zone = screen.getByTestId('zone');

    fireEvent.dragEnter(zone, { dataTransfer: { types: ['text/plain'], files: [] } });

    expect(screen.queryByText('Drop files to upload')).toBeNull();

    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [file] } });

    expect(screen.getByText('Drop files to upload')).toBeTruthy();

    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [file] } });

    expect(onFiles).toHaveBeenCalledWith([file]);
    expect(screen.queryByText('Drop files to upload')).toBeNull();
  });
});

describe('UploadProgress', () => {
  it('shows each upload with its progress, and closes once none is running', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <UploadProgress
        onDismiss={onDismiss}
        uploads={[
          { key: '1', name: 'a.txt', loaded: 50, total: 100, status: 'uploading' },
          { key: '2', name: 'b.txt', loaded: 0, total: 10, status: 'failed', error: 'Too big' },
        ]}
      />,
    );

    expect(screen.getByText('Uploading 1 item')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'a.txt uploaded' }).getAttribute('aria-valuenow'),
    ).toBe('50');
    expect(screen.getByText('Too big')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close uploads' })).toBeNull();

    rerender(
      <UploadProgress
        onDismiss={onDismiss}
        uploads={[{ key: '1', name: 'a.txt', loaded: 100, total: 100, status: 'done' }]}
      />,
    );

    expect(screen.getByText('1 upload complete')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Close uploads' }));

    expect(onDismiss).toHaveBeenCalled();
  });
});
