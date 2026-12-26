import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { PayloadRequest, UploadConfig } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFrogBotError } from '../../../../packages/frogbot/src/errors/isFrogBotError.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import {
  isMissingFileHandler,
  missingFileHandler,
  warnMovedStaticDirs,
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
  it('throws upload.file-missing with the path and the move hint for a missing file', async () => {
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

  it('gives the move hint only for the default folder', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const handler = missingFileHandler('media');
    const hint = (staticDir: string) =>
      call(handler, { staticDir, handlers: [handler] }, 'a.txt').catch(
        (caught: { hint?: string }) => caught.hint,
      );

    expect(await hint('files/media')).toBe(
      "Move them (mv media files/media) or set upload.staticDir: 'media'.",
    );
    expect(await hint(path.join(root, 'elsewhere'))).toContain('upload.staticDir');
    expect(await hint(path.join(root, 'elsewhere'))).not.toContain('mv media');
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

describe('warnMovedStaticDirs', () => {
  const media = { slug: 'media', upload: { staticDir: 'files/media' } };

  async function warnings(collections = [media]) {
    const logger = { warn: vi.fn() };

    await warnMovedStaticDirs({ collections, logger, cwd: root });

    return logger.warn.mock.calls.map(([message]) => message);
  }

  async function put(file: string) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), 'x');
  }

  it('warns once when the old folder holds files and the new one is missing', async () => {
    await put('media/old-1.txt');
    await put('media/old-2.txt');

    expect(await warnings()).toEqual([
      "[frogbot] Upload collection 'media' now stores files in files/media (was media/). Move them (mv media files/media) or set upload.staticDir: 'media'.",
    ]);
  });

  it('warns when the new folder exists but is empty', async () => {
    await put('media/old-1.txt');
    await mkdir(path.join(root, 'files/media'), { recursive: true });

    expect(await warnings()).toHaveLength(1);
  });

  it('is silent when both folders are missing or empty', async () => {
    expect(await warnings()).toEqual([]);

    await mkdir(path.join(root, 'media'));

    expect(await warnings()).toEqual([]);
  });

  it.each(['.gitkeep', '.DS_Store'])(
    'is silent when the old folder holds only %s',
    async (name) => {
      await put(`media/${name}`);

      expect(await warnings()).toEqual([]);
    },
  );

  it('is silent when the new folder already holds files', async () => {
    await put('media/old-1.txt');
    await put('files/media/new-1.txt');

    expect(await warnings()).toEqual([]);
  });

  it("doesn't count other collections' new folders as old files of 'files'", async () => {
    await put('files/media/new-1.txt');

    expect(
      await warnings([
        { slug: 'files', upload: { staticDir: 'files/files' } },
        { slug: 'media', upload: { staticDir: 'files/media' } },
      ]),
    ).toEqual([]);
  });

  it("doesn't count another collection's own folder under files/ as old files of 'files'", async () => {
    await put('files/archive/doc.pdf');

    expect(
      await warnings([
        { slug: 'files', upload: { staticDir: 'files/files' } },
        { slug: 'docs', upload: { staticDir: './files/archive/' } },
      ]),
    ).toEqual([]);
  });

  it("gives 'files' a hint that doesn't move the folder into itself", async () => {
    await put('files/old-1.txt');

    expect(await warnings([{ slug: 'files', upload: { staticDir: 'files/files' } }])).toEqual([
      "[frogbot] Upload collection 'files' now stores files in files/files (was files/). Move the files in files/ into files/files, or set upload.staticDir: 'files'.",
    ]);
  });

  it('skips a set staticDir, local storage off, and collections without uploads', async () => {
    await put('media/old-1.txt');

    expect(
      await warnings([
        { slug: 'media', upload: { staticDir: 'media' } },
        { slug: 'media', upload: { staticDir: 'files/media', disableLocalStorage: true } },
        { slug: 'media', upload: false },
      ] as never),
    ).toEqual([]);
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
