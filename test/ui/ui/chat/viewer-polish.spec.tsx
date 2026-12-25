import { readFileSync } from 'node:fs';

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FilePart } from '../../../../packages/ui/src/chat/file-part';
import { coreFileViewers } from '../../../../packages/ui/src/chat/panel/core-viewers';
import CodeViewer from '../../../../packages/ui/src/chat/panel/viewers/code';
import ImageViewer from '../../../../packages/ui/src/chat/panel/viewers/image';
import MarkdownViewer from '../../../../packages/ui/src/chat/panel/viewers/markdown';
import { ViewerLoading } from '../../../../packages/ui/src/chat/panel/viewers/notice';
import { formatBytes } from '../../../../packages/ui/src/lib/format-bytes';

const MIB = 1024 * 1024;

const image = {
  blob: new Blob(['x']),
  mediaType: 'image/png',
  name: 'photo.png',
  url: 'blob:p',
};

describe('viewer polish', () => {
  afterEach(() => vi.useRealTimers());

  it('toggles an image between fitting the panel and its actual size', () => {
    const { container } = render(<ImageViewer caps={{}} file={image} />);
    const toggle = screen.getByRole('button', { name: 'Show photo.png at actual size' });

    fireEvent.click(toggle);

    expect(container.querySelector('.fb-file-view__image--actual')).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);

    expect(container.querySelector('.fb-file-view__image--actual')).toBeNull();
  });

  it("switches an image's size from its toolbar, and shows its pixel size once loaded", () => {
    const { container } = render(<ImageViewer caps={{}} file={image} />);
    const fit = screen.getByRole('button', { name: 'Fit' });
    const actual = screen.getByRole('button', { name: 'Actual size' });

    expect(fit.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('img')?.hasAttribute('data-loading')).toBe(true);

    fireEvent.click(actual);

    expect(actual.getAttribute('aria-pressed')).toBe('true');
    expect(fit.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.fb-file-view__image--actual')).toBeTruthy();

    const img = container.querySelector('img')!;

    Object.defineProperty(img, 'naturalWidth', { value: 2400 });
    Object.defineProperty(img, 'naturalHeight', { value: 1600 });
    fireEvent.load(img);

    expect(screen.getByText('2,400 × 1,600')).toBeTruthy();
    expect(img.hasAttribute('data-loading')).toBe(false);
    expect(container.querySelector('.fb-file-view__image-loading')).toBeNull();
    expect(img.style.width).toBe('2400px');
    expect(img.style.height).toBe('1600px');

    fireEvent.click(fit);

    expect(container.querySelector('.fb-file-view__image--actual')).toBeNull();
    expect(img.style.width).toBe('');
  });

  it("doesn't let the panel's width shrink an image shown at actual size", () => {
    const css = readFileSync('packages/ui/src/chat/panel/chat-panel.css', 'utf8');
    const rule = (selector: string) =>
      css.match(new RegExp(`${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';

    expect(rule('.fb-file-view__image--actual img')).toMatch(/flex: none;/);
    expect(rule('.fb-file-view__image--actual img')).toMatch(/max-width: none;/);
    expect(rule('.fb-file-view__image--actual .fb-file-view__zoom')).toMatch(/flex: none;/);
    expect(rule('.fb-file-view__image--actual .fb-file-view__zoom')).toMatch(/margin: auto;/);
  });

  it("says an image can't be shown, with a download, when it fails to load", () => {
    const { container } = render(<ImageViewer caps={{}} file={image} />);

    fireEvent.error(container.querySelector('img')!);

    expect(screen.getByText("This image can't be shown. Download it to open it.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('shows a quiet loading line only after 150 ms', async () => {
    vi.useFakeTimers();

    render(<ViewerLoading label="Opening PDF…" />);

    expect(screen.getByRole('status').textContent).toBe('');

    await act(() => vi.advanceTimersByTimeAsync(150));

    expect(screen.getByRole('status').textContent).toBe('Opening PDF…');
  });

  it('caps text and markdown at 2 MB, PDFs at 40 MB, and tables at 10,000 rows of 25 MB', () => {
    const caps = (mime: string) =>
      coreFileViewers.find((viewer) => [viewer.mime].flat().includes(mime))?.caps;

    expect(caps('application/pdf')).toEqual({ bytes: 40 * MIB });
    expect(caps('text/markdown')).toEqual({ bytes: 2 * MIB });
    expect(caps('text/csv')).toEqual({ bytes: 25 * MIB, columns: 200, rows: 10_000 });
    expect(caps('text/*')).toEqual({ bytes: 2 * MIB });
  });

  it('says how much of a long text file it shows, and offers the rest as a download', async () => {
    const text = 'a'.repeat(3 * 1024);
    const file = {
      blob: new Blob([text]),
      mediaType: 'text/plain',
      name: 'log.txt',
      url: 'blob:l',
    };

    render(<CodeViewer caps={{ bytes: 2 * 1024 }} file={file} />);

    expect(await screen.findByText('Showing the first 2 KB of 3 KB.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('says above a big code file that highlighting is off', async () => {
    const text = 'x'.repeat(150_000);
    const file = { blob: new Blob([text]), mediaType: 'text/plain', name: 'big.ts', url: 'blob:b' };
    const { container } = render(<CodeViewer caps={{ bytes: 2 * MIB }} file={file} />);
    const note = await screen.findByText('Highlighting is off for files over 100 KB.');

    await waitFor(() => expect(container.querySelector('code')).toBeTruthy());

    expect(
      note.compareDocumentPosition(container.querySelector('code')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('cuts long markdown at its cap and says so', async () => {
    const file = {
      blob: new Blob(['# Title\n\n', 'b'.repeat(4 * 1024)]),
      mediaType: 'text/markdown',
      name: 'notes.md',
      url: 'blob:n',
    };

    render(<MarkdownViewer caps={{ bytes: 1024 }} file={file} />);

    expect(await screen.findByText('Showing the first 1 KB of 4 KB.')).toBeTruthy();
  });

  it('writes byte counts the way people read them', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(1)).toBe('1 byte');
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2 * MIB)).toBe('2 MB');
    expect(formatBytes(41.6 * MIB)).toBe('41.6 MB');
    expect(formatBytes(2.5 * MIB)).toBe('2.5 MB');
  });

  it('names a sent file it opens, with its type tag', () => {
    const onOpen = vi.fn();

    render(
      <FilePart
        onOpen={onOpen}
        part={{ type: 'file', mediaType: 'application/pdf', filename: 'report.pdf', url: 'blob:r' }}
      />,
    );

    const button = screen.getByRole('button', { name: 'Open report.pdf' });

    expect(button.textContent).toContain('PDF');

    fireEvent.click(button);

    expect(onOpen).toHaveBeenCalled();
  });
});
