import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { PayloadRequest, UploadConfig } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFrogBotError } from '../../../../packages/frogbot/src/errors/isFrogBotError.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import {
  isMissingFileHandler,
  missingFileHandler,
} from '../../../../packages/frogbot/src/uploads/missingFile.js';
import { storedFileReader } from '../../../../packages/frogbot/src/uploads/storedFile.js';

type Handler = ReturnType<typeof missingFileHandler>;

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'frogbot-missing-file-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

function call(handler: Handler, upload: Partial<UploadConfig>, filename: string) {
  const req = {
    payload: { collections: { media: { config: { upload } } } },
  } as unknown as PayloadRequest;

  return Promise.resolve(
    handler(req, {
      doc: undefined as never,
      headers: new Headers(),
      params: { collection: 'media', filename },
    }),
  );
}

describe('missingFileHandler', () => {
  it('throws upload.file-missing with the path for a missing file', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const handler = missingFileHandler('media');
    const staticDir = path.join(root, 'files/media');

    const error = await call(handler, { staticDir, handlers: [handler] }, 'old-1.txt').catch(
      (caught: unknown) => caught,
    );

    expect(isFrogBotError(error, 'upload.file-missing')).toBe(true);
    expect(error).toMatchObject({
      status: 404,
      message: "File 'old-1.txt' for collection 'media' isn't on disk at files/media/old-1.txt.",
    });
  });

  it('names an absolute path for a folder outside the working directory', async () => {
    const handler = missingFileHandler('media');

    await expect(call(handler, { staticDir: root, handlers: [handler] }, 'a.txt')).rejects.toThrow(
      path.join(root, 'a.txt'),
    );
  });

  it('falls through when the file is on disk', async () => {
    const handler = missingFileHandler('media');
    await writeFile(path.join(root, 'here.txt'), 'x');

    await expect(
      call(handler, { staticDir: root, handlers: [handler] }, 'here.txt'),
    ).resolves.toBeUndefined();
  });

  it('falls through for a path outside the folder, so Payload answers 400', async () => {
    const handler = missingFileHandler('media');

    await expect(
      call(handler, { staticDir: root, handlers: [handler] }, '../outside.txt'),
    ).resolves.toBeUndefined();
  });

  it('steps aside when local storage is off', async () => {
    const handler = missingFileHandler('media');

    await expect(
      call(handler, { staticDir: root, disableLocalStorage: true, handlers: [handler] }, 'a.txt'),
    ).resolves.toBeUndefined();
  });

  it('steps aside when an adapter handler comes after it', async () => {
    const handler = missingFileHandler('media');

    await expect(
      call(handler, { staticDir: root, handlers: [handler, vi.fn()] }, 'a.txt'),
    ).resolves.toBeUndefined();
  });

  it('is told apart from other handlers', () => {
    expect(isMissingFileHandler(missingFileHandler('media'))).toBe(true);
    expect(isMissingFileHandler(vi.fn())).toBe(false);
  });
});

describe('chat attachment reads', () => {
  const read = (filename: string) =>
    storedFileReader({
      req: {} as FrogBotRequest,
      collection: {
        slug: 'media',
        upload: { staticDir: root, handlers: [missingFileHandler('media')] },
      },
    })({ id: 1, filename });

  it('skip the missing-file handler and read from disk', async () => {
    await writeFile(path.join(root, 'here.txt'), 'x');

    expect(Buffer.from(await read('here.txt')).toString()).toBe('x');
  });

  it('keep chat.file-unavailable for a missing file', async () => {
    await expect(read('gone.txt')).rejects.toMatchObject({ code: 'chat.file-unavailable' });
  });
});
