import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AILiveTranscriptionError, createFrogBotSDK } from '@frogbotai/sdk';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed';
import {
  model,
  realtime,
  setBlockedModel,
  setTranscribeAllowed,
  usageSlug,
  usersSlug,
} from './config.js';
import { FakeRealtimeSocket } from './fakeRealtime.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const password = 'frogbot-int-password';
const sampleRate = 24_000;
const chunk = new Uint8Array(4800);

async function* audio(chunks = 3) {
  for (let index = 0; index < chunks; index++) yield await Promise.resolve(chunk);
}

describe('live transcription', () => {
  let booted: BootedFrogBot;
  const tokens: Record<string, string> = {};

  async function signIn(email: string) {
    await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email,
      password,
    });

    if (login.status !== 200) throw new Error(`Login failed with ${login.status}.`);

    tokens[email] = `JWT ${login.body.token}`;
  }

  function sdk(email = 'owner@frogbot.local') {
    return createFrogBotSDK({
      baseURL: `${booted.baseUrl}/api`,
      headers: { Authorization: tokens[email] },
    });
  }

  function open(body: unknown, email: string | null = 'owner@frogbot.local') {
    return fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(email && { Authorization: tokens[email] }),
      },
      body: JSON.stringify(body),
    });
  }

  async function usageRows() {
    return (await booted.frogbot.find({ collection: usageSlug, depth: 0, overrideAccess: true }))
      .docs;
  }

  beforeAll(async () => {
    vi.stubGlobal('WebSocket', FakeRealtimeSocket);
    booted = await bootFrogBot(dirname);

    await clearAndSeed(booted.frogbot, 'empty');
    await signIn('owner@frogbot.local');
    await signIn('other@frogbot.local');
  });

  beforeEach(async () => {
    realtime.mode = 'answer';
    realtime.audioBytes = 0;
    realtime.sessions = [];
    setTranscribeAllowed(true);
    setBlockedModel(undefined);
    await booted.frogbot.delete({ collection: usageSlug, where: {}, overrideAccess: true });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await booted?.shutdown();
  });

  it('says in the manifest that the model streams, with the language', async () => {
    const response = await fetch(`${booted.baseUrl}/api/frogbot`, {
      headers: { Authorization: tokens['owner@frogbot.local'] },
    });

    expect((await response.json()).ai.transcribe).toEqual({ model, stream: true, language: 'en' });
  });

  it('streams faded words, then the final words, and writes one usage row with seconds and cost', async () => {
    const updates = [];

    for await (const update of sdk().ai.streamTranscribe({
      model,
      audio: audio(),
      sampleRate,
      language: 'en',
    })) {
      updates.push(update);
    }

    expect(updates).toEqual([
      { text: 'Hello', final: false },
      { text: 'Hello there', final: true },
    ]);
    expect(realtime.audioBytes).toBe(3 * chunk.byteLength);
    expect(JSON.stringify(realtime.sessions[0])).toContain('"en"');

    const seconds = (3 * chunk.byteLength) / (2 * sampleRate);

    await vi.waitFor(async () => expect(await usageRows()).toHaveLength(1), { timeout: 5_000 });

    const [row] = await usageRows();

    expect(row).toMatchObject({ model, operation: 'transcriptions', audioSeconds: seconds });
    expect(row?.costUSD).toBeCloseTo((seconds / 60) * 0.017, 6);
  });

  it('sends a code, not the vendor message, when the vendor fails, and still writes a row', async () => {
    realtime.mode = 'fail';

    const response = await open({ model, sampleRate });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    let id: string | undefined;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += value;
      id ??= /"id":"([^"]+)"/.exec(text)?.[1];

      if (id && !text.includes('sent')) {
        text += 'sent';

        await fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live/${id}`, {
          method: 'POST',
          headers: { Authorization: tokens['owner@frogbot.local'] },
          body: chunk,
        });
      }
    }

    expect(text).toContain('event: error\ndata: {"code":"failed"}');
    expect(text).not.toContain('sk-secret');

    await vi.waitFor(async () => expect(await usageRows()).toHaveLength(1), { timeout: 5_000 });
  });

  it('reports no-speech when the vendor heard nothing', async () => {
    realtime.mode = 'silent';

    const updates = sdk().ai.streamTranscribe({ model, audio: audio(1), sampleRate });

    await expect(async () => {
      for await (const _ of updates) void _;
    }).rejects.toMatchObject({ code: 'no-speech' });
  });

  it('refuses a signed-out caller', async () => {
    const response = await open({ model, sampleRate }, null);

    expect(response.status).toBe(401);
  });

  it('refuses a caller that ai.access.transcribe refuses', async () => {
    setTranscribeAllowed(false);

    const response = await open({ model, sampleRate });

    expect(response.status).toBe(403);

    const updates = sdk().ai.streamTranscribe({ model, audio: audio(), sampleRate });

    await expect(async () => {
      for await (const _ of updates) void _;
    }).rejects.toEqual(expect.objectContaining({ code: 'not-allowed' }));
  });

  it('checks access against the model behind a router alias, as the file route does', async () => {
    setBlockedModel(model);

    const response = await open({ model: 'dictation', sampleRate });

    expect(response.status).toBe(403);
  });

  it('refuses a model that can only transcribe a clip, with a code that links its docs', async () => {
    const response = await open({ model: 'openai/gpt-4o-mini-transcribe', sampleRate });
    const body = await response.json();

    expect(response.status).toBe(422);
    expect(body.error).toMatchObject({ code: 'model_cannot_stream', param: 'model' });
    expect(body.error.message).toContain('https://docs.frogbot.ai/ai/overview#live-dictation');
  });

  it('refuses a bad sample rate', async () => {
    const response = await open({ model, sampleRate: 3 });

    expect(response.status).toBe(400);
  });

  it("refuses audio sent to another person's dictation", async () => {
    const response = await open({ model, sampleRate });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const { value } = await reader.read();
    const id = /"id":"([^"]+)"/.exec(value ?? '')![1];

    const stolen = await fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live/${id}`, {
      method: 'POST',
      headers: { Authorization: tokens['other@frogbot.local'] },
      body: chunk,
    });

    expect(stolen.status).toBe(404);

    await reader.cancel();
  });

  it('closes the vendor connection when the reply is dropped', async () => {
    const closed = realtime.closed;
    const response = await open({ model, sampleRate });
    const reader = response.body!.getReader();

    await reader.read();
    await reader.cancel();

    await vi.waitFor(() => expect(realtime.closed).toBeGreaterThan(closed), { timeout: 5_000 });
    await vi.waitFor(async () => expect(await usageRows()).toHaveLength(1), { timeout: 5_000 });
  });

  it('rejects AILiveTranscriptionError for the SDK', () => {
    expect(new AILiveTranscriptionError('failed').code).toBe('failed');
  });
});
