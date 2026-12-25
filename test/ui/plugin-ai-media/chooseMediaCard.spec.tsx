import { SidePanelProvider } from '@frogbotai/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ChooseMediaCard } from '../../../packages/plugins/plugin-ai-media/src/client/ChooseMediaCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  toast: { error: vi.fn() },
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

function choosing(items: Record<string, unknown>[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ url: '/files/frog.png' })))),
  );

  const part = {
    type: 'tool-choose_media',
    toolCallId: 'c1',
    state: 'input-available',
    input: { question: 'Which frog?', items },
  };

  render(
    <SidePanelProvider param={false}>
      <ChooseMediaCard addToolOutput={vi.fn() as never} part={part as never} />
    </SidePanelProvider>,
  );
}

describe('choose_media card', () => {
  it('has no open button for a record the chat cannot open', () => {
    choosing([{ collection: 'media', id: 1, alt: 'A frog' }]);

    expect(screen.getByRole('button', { name: 'Use option 1' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Open option 1 beside the chat' })).toBeNull();
  });

  it('opens a file of the chat beside it', () => {
    choosing([{ collection: 'media', id: 1, alt: 'A frog', pointer: 'asset:12' }]);

    expect(screen.getByRole('button', { name: 'Open option 1 beside the chat' })).toBeDefined();
  });
});
