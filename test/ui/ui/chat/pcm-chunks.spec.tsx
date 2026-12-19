import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import type * as PcmChunksModule from '../../../../packages/ui/src/chat/pcm-chunks';

type PcmMessage = { bytes: ArrayBuffer; last: boolean };

type PcmModule = typeof PcmChunksModule;

class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';

  stop() {
    this.readyState = 'ended';
  }
}

class FakeStream {
  constructor(private tracks: FakeTrack[]) {}

  getAudioTracks() {
    return this.tracks;
  }
}

class FakeNode {
  static instances: FakeNode[] = [];
  port = {
    postMessage: vi.fn(),
    onmessage: null as ((event: { data: PcmMessage }) => void) | null,
  };

  constructor(
    readonly context: FakeContext,
    readonly name: string,
    readonly options: AudioWorkletNodeOptions,
  ) {
    FakeNode.instances.push(this);
  }

  connect = vi.fn((target: unknown) => target);
  disconnect = vi.fn();

  send(message: PcmMessage) {
    this.port.onmessage?.({ data: message });
  }
}

class FakeContext {
  static instances: FakeContext[] = [];
  static refuseRate = false;
  static moduleError: Error | undefined;
  state: AudioContextState = 'running';
  audioWorklet = {
    addModule: vi.fn((_url: URL) =>
      FakeContext.moduleError ? Promise.reject(FakeContext.moduleError) : Promise.resolve(),
    ),
  };

  destination = {};
  sources: { connect: Mock<(node: FakeNode) => FakeNode>; disconnect: Mock<() => void> }[] = [];
  close = vi.fn(() => {
    this.state = 'closed';

    return Promise.resolve();
  });

  resume = vi.fn(() => {
    this.state = 'running';

    return Promise.resolve();
  });

  suspend = vi.fn(() => {
    this.state = 'suspended';

    return Promise.resolve();
  });

  constructor(readonly options?: AudioContextOptions) {
    FakeContext.instances.push(this);
  }

  createMediaStreamSource(stream: FakeStream) {
    if (stream.getAudioTracks().length === 0) throw new Error('InvalidStateError');
    if (FakeContext.refuseRate && this.options?.sampleRate) throw new Error('NotSupportedError');

    const source = { connect: vi.fn((node: FakeNode) => node), disconnect: vi.fn() };

    this.sources.push(source);

    return source;
  }
}

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

const nodeAt = async (index: number) => {
  await vi.waitFor(() => expect(FakeNode.instances.length).toBeGreaterThan(index));

  return FakeNode.instances[index];
};

const latestNode = () => nodeAt(0);

const end = async (chunks: AsyncGenerator<Uint8Array, void, undefined>, node: FakeNode) => {
  const next = chunks.next();

  node.send({ bytes: new ArrayBuffer(0), last: true });

  expect(await next).toEqual({ done: true, value: undefined });
};

let pcmChunks: PcmModule['pcmChunks'];
let preparePcmChunks: PcmModule['preparePcmChunks'];

