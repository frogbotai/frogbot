import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { definePiece } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import {
  createPieceFile,
  filesCollectionSlug,
  findPieceFile,
  runPieceTool,
} from '../../../../packages/frogbot/src/pieces/files.js';
import type { ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

describe('filesCollectionSlug', () => {
  it('returns the files collection slug', () => {
    const req = {
      frogbot: { config: { files: { slug: 'media' } } },
    } as unknown as FrogBotRequest;

    expect(filesCollectionSlug(req, 'QR Code')).toBe('media');
  });

  it('throws the shared message naming the piece when no files collection exists', () => {
    const req = { frogbot: { config: {} } } as unknown as FrogBotRequest;

    expect(() => filesCollectionSlug(req, 'QR Code')).toThrow(
      '[frogbot] QR Code requires a files collection. Add an upload collection with `file: true`.',
    );
  });

  it('throws the shared message when the request has no config', () => {
    const req = { frogbot: {} } as unknown as FrogBotRequest;

    expect(() => filesCollectionSlug(req, 'QR Code')).toThrow(
      '[frogbot] QR Code requires a files collection. Add an upload collection with `file: true`.',
    );
  });

  it('throws the shared message for an upload collection named files without file: true', async () => {
    const config = await buildConfig({
      secret: 'test-secret',
      db: { defaultIDType: 'number', init: () => ({}) } as unknown as FrogBotConfig['db'],
      typescript: { autoGenerate: false },
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', upload: true, fields: [] },
      ],
    });

    const req = { frogbot: { config } } as unknown as FrogBotRequest;

    expect(() => filesCollectionSlug(req, 'QR Code')).toThrow(
      '[frogbot] QR Code requires a files collection. Add an upload collection with `file: true`.',
    );
  });
});

describe('piece files and pointers', () => {
  const chat = {
    enabled: true,
    chatsSlug: 'chats',
    messagesSlug: 'messages',
    assetsSlug: 'assets',
  };

  function pieceRequest({
    files,
    findByID = vi.fn(),
    create = vi.fn(),
  }: {
    files?: { slug: string };
    findByID?: ReturnType<typeof vi.fn>;
    create?: ReturnType<typeof vi.fn>;
  }) {
    return {
      user: { id: 'user-1' },
      context: {},
      frogbot: { config: { chat, ...(files ? { files } : {}) }, findByID, create },
    } as unknown as FrogBotRequest;
  }

  function toolCtx(req: FrogBotRequest, chatId?: number): ToolCtx {
    return { req, agent: { slug: 'support', runId: 'run-1', chatId }, overrideAccess: false };
  }

  const file = { data: Buffer.from('x'), mimetype: 'text/plain', name: 'out.txt', size: 1 };

  it('reads an asset pointer from the chat assets collection with the given access', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'a.pdf', url: '/a.pdf' });
    const req = pieceRequest({ files: { slug: 'files' }, findByID });

    const doc = await findPieceFile(req, 'PDF', {
      id: 'asset:12',
      depth: 0,
      req,
      overrideAccess: false,
    });

    expect(findByID).toHaveBeenCalledWith({
      id: '12',
      depth: 0,
      req,
      overrideAccess: false,
      collection: 'assets',
    });
    expect(doc).toEqual({ id: 'asset:12', filename: 'a.pdf', url: '/a.pdf' });
  });

  it('reads a file pointer and a bare ID from the files collection', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 7 });
    const req = pieceRequest({ files: { slug: 'media' }, findByID });

    await findPieceFile(req, 'PDF', { id: 'file:7', req, overrideAccess: false });
    await findPieceFile(req, 'PDF', { id: 7, req, overrideAccess: false });

    expect(findByID).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ collection: 'media', id: '7' }),
    );
    expect(findByID).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ collection: 'media', id: 7 }),
    );
  });

  it('refuses a malformed pointer instead of reading it as a bare ID', async () => {
    const findByID = vi.fn();
    const req = pieceRequest({ files: { slug: 'files' }, findByID });

    await expect(
      findPieceFile(req, 'PDF', { id: 'asset:../1', req, overrideAccess: false }),
    ).rejects.toThrow('is not a file pointer');
    expect(findByID).not.toHaveBeenCalled();
  });

  it('saves a piece output as a chat asset in a chat with no files collection', async () => {
    const create = vi.fn().mockResolvedValue({
      id: 31,
      filename: 'out.txt',
      mimeType: 'text/plain',
      filesize: 1,
      url: '/api/assets/file/out.txt',
    });

    const req = pieceRequest({ create });

    const doc = await runPieceTool(toolCtx(req, 5), async () => {
      expect(filesCollectionSlug(req, 'PDF')).toBe('assets');

      return createPieceFile(req, 'PDF', { req, overrideAccess: false, file });
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'assets', data: { chat: 5, owner: 'user-1' } }),
    );
    expect(doc).toMatchObject({ id: 'asset:31', filename: 'out.txt' });
  });

  it('keeps saving to the files collection inside a chat when one exists', async () => {
    const create = vi.fn().mockResolvedValue({ id: 8 });
    const req = pieceRequest({ files: { slug: 'files' }, create });

    const doc = await runPieceTool(toolCtx(req, 5), () =>
      createPieceFile(req, 'PDF', { req, overrideAccess: false, file }),
    );

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ collection: 'files' }));
    expect(doc).toEqual({ id: 8 });
  });

  it('keeps the files collection error outside a chat', async () => {
    const create = vi.fn();
    const req = pieceRequest({ create });
    const message =
      '[frogbot] PDF requires a files collection. Add an upload collection with `file: true`.';

    expect(() => filesCollectionSlug(req, 'PDF')).toThrow(message);
    await expect(createPieceFile(req, 'PDF', { req, overrideAccess: false, file })).rejects.toThrow(
      message,
    );
    await expect(
      runPieceTool(toolCtx(req), () =>
        createPieceFile(req, 'PDF', { req, overrideAccess: false, file }),
      ),
    ).rejects.toThrow(message);
    expect(create).not.toHaveBeenCalled();
  });

  it('runs a piece tool with its context so its output lands in the chat', async () => {
    const create = vi.fn().mockResolvedValue({
      id: 40,
      filename: 'out.txt',
      mimeType: 'text/plain',
      filesize: 1,
      url: '/u',
    });

    const req = pieceRequest({ create });
    const piece = definePiece({
      slug: 'maker',
      label: 'Maker',
      actions: [
        {
          slug: 'make',
          description: 'Makes a file',
          input: z.object({}),
          run: async ({ req: actionReq, overrideAccess }) => {
            const doc = await createPieceFile(actionReq, 'Maker', {
              req: actionReq,
              overrideAccess,
              file,
            });

            return { id: doc.id };
          },
        },
      ],
    });

    await expect(piece().make.execute({}, toolCtx(req, 9))).resolves.toEqual({ id: 'asset:40' });
  });
});
