type PcmMessage = { bytes: ArrayBuffer; last: boolean };

const openSource = (stream: MediaStream, sampleRate: number) => {
  const context = new AudioContext({ sampleRate });

  try {
    return { context, source: context.createMediaStreamSource(stream) };
  } catch {
    void context.close();

    const fallback = new AudioContext();

    return { context: fallback, source: fallback.createMediaStreamSource(stream) };
  }
};

/**
 * Turns a microphone `MediaStream` into raw audio for a streaming speech service: mono 16-bit
 * little-endian PCM at `sampleRate`, in chunks of 100 ms. Ends when every audio track has ended,
 * including after `track.stop()`, or when the consumer stops iterating, and closes its
 * `AudioContext` either way.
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

  const update = () => {
    if (state === 'live' && tracks.every((track) => track.readyState === 'ended')) {
      state = 'flushing';
      flush();
    }

    wake();
  };

  const { context, source } = openSource(stream, sampleRate);

  try {
    await context.audioWorklet.addModule(new URL('./pcm-worklet.js', import.meta.url));

    const node = new AudioWorkletNode(context, 'frogbot-pcm', { processorOptions: { sampleRate } });

    node.port.onmessage = ({ data }: MessageEvent<PcmMessage>) => {
      if (data.bytes.byteLength > 0) queue.push(new Uint8Array(data.bytes));
      if (data.last) state = 'done';

      update();
    };

    flush = () => node.port.postMessage('flush');
    tracks.forEach((track) => track.addEventListener('ended', update));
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
    tracks.forEach((track) => track.removeEventListener('ended', update));
    source.disconnect();
    await context.close();
  }
}
