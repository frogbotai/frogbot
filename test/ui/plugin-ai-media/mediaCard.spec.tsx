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

    expect(container.querySelector('.fb-media-card__main')!.textContent).toContain(
      'Image unavailable',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show generated image 2' }));

    await waitFor(() => expect(container.querySelector('.fb-media-card__main img')).not.toBeNull());
  });

  it('tries a failed file lookup again instead of showing "Image unavailable"', async () => {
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

    expect(container.textContent).not.toContain('Image unavailable');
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
});
