import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AILiveTranscriptionError, createFrogBotSDK } from '@frogbotai/sdk';
import { UnsupportedFunctionalityError } from 'ai';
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
const chunkSeconds = chunk.byteLength / (2 * sampleRate);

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

  function post(id: string, body: BodyInit) {
    return fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live/${id}`, {
      method: 'POST',
      headers: { Authorization: tokens['owner@frogbot.local'] },
      body,
    });
  }

  function spoken() {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.close();
      },
    });
  }

  function slowPost(id: string) {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const response = fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live/${id}`, {
      method: 'POST',
      headers: { Authorization: tokens['owner@frogbot.local'] },
      body: readable,
      duplex: 'half',
    } as RequestInit);

    return {
      response,
      write: (bytes: Uint8Array) => writer.write(bytes),
      finish: async (bytes: Uint8Array) => {
        await writer.write(bytes);
        await writer.close();

        return response;
      },
    };
  }

  async function openSession() {
    const response = await open({ model, sampleRate });
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';

    while (!/"id":"([^"]+)"/.test(text)) {
      const { done, value } = await reader.read();
      if (done) throw new Error(`The reply ended before a session: ${text}`);
      text += value;
    }

    const readAll = async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return text;
        text += value;
      }
    };

    return { id: /"id":"([^"]+)"/.exec(text)![1], reader, readAll };
  }

  async function billedRow() {
    await vi.waitFor(async () => expect(await usageRows()).toHaveLength(1), { timeout: 5_000 });

    const [row] = await usageRows();

    expect(row?.audioSeconds).toBeCloseTo(chunkSeconds, 6);
    expect(row?.costUSD).toBeGreaterThan(0);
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
    await vi.waitFor(async () => expect(await usageRows()).toHaveLength(1), { timeout: 5_000 });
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

  it('bills the audio sent when the reply is dropped mid-dictation', async () => {
    const { id, reader } = await openSession();

    expect((await post(id, chunk)).status).toBe(204);

    await vi.waitFor(() => expect(realtime.audioBytes).toBe(chunk.byteLength));
    await reader.cancel();

    await billedRow();
  });

  it('bills the audio sent when the vendor fails mid-dictation', async () => {
    realtime.mode = 'fail';
    const { id, readAll } = await openSession();

    await post(id, chunk);

    expect(await readAll()).toContain('event: error');

    await billedRow();
  });

  it('ends a dictation idle for 10 s with an error code, and bills the audio sent', async () => {
    const closed = realtime.closed;
    const { id, readAll } = await openSession();

    await post(id, chunk);

    expect(await readAll()).toContain('event: error\ndata: {"code":"failed"}');
    expect(realtime.closed).toBeGreaterThan(closed);

    await billedRow();
  }, 20_000);

  it("rejects the Local API call for a model that can only transcribe a clip, with the AI SDK's error", async () => {
    await expect(
      booted.frogbot.streamTranscribe({
        model: 'openai/gpt-4o-mini-transcribe',
        audio: new ReadableStream({ start: (controller) => controller.close() }),
        inputAudioFormat: { type: 'audio/pcm', rate: sampleRate },
      }),
    ).rejects.toSatisfy(UnsupportedFunctionalityError.isInstance);
  });

  it("sends the config's language when a call names none, and the call's when it does", async () => {
    for (const language of [undefined, 'fr']) {
      const result = await booted.frogbot.streamTranscribe({
        model,
        audio: spoken(),
        inputAudioFormat: { type: 'audio/pcm', rate: sampleRate },
        ...(language && { language }),
      });

      await result.text;
    }

    expect(JSON.stringify(realtime.sessions[0])).toContain('"language":"en"');
    expect(JSON.stringify(realtime.sessions[1])).toContain('"language":"fr"');
  });

  it('refuses an oversized request before the whole body arrives', async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const response = fetch(`${booted.baseUrl}/api/v1/audio/transcriptions/live`, {
      method: 'POST',
      headers: { Authorization: tokens['owner@frogbot.local'] },
      body: readable,
      duplex: 'half',
    } as RequestInit);

    await writer.write(new Uint8Array(300 * 1024));

    expect((await response).status).toBe(413);
  }, 5_000);

  it('answers 403, not 422, to a refused caller asking for a clip-only model', async () => {
    setTranscribeAllowed(false);

    const response = await open({ model: 'openai/gpt-4o-mini-transcribe', sampleRate });

    expect(response.status).toBe(403);
  });

  it('splits audio that piled up past the route limit into bodies it accepts', async () => {
    const updates = [];

    for await (const update of sdk().ai.streamTranscribe({
      model,
      audio: audio(120),
      sampleRate,
    })) {
      updates.push(update);
    }

    expect(updates.at(-1)).toEqual({ text: 'Hello there', final: true });
    expect(realtime.audioBytes).toBe(120 * chunk.byteLength);
  });

  it('ends a dictation whose vendor never sends the last words', async () => {
    realtime.mode = 'stuck';
    const closed = realtime.closed;
    const { id, readAll } = await openSession();

    await post(id, chunk);

    expect((await post(`${id}/end`, '')).status).toBe(204);

    expect(await readAll()).toContain('event: error\ndata: {"code":"failed"}');
    expect(realtime.closed).toBeGreaterThan(closed);
  }, 20_000);

  it('ignores a chunk that finishes uploading after the vendor hung up', async () => {
    realtime.mode = 'fail';
    const { id, readAll } = await openSession();
    const upload = slowPost(id);

    await upload.write(chunk);

    expect((await post(id, new Uint8Array())).status).toBe(204);

    await post(id, chunk);

    expect(await readAll()).toContain('event: error');
    expect([204, 404]).toContain((await upload.finish(chunk)).status);
  });

  it('refuses an oversized chunk before the whole body arrives', async () => {
    const { id, reader } = await openSession();
    const upload = slowPost(id);

    await upload.write(new Uint8Array(300 * 1024));

    const response = await upload.response;

    expect(response.status).toBe(413);

    await reader.cancel();
  }, 5_000);
});
