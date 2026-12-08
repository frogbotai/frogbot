import { describe, expect, it } from 'vitest';

import { detachedRequest } from '../../../../../packages/frogbot/src/chat/turn/detachedRequest.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

describe('detachedRequest', () => {
  it("replaces only the signal, keeping the request's headers, body and writes", async () => {
    const http = new AbortController();
    const turn = new AbortController();
    const request = new Request('http://localhost/api/agents/builder', {
      method: 'POST',
      headers: { 'x-test': 'yes' },
      body: '{"prompt":"Hi"}',
      signal: http.signal,
    });

    const req = Object.assign(request, { context: {} }) as unknown as FrogBotRequest;
    const detached = detachedRequest(req, turn.signal);

    http.abort();

    expect(detached.signal).toBe(turn.signal);
    expect(detached.signal?.aborted).toBe(false);
    expect(detached.headers.get('x-test')).toBe('yes');
    await expect(detached.json?.()).resolves.toEqual({ prompt: 'Hi' });

    detached.transactionID = 'tx-1';

    expect(req.transactionID).toBe('tx-1');
  });
});
