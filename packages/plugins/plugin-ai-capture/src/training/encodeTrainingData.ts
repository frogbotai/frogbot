import { ReadableStream as NodeReadableStream } from 'node:stream/web';

import type { TrainingDataRecord } from './types.js';

const encoder = new TextEncoder();

async function* encodeRecords(
  records: AsyncIterable<TrainingDataRecord>,
): AsyncGenerator<Uint8Array> {
  for await (const record of records) {
    yield encoder.encode(`{"chat":${JSON.stringify(record.chat)},"messages":[`);

    for (let index = 0; index < record.messages.length; index += 1) {
      if (index > 0) yield encoder.encode(',');
      yield encoder.encode(JSON.stringify(record.messages[index]));
    }

    yield encoder.encode(']}\n');
  }
}

export function encodeTrainingData(
  records: AsyncIterable<TrainingDataRecord>,
): ReadableStream<Uint8Array> {
  return NodeReadableStream.from(encodeRecords(records)) as ReadableStream<Uint8Array>;
}
