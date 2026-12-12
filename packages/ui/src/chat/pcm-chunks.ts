type PcmMessage = { bytes: ArrayBuffer; last: boolean };

const TRACK_CHECK_MS = 100;
const FLUSH_TIMEOUT_MS = 500;

const openSource = (stream: MediaStream, sampleRate: number) => {
  const context = new AudioContext({ sampleRate });

  try {
    return { context, source: context.createMediaStreamSource(stream) };
  } catch {
    void context.close();

    const fallback = new AudioContext();

    try {
      return { context: fallback, source: fallback.createMediaStreamSource(stream) };
    } catch (error) {
      void fallback.close();
      throw error;
    }
  }
};

/**
 * Turns a microphone `MediaStream` into raw audio for a streaming speech service: mono 16-bit
 * little-endian PCM at `sampleRate`, in chunks of 100 ms. Ends when every audio track has ended,
 * including after `track.stop()`, or when the consumer stops iterating, and closes its
 * `AudioContext` either way. A context that produces no audio, such as a suspended one, ends it
 * within about half a second of the tracks stopping.
 */
export async function* pcmChunks(
  stream: MediaStream,
  { sampleRate }: { sampleRate: number },
): AsyncGenerator<Uint8Array, void, undefined> {
  const tracks = stream.getAudioTracks();
  const queue: Uint8Array[] = [];
  let state = 'live' as 'live' | 'flushing' | 'done';
  let wake = () => {};

  let flush = () => {};

  let flushedAt = 0;

  const update = () => {
    if (state === 'live' && tracks.every((track) => track.readyState === 'ended')) {
      state = 'flushing';
      flushedAt = performance.now();
      flush();
    } else if (state === 'flushing' && performance.now() - flushedAt >= FLUSH_TIMEOUT_MS) {
      state = 'done';
    }

    wake();
  };

  const { context, source } = openSource(stream, sampleRate);
  let timer: ReturnType<typeof setInterval> | undefined;

  try {
    await context.audioWorklet.addModule(new URL('./pcm-worklet.js', import.meta.url));

    const node = new AudioWorkletNode(context, 'frogbot-pcm', { processorOptions: { sampleRate } });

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

    for (;;) {
      const chunk = queue.shift();

      if (chunk) {
        yield chunk;
        continue;
      }

      if (state === 'done') return;

      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  } finally {
    clearInterval(timer);
    tracks.forEach((track) => track.removeEventListener('ended', update));
    source.disconnect();
    await context.close();
  }
}
