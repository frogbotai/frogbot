type PcmMessage = { bytes: ArrayBuffer; last: boolean };

type PcmContext = { context: AudioContext; users: number };

const TRACK_CHECK_MS = 100;
const FLUSH_TIMEOUT_MS = 500;

const workletUrl = () => new URL('./pcm-worklet.js', import.meta.url);
const contexts = new Map<number, Promise<PcmContext>>();

async function loadContext(options?: AudioContextOptions): Promise<PcmContext> {
  const context = new AudioContext(options);

  try {
    await context.audioWorklet.addModule(workletUrl());
    if (context.state === 'running') await context.suspend();
  } catch (error) {
    void context.close();
    throw error;
  }

  return { context, users: 0 };
}

function warmContext(sampleRate: number) {
  const ready = contexts.get(sampleRate) ?? loadContext({ sampleRate });

  contexts.set(sampleRate, ready);
  ready.catch(() => contexts.delete(sampleRate));

  return ready;
}

async function openSource(stream: MediaStream, sampleRate: number) {
  const shared = await warmContext(sampleRate);

  try {
    return { shared, source: shared.context.createMediaStreamSource(stream) };
  } catch {
    const fallback = await loadContext();
    let source: MediaStreamAudioSourceNode;

    try {
      source = fallback.context.createMediaStreamSource(stream);
    } catch (error) {
      void fallback.context.close();
      throw error;
    }

    contexts.set(sampleRate, Promise.resolve(fallback));
    if (shared.users === 0) void shared.context.close();

    return { shared: fallback, source };
  }
}

/**
 * Loads `pcmChunks`' audio worklet for `sampleRate` ahead of time, so the first dictation starts
 * capturing at once. `pcmChunks` keeps it loaded afterwards; calling this again does nothing.
 */
export function preparePcmChunks({ sampleRate }: { sampleRate: number }): Promise<void> {
  if (typeof AudioContext === 'undefined') return Promise.resolve();

  return warmContext(sampleRate).then(
    () => undefined,
    () => undefined,
  );
}

function capture(stream: MediaStream, sampleRate: number) {
  const tracks = stream.getAudioTracks();
  const queue: Uint8Array[] = [];
  let state = 'live' as 'live' | 'flushing' | 'done';
  let failure: unknown;
  let wake = () => {};

  let flush = () => {};

  let release = () => {};

  let flushedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const update = () => {
    if (state === 'live' && tracks.every((track) => track.readyState === 'ended')) {
      state = 'flushing';
      flushedAt = performance.now();
      flush();
    } else if (state === 'flushing' && performance.now() - flushedAt >= FLUSH_TIMEOUT_MS) {
      state = 'done';
    }

    if (state === 'done') release();
    wake();
  };

  const started = openSource(stream, sampleRate).then(({ shared, source }) => {
    const { context } = shared;
    const node = new AudioWorkletNode(context, 'frogbot-pcm', { processorOptions: { sampleRate } });

    shared.users += 1;

    release = () => {
      release = () => {};

      clearInterval(timer);
      tracks.forEach((track) => track.removeEventListener('ended', update));
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      shared.users -= 1;
      if (shared.users === 0) void context.suspend();
    };

    node.port.onmessage = ({ data }: MessageEvent<PcmMessage>) => {
      if (state === 'done') return;
      if (data.bytes.byteLength > 0) queue.push(new Uint8Array(data.bytes));
      if (data.last) state = 'done';

      update();
    };

    flush = () => node.port.postMessage('flush');
    tracks.forEach((track) => track.addEventListener('ended', update));
    timer = setInterval(update, TRACK_CHECK_MS);
    source.connect(node).connect(context.destination);
    void context.resume();
    update();
  });

  started.catch((error: unknown) => {
    failure = error;
    state = 'done';
    wake();
  });

  return {
    next: async () => {
      for (;;) {
        const chunk = queue.shift();

        if (chunk) return chunk;
        if (failure) throw failure instanceof Error ? failure : new Error(String(failure));
        if (state === 'done') return undefined;

        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    },
    stop: () => {
      state = 'done';
      queue.length = 0;

      void started.then(
        () => release(),
        () => undefined,
      );

      wake();
    },
  };
}

async function* read(run: ReturnType<typeof capture>) {
  try {
    for (;;) {
      const chunk = await run.next();

      if (!chunk) return;
      yield chunk;
    }
  } finally {
    run.stop();
  }
}

/**
 * Turns a microphone `MediaStream` into raw audio for a streaming speech service: mono 16-bit
 * little-endian PCM at `sampleRate`, in chunks of 100 ms. Capture starts when it's called, and
 * chunks wait until they're read, so audio spoken while a socket connects isn't lost. Ends when
 * every audio track has ended, including after `track.stop()`, or when the consumer stops
 * iterating. A context that produces no audio, such as a suspended one, ends it within about half
 * a second of the tracks stopping. The worklet stays loaded for the next call; see `preparePcmChunks`.
 */
export function pcmChunks(
  stream: MediaStream,
  { sampleRate }: { sampleRate: number },
): AsyncGenerator<Uint8Array, void, undefined> {
  const run = capture(stream, sampleRate);
  const chunks = read(run);
  const finish = chunks.return.bind(chunks);
  const fail = chunks.throw.bind(chunks);

  chunks.return = (value) => {
    run.stop();

    return finish(value);
  };

  chunks.throw = (error: unknown) => {
    run.stop();

    return fail(error);
  };

  return chunks;
}
