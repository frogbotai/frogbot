import { ToolActionsContext } from '@frogbotai/ui/chat/tools';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MediaCard } from '../../../packages/plugins/plugin-ai-media/src/client/MediaCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  toast: { error: vi.fn() },
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

describe('generate_image card', () => {
  it('a failed main image does not mark the next selected image unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify({ url: `/files/${path.includes('/1?') ? 'broken' : 'good'}.png` }),
          ),
        ),
      ),
    );

    const part = {
      type: 'tool-generate_image',
      toolCallId: 'c1',
      state: 'output-available',
      input: { prompt: 'frogs', n: 2 },
      output: {
        files: [
          { id: 1, collection: 'media', filename: 'a.png', alt: 'A' },
          { id: 2, collection: 'media', filename: 'b.png', alt: 'B' },
        ],
      },
    };

    const { container } = render(<MediaCard part={part as never} />);

    await waitFor(() => expect(container.querySelector('.fb-media-card__main img')).not.toBeNull());

    for (let i = 0; i < 3; i++) {
      fireEvent.error(container.querySelector('.fb-media-card__main img')!);
    }

    expect(container.querySelector('.fb-media-card__main')!.textContent).toContain('Unavailable');

    fireEvent.click(screen.getByRole('button', { name: 'Show generated image 2' }));

    await waitFor(() => expect(container.querySelector('.fb-media-card__main img')).not.toBeNull());
  });

  it('tries a failed file lookup again instead of showing "Unavailable"', async () => {
    let first = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        if (first) {
          first = false;

          return Promise.resolve(new Response('busy', { status: 503 }));
        }

        return Promise.resolve(new Response(JSON.stringify({ url: '/files/frog.png' })));
      }),
    );

    const part = {
      type: 'tool-generate_image',
      toolCallId: 'c1',
      state: 'output-available',
      input: { prompt: 'A frog' },
      output: { files: [{ id: 1, collection: 'media', filename: 'frog.png', alt: 'A frog' }] },
    };

    const { container } = render(<MediaCard part={part as never} />);

    await waitFor(() => expect(container.querySelector('img')).not.toBeNull(), { timeout: 3000 });

    expect(container.textContent).not.toContain('Unavailable');
  });

  it('shows a failure in the image’s place, with the prompt under it', () => {
    const part = {
      type: 'tool-generate_image',
      toolCallId: 'c1',
      state: 'output-error',
      input: { prompt: 'A frog', aspectRatio: '16:9' },
      errorText: 'The image service is down.',
    };

    const { container } = render(<MediaCard part={part as never} />);
    const frame = screen.getByRole('alert');

    expect(frame.textContent).toContain('Image generation failed');
    expect(frame.textContent).toContain('The image service is down.');
    expect(container.querySelector('.fb-media-card__prompt')?.textContent).toBe('A frog');
    expect(container.querySelector('.fb-tool-card__subtitle')?.textContent).toBe('16:9');
  });

  it('attaches a chat file to edit with the type its record has', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ url: '/files/frog.avif', mimeType: 'image/avif' })),
        ),
      ),
    );

    const attachFiles = vi.fn(() => Promise.resolve(true));
    const part = {
      type: 'tool-generate_image',
      toolCallId: 'c1',
      state: 'output-available',
      input: { prompt: 'A frog' },
      output: {
        files: [
          {
            id: 12,
            collection: 'frogbot-chat-assets',
            pointer: 'asset:12',
            filename: 'frog.avif',
            alt: 'A frog',
          },
        ],
      },
    };

    render(
      <ToolActionsContext value={{ attachFiles } as never}>
        <MediaCard part={part as never} />
      </ToolActionsContext>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit A frog' }));

    await waitFor(() =>
      expect(attachFiles).toHaveBeenCalledWith([
        {
          reference: { id: 12, filename: 'frog.avif', mediaType: 'image/avif' },
          preview: '/files/frog.avif',
        },
      ]),
    );
  });

  it('attaches a collection file to edit with the type its record has', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string) =>
        Promise.resolve(
          path === '/files/frog.webp'
            ? new Response(new Uint8Array([1, 2, 3]))
            : new Response(JSON.stringify({ url: '/files/frog.webp', mimeType: 'image/webp' })),
        ),
      ),
    );

    const attachFiles = vi.fn((_files: File[]) => Promise.resolve(true));
    const part = {
      type: 'tool-generate_image',
      toolCallId: 'c1',
      state: 'output-available',
      input: { prompt: 'A frog' },
      output: { files: [{ id: 12, collection: 'media', filename: 'frog.webp', alt: 'A frog' }] },
    };

    render(
      <ToolActionsContext value={{ attachFiles } as never}>
        <MediaCard part={part as never} />
      </ToolActionsContext>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit A frog' }));

    await waitFor(() => expect(attachFiles).toHaveBeenCalled());

    expect(attachFiles.mock.calls[0]?.[0][0]).toMatchObject({
      name: 'frog.webp',
      type: 'image/webp',
      size: 3,
    });
  });
});
