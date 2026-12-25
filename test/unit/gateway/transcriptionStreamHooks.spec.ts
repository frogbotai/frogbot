import {
  type Experimental_TranscriptionModelV4StreamPart as StreamPart,
  InvalidArgumentError,
  type TranscriptionModelV4,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';

import type { HookUsage } from '../../../packages/gateway/src/hooks.js';
import { withTranscriptionModelHooks } from '../../../packages/gateway/src/modelHooks.js';
import { calculateCostUSD } from '../../../packages/gateway/src/providers/catalog.js';

const format = { type: 'audio/pcm', rate: 16_000 };

function streamOf(parts: StreamPart[]) {
  return new ReadableStream<StreamPart>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);

      controller.close();
    },
  });
}

async function drain(stream: ReadableStream<unknown>) {
  const reader = stream.getReader();

  while (!(await reader.read()).done) continue;
}

function model(parts: () => ReadableStream<StreamPart>): TranscriptionModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'live',
    doGenerate: () => Promise.reject(new Error('unused')),
    doStream: async ({ audio }) => {
      await drain(audio);

      return { stream: parts() };
    },
  };
}

function hooked(inner: TranscriptionModelV4) {
  const events: { phase: string; usage?: HookUsage; error?: unknown }[] = [];
  const wrapped = withTranscriptionModelHooks(inner, {
    model: 'mock/live',
    operation: 'transcriptions',
    provider: 'mock',
    hooks: {
      beforeUpstream: [({ phase }) => void events.push({ phase })],
      afterUpstream: [({ phase, usage }) => void events.push({ phase, usage })],
      afterError: [({ phase, error }) => void events.push({ phase, error })],
    },
  }) as TranscriptionModelV4;

  return { events, wrapped };
}

function audio(bytes: number) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  });
}

describe('streamed transcription hooks', () => {
  it('write one afterUpstream with the seconds of audio sent when the stream finishes', async () => {
    const { events, wrapped } = hooked(
      model(() =>
        streamOf([
          { type: 'transcript-final', text: 'hi' },
          { type: 'finish', text: 'hi', segments: [] },
        ]),
      ),
    );

    const result = await wrapped.doStream!({ audio: audio(32_000), inputAudioFormat: format });
    await drain(result.stream);

    expect(events.map(({ phase }) => phase)).toEqual(['beforeUpstream', 'afterUpstream']);
    expect(events[1]?.usage).toMatchObject({ audioSeconds: 1, totalTokens: 0 });
  });

  it("prefer the vendor's reported duration", async () => {
    const { events, wrapped } = hooked(
      model(() => streamOf([{ type: 'finish', text: 'hi', segments: [], durationInSeconds: 3 }])),
    );

    const result = await wrapped.doStream!({ audio: audio(32_000), inputAudioFormat: format });
    await drain(result.stream);

    expect(events[1]?.usage?.audioSeconds).toBe(3);
  });

  it('report the audio sent, then one afterError, for an error part', async () => {
    const failure = new Error('vendor');
    const { events, wrapped } = hooked(model(() => streamOf([{ type: 'error', error: failure }])));

    const result = await wrapped.doStream!({ audio: audio(16_000), inputAudioFormat: format });
    await drain(result.stream);

    expect(events.map(({ phase }) => phase)).toEqual([
      'beforeUpstream',
      'afterUpstream',
      'afterError',
    ]);
    expect(events[1]?.usage?.audioSeconds).toBe(0.5);
    expect(events[2]?.error).toBe(failure);
  });

  it('report the audio sent, then one afterError, when the stream is cancelled', async () => {
    const { events, wrapped } = hooked(model(() => new ReadableStream<StreamPart>()));

    const result = await wrapped.doStream!({ audio: audio(16_000), inputAudioFormat: format });
    await result.stream.cancel(new Error('stopped'));

    expect(events.map(({ phase }) => phase)).toEqual([
      'beforeUpstream',
      'afterUpstream',
      'afterError',
    ]);
    expect(events[1]?.usage?.audioSeconds).toBe(0.5);
  });

  it('write only afterError when a stream fails before any audio was sent', async () => {
    const { events, wrapped } = hooked(
      model(() => streamOf([{ type: 'error', error: new Error('vendor') }])),
    );

    const result = await wrapped.doStream!({ audio: audio(0), inputAudioFormat: format });
    await drain(result.stream);

    expect(events.map(({ phase }) => phase)).toEqual(['beforeUpstream', 'afterError']);
  });

  it('count base64 chunks by their decoded bytes, padding left out', async () => {
    const { events, wrapped } = hooked(
      model(() => streamOf([{ type: 'finish', text: 'hi', segments: [] }])),
    );

    const pcm = Buffer.from([0x01, 0x02]).toString('base64');

    const result = await wrapped.doStream!({
      audio: new ReadableStream<string>({
        start(controller) {
          for (let index = 0; index < 1000; index++) controller.enqueue(pcm);

          controller.close();
        },
      }),
      inputAudioFormat: format,
    });

    await drain(result.stream);

    expect(events[1]?.usage?.audioSeconds).toBeCloseTo(2000 / (2 * 16_000), 6);
  });

  it('reject a clip-only Google model as the other providers do', async () => {
    const refusal = new InvalidArgumentError({
      argument: 'modelId',
      message: 'This model does not support streaming transcription.',
    });

    const { events, wrapped } = hooked({
      ...model(() => streamOf([])),
      doStream: () => Promise.reject(refusal),
    });

    await expect(
      wrapped.doStream!({ audio: audio(0), inputAudioFormat: format }),
    ).rejects.toSatisfy(UnsupportedFunctionalityError.isInstance);
    expect(events.map(({ phase }) => phase)).toEqual(['beforeUpstream', 'afterError']);
  });

  it('leave doStream unset on a model without one', () => {
    const { wrapped } = hooked({ ...model(() => streamOf([])), doStream: undefined });

    expect(wrapped.doStream).toBeUndefined();
  });

  it('price audio seconds by the minute', () => {
    expect(
      calculateCostUSD(
        { inputTokens: 0, outputTokens: 0, audioSeconds: 90 },
        { input: 0, output: 0, audio_minute: 0.02 },
      ),
    ).toBeCloseTo(0.03, 10);
  });
});
