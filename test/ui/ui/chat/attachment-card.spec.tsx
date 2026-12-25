import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  AttachmentCard,
  type AttachmentCardProps,
} from '../../../../packages/ui/src/chat/attachment-card';

const largeHint =
  'Large file (10.7 MB). In long chats, older files may be left out to keep requests small.';

function renderCard(props: Partial<AttachmentCardProps> = {}) {
  render(<AttachmentCard name="notes.md" state="ready" {...props} />);

  return screen.getByTestId('attachment-card');
}

function description(element: HTMLElement) {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');
}

describe('AttachmentCard', () => {
  it('names a ready file and offers only Remove', () => {
    const remove = vi.fn();
    const card = renderCard({ name: 'report.pdf', typeLabel: 'PDF', onRemove: remove });

    expect(card.getAttribute('data-state')).toBe('ready');
    expect(card.className).toBe('fb-attachment-card fb-attachment-card--ready');
    expect(screen.getByRole('group', { name: 'report.pdf, PDF, ready' })).toBe(card);
    expect(card.getAttribute('aria-describedby')).toBeNull();
    expect(within(card).getByText('PDF').className).toBe('fb-attachment-card__tag');
    expect(
      within(card)
        .getAllByRole('button')
        .map((button: HTMLElement) => button.getAttribute('aria-label')),
    ).toEqual(['Remove report.pdf']);
  });

  it('removes the file when Remove is pressed', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();

    renderCard({ onRemove: remove });

    await user.click(screen.getByRole('button', { name: 'Remove notes.md' }));

    expect(remove).toHaveBeenCalledOnce();
  });

  it('shows an image preview inside the card', () => {
    const card = renderCard({ name: 'photo.png', preview: <img src="blob:photo" alt="" /> });

    expect(card.querySelector('.fb-attachment-card__preview img')?.getAttribute('src')).toBe(
      'blob:photo',
    );
  });

  it('marks an uploading card busy and keeps its spinner label', () => {
    const card = renderCard({ state: 'uploading' });

    expect(card.getAttribute('aria-busy')).toBe('true');
    expect(card.className).toContain('fb-attachment-card--uploading');
    expect(screen.getByRole('group', { name: 'notes.md, uploading' })).toBe(card);
    expect(screen.getByRole('img', { name: 'Uploading notes.md' })).toBeTruthy();
  });

  it('shows a text card with a preview and its type label', () => {
    const card = renderCard({
      state: 'text',
      typeLabel: 'MD',
      text: '# Notes\nFirst line',
      onOpen: vi.fn(),
    });

    expect(card.className).toBe('fb-attachment-card fb-attachment-card--text');
    expect(screen.getByRole('group', { name: 'notes.md, MD, ready' })).toBe(card);
    expect(card.querySelector('.fb-attachment-card__snippet')?.textContent).toBe(
      '# Notes\nFirst line',
    );
    expect(screen.getByRole('button', { name: 'Open notes.md' })).toBeTruthy();
  });

  it('labels pasted text PASTED', () => {
    renderCard({ name: 'Pasted text', state: 'text', typeLabel: 'PASTED', text: 'Hello' });

    expect(screen.getByRole('group', { name: 'Pasted text, PASTED, ready' })).toBeTruthy();
    expect(screen.getByText('PASTED')).toBeTruthy();
  });

  it('previews only the start of a very long text', () => {
    const card = renderCard({ state: 'text', text: 'x'.repeat(2_000_000) });

    expect(card.querySelector('.fb-attachment-card__snippet')?.textContent).toHaveLength(500);
  });

  it.each([
    {
      state: 'refused' as const,
      reason: undefined,
      name: "report.zip, won't be sent",
      text: "Won't be sent. This file type isn't supported.",
    },
    {
      state: 'refused' as const,
      reason: "Claude Haiku can't read images.",
      name: "report.zip, won't be sent",
      text: "Won't be sent. Claude Haiku can't read images.",
    },
    {
      state: 'too-large' as const,
      reason: undefined,
      name: 'report.zip, too large to upload',
      text: 'Too large to upload. This file is larger than this app allows.',
    },
    {
      state: 'failed' as const,
      reason: undefined,
      name: 'report.zip, upload failed',
      text: 'Upload failed. Check your connection and try again.',
    },
    {
      state: 'failed' as const,
      reason: 'Storage is full.',
      name: 'report.zip, upload failed',
      text: 'Upload failed. Storage is full.',
    },
  ])('explains a $state card in words: $text', ({ state, reason, name, text }) => {
    const card = renderCard({ name: 'report.zip', state, reason });

    expect(card.className).toBe(`fb-attachment-card fb-attachment-card--${state}`);
    expect(screen.getByRole('group', { name })).toBe(card);
    expect(description(card)).toBe(text);
    expect(within(card).getByText('report.zip')).toBeTruthy();
  });

  it('offers Retry on a failed upload', async () => {
    const user = userEvent.setup();
    const retry = vi.fn();

    const card = renderCard({ state: 'failed', onRetry: retry, onRemove: vi.fn() });

    await user.click(screen.getByRole('button', { name: 'Retry uploading notes.md' }));

    expect(retry).toHaveBeenCalledOnce();
    expect(
      within(card)
        .getAllByRole('button')
        .map((button: HTMLElement) => button.getAttribute('aria-label')),
    ).toEqual(['Retry uploading notes.md', 'Remove notes.md']);
  });

  it.each(['too-large', 'refused'] as const)('offers no Retry on a %s card', (state) => {
    renderCard({ state, onRetry: vi.fn(), onRemove: vi.fn() });

    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove notes.md' })).toBeTruthy();
  });

  it('shows the large-file tag over 10 MB and describes it', () => {
    const card = renderCard({ state: 'text', text: 'big', size: 11_200_000 });

    expect(card.className).toBe(
      'fb-attachment-card fb-attachment-card--text fb-attachment-card--large',
    );
    expect(within(card).getByText('Large file').className).toBe('fb-attachment-card__hint');
    expect(description(card)).toBe(largeHint);
  });

  it('shows the large-file tag just over 10 MB', () => {
    renderCard({ size: 10 * 1024 * 1024 + 1 });

    expect(screen.getByText('Large file')).toBeTruthy();
  });

  it.each([9_000_000, 10 * 1024 * 1024])('shows no large-file tag at %i bytes', (size) => {
    const card = renderCard({ size });

    expect(screen.queryByText('Large file')).toBeNull();
    expect(card.className).not.toContain('fb-attachment-card--large');
  });

  it('shows no large-file tag on a card that won’t be sent', () => {
    const card = renderCard({ state: 'refused', size: 11_200_000 });

    expect(screen.queryByText('Large file')).toBeNull();
    expect(description(card)).toBe("Won't be sent. This file type isn't supported.");
  });

  it('shows the same large-file sentence in a tooltip', async () => {
    const user = userEvent.setup();

    renderCard({ size: 11_200_000 });

    await user.hover(screen.getByText('Large file'));

    expect((await screen.findByRole('tooltip', {}, { timeout: 2000 })).textContent).toBe(largeHint);
  });
});