beforeEach(async () => {
  FakeNode.instances = [];
  FakeContext.instances = [];
  FakeContext.refuseRate = false;
  FakeContext.moduleError = undefined;
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('MediaStream', FakeStream);
  vi.stubGlobal('MediaStreamTrack', FakeTrack);
  vi.resetModules();
  ({ pcmChunks, preparePcmChunks } = await import('../../../../packages/ui/src/chat/pcm-chunks'));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pcmChunks', () => {
  it('yields the worklet chunks, then flushes and ends once the tracks are stopped', async () => {
    const track = new MediaStreamTrack();
    const chunks = pcmChunks(new MediaStream([track]), { sampleRate: 16000 });
    const first = chunks.next();
    const node = await latestNode();
    const [context] = FakeContext.instances;
    const [source] = context.sources;

    expect(context.options).toEqual({ sampleRate: 16000 });
    expect(String(context.audioWorklet.addModule.mock.calls[0][0])).toMatch(/\/pcm-worklet\.js$/);
    expect(node.name).toBe('frogbot-pcm');
    expect(node.options.processorOptions).toEqual({ sampleRate: 16000 });
    expect(source.connect).toHaveBeenCalledWith(node);
    expect(node.connect).toHaveBeenCalledWith(context.destination);
    expect(context.state).toBe('running');

    node.send({ bytes: bytes(1, 2), last: false });

    expect(await first).toEqual({ done: false, value: new Uint8Array([1, 2]) });

    const second = chunks.next();

    track.stop();
    node.send({ bytes: bytes(3, 4), last: false });

    expect(await second).toEqual({ done: false, value: new Uint8Array([3, 4]) });
    expect(node.port.postMessage).toHaveBeenCalledWith('flush');
    expect(context.state).toBe('running');

    const tail = chunks.next();

    node.send({ bytes: bytes(5), last: true });

    expect(await tail).toEqual({ done: false, value: new Uint8Array([5]) });
    expect(await chunks.next()).toEqual({ done: true, value: undefined });
    expect(source.disconnect).toHaveBeenCalled();
    expect(node.disconnect).toHaveBeenCalled();
    expect(context.state).toBe('suspended');
    expect(context.close).not.toHaveBeenCalled();
  });

  it('reuses the suspended context and its loaded worklet on the next call', async () => {
    const first = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });

    await end(first, await nodeAt(0));

    const second = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const node = await nodeAt(1);
    const [context] = FakeContext.instances;

    expect(FakeContext.instances).toHaveLength(1);
    expect(node.context).toBe(context);
    expect(context.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(context.state).toBe('running');

    node.send({ bytes: bytes(9), last: false });

    expect(await second.next()).toEqual({ done: false, value: new Uint8Array([9]) });

    await end(second, node);

    expect(context.state).toBe('suspended');
    expect(context.close).not.toHaveBeenCalled();
  });

  it('starts capturing before the first read and keeps the chunks until they are read', async () => {
    const chunks = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const node = await latestNode();

    expect(FakeContext.instances[0].state).toBe('running');

    node.send({ bytes: bytes(1), last: false });
    node.send({ bytes: bytes(2), last: false });

    expect(await chunks.next()).toEqual({ done: false, value: new Uint8Array([1]) });
    expect(await chunks.next()).toEqual({ done: false, value: new Uint8Array([2]) });
  });

  it('flushes on the ended event when the source ends without new audio', async () => {
    const track = new MediaStreamTrack();
    const chunks = pcmChunks(new MediaStream([track]), { sampleRate: 16000 });
    const next = chunks.next();
    const node = await latestNode();

    track.stop();
    track.dispatchEvent(new Event('ended'));

    expect(node.port.postMessage).toHaveBeenCalledWith('flush');

    node.send({ bytes: new ArrayBuffer(0), last: true });

    expect(await next).toEqual({ done: true, value: undefined });
    expect(FakeContext.instances[0].state).toBe('suspended');
  });

  it('waits for every audio track to end', async () => {
    const tracks = [new MediaStreamTrack(), new MediaStreamTrack()];
    const chunks = pcmChunks(new MediaStream(tracks), { sampleRate: 16000 });
    const next = chunks.next();
    const node = await latestNode();

    tracks[0].stop();
    tracks[0].dispatchEvent(new Event('ended'));

    expect(node.port.postMessage).not.toHaveBeenCalled();

    tracks[1].stop();
    tracks[1].dispatchEvent(new Event('ended'));

    expect(node.port.postMessage).toHaveBeenCalledTimes(1);

    node.send({ bytes: new ArrayBuffer(0), last: true });

    expect(await next).toEqual({ done: true, value: undefined });
  });

  it('ends at once for a stream whose tracks have already ended', async () => {
    const track = new MediaStreamTrack();

    track.stop();

    const chunks = pcmChunks(new MediaStream([track]), { sampleRate: 16000 });
    const next = chunks.next();
    const node = await latestNode();

    expect(node.port.postMessage).toHaveBeenCalledWith('flush');

    node.send({ bytes: new ArrayBuffer(0), last: true });

    expect(await next).toEqual({ done: true, value: undefined });
  });

  it('releases its nodes and stops listening when the consumer stops early', async () => {
    const track = new MediaStreamTrack();
    const remove = vi.spyOn(track, 'removeEventListener');
    const received: Uint8Array[] = [];

    const consume = (async () => {
      for await (const chunk of pcmChunks(new MediaStream([track]), { sampleRate: 16000 })) {
        received.push(chunk);
        break;
      }
    })();

    const node = await latestNode();
    const [context] = FakeContext.instances;

    node.send({ bytes: bytes(7), last: false });
    await consume;

    expect(received).toEqual([new Uint8Array([7])]);
    expect(node.disconnect).toHaveBeenCalled();
    expect(context.sources[0].disconnect).toHaveBeenCalled();
    expect(context.state).toBe('suspended');
    expect(context.close).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('ended', expect.any(Function));
    expect(node.port.postMessage).not.toHaveBeenCalled();
  });

  it.each([
    [
      'returns',
      async (chunks: AsyncGenerator<Uint8Array, void, undefined>) =>
        expect(await chunks.return()).toEqual({ done: true, value: undefined }),
    ],
    [
      'throws',
      async (chunks: AsyncGenerator<Uint8Array, void, undefined>) =>
        expect(chunks.throw(new Error('cancelled'))).rejects.toThrow('cancelled'),
    ],
  ])('releases the capture when the consumer %s before reading', async (_, stop) => {
    const chunks = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });

    await stop(chunks);

    const node = await latestNode();

    await vi.waitFor(() => expect(node.disconnect).toHaveBeenCalled());

    expect(FakeContext.instances[0].state).toBe('suspended');
  });

  it('shares one context between concurrent captures and suspends it after the last ends', async () => {
    const first = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const second = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const firstNode = await nodeAt(0);
    const secondNode = await nodeAt(1);
    const [context] = FakeContext.instances;

    expect(FakeContext.instances).toHaveLength(1);
    expect(context.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(secondNode.context).toBe(context);

    await end(first, firstNode);

    expect(firstNode.disconnect).toHaveBeenCalled();
    expect(secondNode.disconnect).not.toHaveBeenCalled();
    expect(context.state).toBe('running');

    secondNode.send({ bytes: bytes(4), last: false });

    expect(await second.next()).toEqual({ done: false, value: new Uint8Array([4]) });

    await end(second, secondNode);

    expect(context.state).toBe('suspended');
    expect(context.close).not.toHaveBeenCalled();
  });

  it('rejects when the worklet module fails to load, closes that context and retries next time', async () => {
    FakeContext.moduleError = new Error('blocked');

    const failed = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });

    await expect(failed.next()).rejects.toThrow('blocked');
    expect(FakeContext.instances[0].close).toHaveBeenCalledTimes(1);

    FakeContext.moduleError = undefined;

    const chunks = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const node = await latestNode();

    expect(FakeContext.instances).toHaveLength(2);
    expect(node.context).toBe(FakeContext.instances[1]);

    await end(chunks, node);
  });

  it("falls back to the device's rate, caches that context and closes the refused one", async () => {
    FakeContext.refuseRate = true;

    const chunks = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const node = await nodeAt(0);
    const [refused, fallback] = FakeContext.instances;

    expect(refused.close).toHaveBeenCalledTimes(1);
    expect(fallback.options).toBeUndefined();
    expect(node.context).toBe(fallback);
    expect(node.options.processorOptions).toEqual({ sampleRate: 16000 });

    await end(chunks, node);

    expect(fallback.state).toBe('suspended');

    const again = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const next = await nodeAt(1);

    expect(FakeContext.instances).toHaveLength(2);
    expect(next.context).toBe(fallback);
    expect(fallback.audioWorklet.addModule).toHaveBeenCalledTimes(1);

    await end(again, next);
  });

  it('rejects a stream with no audio track without disturbing the cached context', async () => {
    const live = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const liveNode = await nodeAt(0);
    const [shared] = FakeContext.instances;

    const empty = pcmChunks(new MediaStream([]), { sampleRate: 16000 });

    await expect(empty.next()).rejects.toThrow('InvalidStateError');
    expect(FakeContext.instances).toHaveLength(2);
    expect(FakeContext.instances[1].close).toHaveBeenCalledTimes(1);
    expect(shared.close).not.toHaveBeenCalled();
    expect(shared.state).toBe('running');

    liveNode.send({ bytes: bytes(6), last: false });

    expect(await live.next()).toEqual({ done: false, value: new Uint8Array([6]) });

    await end(live, liveNode);

    const later = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const laterNode = await nodeAt(1);

    expect(laterNode.context).toBe(shared);

    await end(later, laterNode);
  });

  it('yields nothing after the last chunk, even if the worklet posts more before the consumer drains', async () => {
    const track = new MediaStreamTrack();
    const chunks = pcmChunks(new MediaStream([track]), { sampleRate: 16000 });
    const first = chunks.next();
    const node = await latestNode();

    node.send({ bytes: new ArrayBuffer(3200), last: false });
    track.stop();
    node.send({ bytes: new ArrayBuffer(3200), last: false });
    node.send({ bytes: new ArrayBuffer(640), last: true });
    node.send({ bytes: new ArrayBuffer(3200), last: false });

    const sizes = [(await first).value?.byteLength];

    for await (const chunk of { [Symbol.asyncIterator]: () => chunks }) {
      sizes.push(chunk.byteLength);
    }

    expect(sizes).toEqual([3200, 3200, 640]);
  });

  it('ends after track.stop() even when the context produces no audio', async () => {
    const track = new MediaStreamTrack();
    const chunks = pcmChunks(new MediaStream([track]), { sampleRate: 16000 });
    const next = chunks.next();
    const node = await latestNode();

    track.stop();

    const result = await Promise.race([
      next,
      new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 1000)),
    ]);

    expect(result).toEqual({ done: true, value: undefined });
    expect(node.disconnect).toHaveBeenCalled();
    expect(FakeContext.instances[0].state).toBe('suspended');
  });
});

