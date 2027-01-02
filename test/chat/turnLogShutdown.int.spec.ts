import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TURN_EVENT_TIMING } from 'frogbot/test';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { builderAgentSlug, modelPort } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('closing an app while a reply log waits to expire', () => {
  it('runs no cleanup against the closed database', async () => {
    const model = await startStubChatModel(modelPort);

    onTestFinished(async () => {
      TURN_EVENT_TIMING.graceMs = 30_000;
      await model.close();
    });

    const { frogbot, baseUrl, shutdown } = await bootFrogBot(dirname, 'chat-turn-log-shutdown');
    const logged = vi.spyOn(frogbot.logger, 'error');

    await clearAndSeed(frogbot, 'empty');
    TURN_EVENT_TIMING.graceMs = 1_000;
    model.respond({ text: 'Done.' });

    const sent = await fetch(`${baseUrl}/api/agents/${builderAgentSlug}`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Hello.' }),
    });

    expect(sent.status).toBe(200);

    await shutdown();
    // eslint-disable-next-line no-restricted-syntax -- proves no timer fires: a dropped one leaves no event to wait on
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    expect(logged).not.toHaveBeenCalledWith(
      expect.anything(),
      '[frogbot] Failed to expire a reply log.',
    );
  });
});