describe('opening an attachment', () => {
  it('opens a text attachment with onOpen', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();

    renderCard({ state: 'text', typeLabel: 'JS', name: 'app.js', text: 'const a = 1;\n', onOpen });

    await user.click(screen.getByRole('button', { name: 'Open app.js' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('opens a file or image card with onOpen, but not while it uploads', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();

    const { rerender } = render(
      <AttachmentCard name="photo.png" state="ready" preview={<img alt="" />} onOpen={onOpen} />,
    );

    await user.click(screen.getByRole('button', { name: 'Open photo.png' }));

    expect(onOpen).toHaveBeenCalledTimes(1);

    rerender(
      <AttachmentCard
        name="photo.png"
        state="uploading"
        preview={<img alt="" />}
        onOpen={onOpen}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Open photo.png' })).toBeNull();
  });

  it("shows the text without an open button when there's nowhere to open it", () => {
    renderCard({ state: 'text', name: 'app.js', text: 'code' });

    expect(screen.queryByRole('button', { name: 'Open app.js' })).toBeNull();
    expect(screen.getByText('code')).toBeTruthy();
  });

  it('falls back to a clickable file tile when a text card has no text preview', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();

    const card = renderCard({
      name: 'report.docx',
      state: 'text',
      typeLabel: 'DOCX',
      text: '   ',
      onOpen,
    });

    expect(card.querySelector('.fb-attachment-card__snippet')).toBeNull();
    expect(within(card).getByText('report.docx')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Open report.docx' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('renders a download link fallback when href is provided without onOpen', () => {
    renderCard({
      name: 'report.pdf',
      state: 'ready',
      typeLabel: 'PDF',
      href: '/files/report.pdf',
      download: 'report.pdf',
    });

    const link = screen.getByRole('link', { name: 'report.pdf' });

    expect(link.getAttribute('href')).toBe('/files/report.pdf');
    expect(link.getAttribute('download')).toBe('report.pdf');
  });

  it('wraps image previews in a clipping frame and keeps Remove from stealing focus on mousedown', () => {
    const card = renderCard({
      name: 'photo.png',
      state: 'ready',
      preview: <img src="blob:photo" alt="photo.png" />,
      onOpen: vi.fn(),
      onRemove: vi.fn(),
    });

    expect(
      card.querySelector('.fb-attachment-card__preview .fb-attachment-card__frame img'),
    ).toBeTruthy();

    const remove = screen.getByRole('button', { name: 'Remove photo.png' });
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    remove.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('renders a quiet skeleton for loading and a quiet tile for unavailable without live alerts', () => {
    const { rerender } = render(<AttachmentCard name="report.pdf" state="loading" />);

    const loading = screen.getByRole('group', { name: 'report.pdf, loading' });

    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(loading.dataset.state).toBe('loading');
    expect(loading.querySelector('.fb-attachment-card__skeleton')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    rerender(<AttachmentCard name="report.pdf" state="unavailable" />);

    const unavailable = screen.getByRole('group', { name: 'report.pdf, unavailable' });

    expect(unavailable.dataset.state).toBe('unavailable');
    expect(unavailable.getAttribute('aria-busy')).toBeNull();
    expect(within(unavailable).getByText('report.pdf')).toBeTruthy();
    expect(within(unavailable).getByText('Unavailable')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(unavailable).queryByRole('button')).toBeNull();
  });
});