describe('preparePcmChunks', () => {
  it('loads the worklet once, suspended, and pcmChunks reuses that context', async () => {
    await Promise.all([
      preparePcmChunks({ sampleRate: 16000 }),
      preparePcmChunks({ sampleRate: 16000 }),
    ]);

    await preparePcmChunks({ sampleRate: 16000 });

    const [context] = FakeContext.instances;

    expect(FakeContext.instances).toHaveLength(1);
    expect(context.options).toEqual({ sampleRate: 16000 });
    expect(context.audioWorklet.addModule).toHaveBeenCalledTimes(1);
    expect(context.state).toBe('suspended');

    const chunks = pcmChunks(new MediaStream([new MediaStreamTrack()]), { sampleRate: 16000 });
    const node = await latestNode();

    expect(FakeContext.instances).toHaveLength(1);
    expect(node.context).toBe(context);
    expect(context.state).toBe('running');

    await end(chunks, node);
  });

  it('keeps a context per sample rate', async () => {
    await preparePcmChunks({ sampleRate: 16000 });
    await preparePcmChunks({ sampleRate: 24000 });

    expect(FakeContext.instances.map((context) => context.options)).toEqual([
      { sampleRate: 16000 },
      { sampleRate: 24000 },
    ]);
  });

  it('resolves without loading when the worklet fails, so the next call retries', async () => {
    FakeContext.moduleError = new Error('blocked');

    await expect(preparePcmChunks({ sampleRate: 16000 })).resolves.toBeUndefined();
    expect(FakeContext.instances[0].close).toHaveBeenCalledTimes(1);

    FakeContext.moduleError = undefined;
    await preparePcmChunks({ sampleRate: 16000 });

    expect(FakeContext.instances).toHaveLength(2);
    expect(FakeContext.instances[1].close).not.toHaveBeenCalled();
  });

  it('does nothing without AudioContext', async () => {
    vi.stubGlobal('AudioContext', undefined);

    await expect(preparePcmChunks({ sampleRate: 16000 })).resolves.toBeUndefined();
    expect(FakeContext.instances).toHaveLength(0);
  });
});

