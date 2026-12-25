import { ToolActionsContext } from '@frogbotai/ui/chat/tools';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoCard } from '../../../packages/plugins/plugin-ai-media/src/client/VideoCard.js';

vi.mock('@frogbotai/ui/admin', () => ({
  toast: { error: vi.fn() },
  useConfig: () => ({ config: { serverURL: '', routes: { admin: '/admin', api: '/api' } } }),
}));

const part = {
  type: 'tool-generate_video',
  toolCallId: 'c1',
  state: 'output-available',
  input: { prompt: 'A frog' },
  output: { jobId: 'job-1', status: 'queued' },
};

beforeEach(() => void vi.useFakeTimers());

afterEach(() => void vi.useRealTimers());

async function showWith(status: number) {
  const fetch = vi.fn(() => Promise.resolve(new Response('{}', { status })));

  vi.stubGlobal('fetch', fetch);

  render(
    <ToolActionsContext value={{ ask: vi.fn() } as never}>
      <VideoCard part={part as never} />
    </ToolActionsContext>,
  );

  await act(() => vi.advanceTimersByTimeAsync(10_000));

  return fetch;
}

describe('generate_video card', () => {
  it.each([
    [401, 'Sign in again to see this video.'],
    [403, "This video isn't available to you."],
    [404, "This video isn't available to you."],
  ])('stops asking and says why when the job answers %i', async (status, reason) => {
    const fetch = await showWith(status);
    const frame = screen.getByRole('alert');

    expect(frame.textContent).toContain('Video unavailable');
    expect(frame.textContent).toContain(reason);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again after a server error', async () => {
    const fetch = await showWith(503);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch.mock.calls.length).toBeGreaterThan(1);
  });
});
