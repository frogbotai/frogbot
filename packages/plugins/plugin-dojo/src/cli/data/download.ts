import { lstat, open, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';

import { ShareError } from '../error.js';

export async function download(response: Response, path: string): Promise<number> {
  const file = await open(path, 'wx', 0o600).catch((error: Error) => {
    throw new ShareError(`Couldn't create ${path}: ${error.message}`);
  });

  try {
    await pipeline(
      Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
      file.createWriteStream(),
    );
  } catch (error) {
    await rm(path, { force: true });

    throw new ShareError(`The data download stopped: ${(error as Error).message}`);
  }

  return (await lstat(path)).size;
}