type Processor = {
  port: {
    postMessage: Mock<(message: PcmMessage, transfer: Transferable[]) => void>;
    onmessage: () => void;
  };
  process: (inputs: Float32Array[][]) => boolean;
};

const loadProcessor = async (contextRate: number, sampleRate: number) => {
  let registered: { name: string; create: () => Processor } | undefined;

  vi.resetModules();
  vi.stubGlobal('sampleRate', contextRate);

  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = { postMessage: vi.fn(), onmessage: () => {} };
    },
  );

  vi.stubGlobal(
    'registerProcessor',
    (name: string, Type: new (options: AudioWorkletNodeOptions) => Processor) => {
      registered = { name, create: () => new Type({ processorOptions: { sampleRate } }) };
    },
  );

  const worklet: string = '../../../../packages/ui/src/chat/pcm-worklet.js';

  await import(/* @vite-ignore */ worklet);

  if (!registered) throw new Error('pcm-worklet.js registered no processor');

  return { name: registered.name, processor: registered.create() };
};

const samples = (message: PcmMessage) => {
  const view = new DataView(message.bytes);

  return Array.from({ length: view.byteLength / 2 }, (_, i) => view.getInt16(i * 2, true));
};

const posted = (processor: Processor) =>
  processor.port.postMessage.mock.calls.map(([message]) => message);

