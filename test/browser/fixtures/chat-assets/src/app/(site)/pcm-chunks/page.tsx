'use client';

import { pcmChunks, preparePcmChunks } from '@frogbotai/ui/chat';
import { useEffect, useState } from 'react';

const MAX_CHUNKS = 30;

const record = async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const sizes: number[] = [];
  let peak = 0;

  for await (const chunk of pcmChunks(stream, { sampleRate: 16000 })) {
    const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);

    for (let i = 0; i < chunk.byteLength; i += 2) {
      peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
    }

    sizes.push(chunk.byteLength);

    if (peak > 0 || sizes.length === MAX_CHUNKS) {
      stream.getTracks().forEach((track) => track.stop());
    }
  }

  return { sizes, peak };
};

const recordTwice = async () => [await record(), await record()];

export default function PcmChunksPage() {
  const [result, setResult] = useState('');

  useEffect(() => {
    void preparePcmChunks({ sampleRate: 16000 });
  }, []);

  return (
    <main>
      <button
        type="button"
        onClick={() =>
          void recordTwice().then(
            (value) => setResult(JSON.stringify(value)),
            (error: Error) => setResult(JSON.stringify({ error: error.message })),
          )
        }
      >
        Record
      </button>
      <output>{result}</output>
    </main>
  );
}
