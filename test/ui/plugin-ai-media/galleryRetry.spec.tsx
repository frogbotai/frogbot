import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MediaCard } from '../../../packages/plugins/plugin-ai-media/src/client/MediaCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

describe('generate_image gallery', () => {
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
});