describe('pcm-worklet.js', () => {
  it('registers the processor pcmChunks creates', async () => {
    expect((await loadProcessor(16000, 16000)).name).toBe('frogbot-pcm');
  });

  it('posts 100 ms chunks of mono 16-bit little-endian samples', async () => {
    const { processor } = await loadProcessor(16000, 16000);
    const left = new Float32Array(1600).fill(0.5);
    const right = new Float32Array(1600).fill(0.5);

    left[0] = 1;
    right[0] = -1;
    left[1] = 2;
    right[1] = 2;
    left[2] = -1;
    right[2] = -1;

    expect(processor.process([[left, right]])).toBe(true);

    const [chunk] = posted(processor);

    expect(chunk.last).toBe(false);
    expect(chunk.bytes.byteLength).toBe(3200);
    expect(samples(chunk).slice(0, 4)).toEqual([0, 32767, -32768, 16384]);
    expect(Array.from(new Uint8Array(chunk.bytes, 6, 2))).toEqual([0x00, 0x40]);
    expect(processor.port.postMessage.mock.calls[0][1]).toEqual([chunk.bytes]);
  });

  it('downsamples the context rate to the requested rate', async () => {
    const { processor } = await loadProcessor(48000, 16000);
    const input = new Float32Array(4800);

    input.set([0.3, 0.6, 0.9]);
    processor.process([[input]]);

    const [chunk] = posted(processor);

    expect(samples(chunk)).toHaveLength(1600);
    expect(samples(chunk)[0]).toBe(Math.round(0.6 * 0x7fff));
    expect(samples(chunk)[1]).toBe(0);
  });

  it('upsamples when the context runs below the requested rate', async () => {
    const { processor } = await loadProcessor(44100, 48000);

    for (let i = 0; i < 441; i += 1) processor.process([[new Float32Array(100).fill(0.25)]]);

    processor.port.onmessage();

    const total = posted(processor).reduce((sum, message) => sum + samples(message).length, 0);

    expect(total).toBeGreaterThanOrEqual(47999);
    expect(total).toBeLessThanOrEqual(48000);
    expect(posted(processor).every((message) => samples(message).every((s) => s === 8192))).toBe(
      true,
    );
  });

  it('keeps time with silence when the input has no channels', async () => {
    const { processor } = await loadProcessor(16000, 16000);

    for (let i = 0; i < 13; i += 1) processor.process([[]]);

    expect(posted(processor)).toHaveLength(1);
    expect(samples(posted(processor)[0]).every((sample) => sample === 0)).toBe(true);
  });

  it('flushes what it holds on request, marked last', async () => {
    const { processor } = await loadProcessor(16000, 16000);

    processor.process([[new Float32Array(128).fill(-0.5)]]);
    processor.port.onmessage();
    processor.port.onmessage();

    const [tail, empty] = posted(processor);

    expect(tail.last).toBe(true);
    expect(samples(tail)).toEqual(new Array(128).fill(-16384));
    expect(empty).toEqual({ bytes: new ArrayBuffer(0), last: true });
  });

  it('stops posting audio once it has flushed', async () => {
    const { processor } = await loadProcessor(16000, 16000);

    processor.port.onmessage();

    expect(processor.process([[new Float32Array(1600).fill(0.5)]])).toBe(false);
    expect(posted(processor)).toHaveLength(1);
  });
});
