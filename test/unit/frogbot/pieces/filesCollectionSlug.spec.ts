import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { definePiece } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import {
  createPieceFile,
  filesCollectionSlug,
  findPieceFile,
  pieceFileId,
  readPieceFile,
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

  function storageRequest(findByID: ReturnType<typeof vi.fn>, stored: Record<string, string>) {
    const handler = vi.fn((_req: unknown, { params }: { params: { filename: string } }) =>
      params.filename in stored ? new Response(stored[params.filename]) : undefined,
    );

    const req: Record<string, unknown> = {
      headers: new Headers(),
      user: { id: 'user-1' },
      context: {},
      frogbot: {
        config: {
          chat,
          _internal: {
            payloadConfig: Promise.resolve({
              collections: [{ slug: 'assets', upload: { handlers: [handler] } }],
            }),
          },
        },
        findByID,
        createRequest: () => Promise.resolve(req),
      },
    };

    return { req: req as unknown as FrogBotRequest, handler };
  }

  it('reads a pointer’s bytes from storage with the given access, without request credentials', async () => {
    const findByID = vi
      .fn()
      .mockResolvedValue({ id: 12, filename: 'a.txt', mimeType: 'text/plain', url: '/a.txt' });

    const { req, handler } = storageRequest(findByID, { 'a.txt': 'hello' });

    const file = await readPieceFile(req, 'PDF', { id: 'asset:12', req, overrideAccess: false });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'assets', id: '12', overrideAccess: false }),
    );
    expect(handler).toHaveBeenCalledWith(
      req,
      expect.objectContaining({ doc: expect.objectContaining({ id: 12, filename: 'a.txt' }) }),
    );
    expect(file).toMatchObject({ filename: 'a.txt', mimeType: 'text/plain' });
    expect(file.doc.id).toBe('asset:12');
    expect(file.data.toString()).toBe('hello');
  });

  it('names the requested file when its stored bytes are missing', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'gone.txt' });
    const { req } = storageRequest(findByID, {});

    await expect(
      readPieceFile(req, 'PDF', { id: 'asset:12', req, overrideAccess: false }),
    ).rejects.toThrow("File 'asset:12' is unavailable.");
  });

  it('refuses a trusted run outside a chat any asset pointer, since no person was checked', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 5, filename: 'private.pdf' });
    const find = vi.fn().mockResolvedValue({ docs: [{ id: 5, filename: 'private.pdf' }] });
    const req = pieceRequest({ files: { slug: 'files' }, findByID });
    Object.assign(req.frogbot, { find });

    await expect(
      findPieceFile(req, 'Gmail', { id: 'asset:5', req, overrideAccess: true }),
    ).rejects.toThrow(
      "File 'asset:5' is a chat attachment, and a run outside a chat (such as a schedule) can't read one.",
    );
    expect(findByID).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });

  it('limits a trusted run in a chat to that chat’s assets', async () => {
    const find = vi.fn().mockResolvedValue({ docs: [] });
    const req = pieceRequest({});
    Object.assign(req.frogbot, { find });

    await expect(
      runPieceTool(toolCtx(req, 3), () =>
        findPieceFile(req, 'Gmail', { id: 'asset:5', req, overrideAccess: true }),
      ),
    ).rejects.toThrow("File 'asset:5' not found in this chat.");
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'assets',
        where: { and: [{ id: { equals: '5' } }, { chat: { equals: 3 } }] },
      }),
    );
  });

  it('stops reading stored bytes when the turn is stopped', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'slow.txt' });
    const { req, handler } = storageRequest(findByID, {});
    const controller = new AbortController();

    handler.mockImplementation(() => new Response(new ReadableStream({ start() {} })));
    Object.assign(req, { signal: controller.signal });
    setTimeout(() => controller.abort(new Error('stopped')), 10);

    await expect(
      readPieceFile(req, 'PDF', { id: 'asset:12', req, overrideAccess: false }),
    ).rejects.toThrow('stopped');
  }, 2_000);

  it('refuses a file over maxBytes before reading its bytes', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'big.txt', filesize: 11 });
    const { req, handler } = storageRequest(findByID, { 'big.txt': 'hello world' });

    await expect(
      readPieceFile(req, 'Xero', { id: 'asset:12', req, overrideAccess: false, maxBytes: 10 }),
    ).rejects.toThrow("File 'asset:12' is larger than 10 bytes.");
    expect(handler).not.toHaveBeenCalled();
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

  it('reads with the positional request when the second req is left out', async () => {
    const findByID = vi
      .fn()
      .mockResolvedValue({ id: 12, filename: 'a.txt', mimeType: 'text/plain' });

    const { req } = storageRequest(findByID, { 'a.txt': 'mine' });

    const file = await readPieceFile(req, 'OCR', { id: 'asset:12', overrideAccess: false });

    expect(findByID).toHaveBeenCalledWith(expect.objectContaining({ req, overrideAccess: false }));
    expect(file.data.toString()).toBe('mine');
  });

  it('ignores a deprecated second req that differs from the first', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 7 });
    const req = pieceRequest({ files: { slug: 'files' }, findByID });
    const other = pieceRequest({});

    await findPieceFile(req, 'PDF', { id: 'file:7', req: other, overrideAccess: false });

    expect(findByID).toHaveBeenCalledWith(expect.objectContaining({ req }));
  });

  it('names the file in a failed read, forbidden or not found', async () => {
    const forbidden = Object.assign(new Error('You are not allowed to perform this action.'), {
      status: 403,
    });

    const missing = Object.assign(new Error('Not Found'), { status: 404 });
    const findByID = vi.fn().mockRejectedValueOnce(forbidden).mockRejectedValueOnce(missing);
    const req = pieceRequest({ files: { slug: 'files' }, findByID });

    await expect(
      findPieceFile(req, 'PDF', { id: 'asset:12', overrideAccess: false }),
    ).rejects.toMatchObject({
      code: 'chat.file-forbidden',
      message: "Access denied for file 'asset:12'.",
    });
    await expect(findPieceFile(req, 'PDF', { id: 7, overrideAccess: false })).rejects.toMatchObject(
      {
        code: 'chat.file-not-found',
        message: "File 'file:7' not found.",
      },
    );
  });

  it('returns the file pointer whatever form the input took', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 7, filename: 'a.txt' });
    const { req } = storageRequest(findByID, { 'a.txt': 'a' });

    Object.assign(req.frogbot.config, { files: { slug: 'assets' } });

    await expect(
      readPieceFile(req, 'PDF', { id: 7, overrideAccess: false }),
    ).resolves.toMatchObject({ pointer: 'file:7', mimeType: 'application/octet-stream' });
  });

  it('refuses a file over maxBytes after the read when its size is unknown', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'big.txt' });
    const { req } = storageRequest(findByID, { 'big.txt': 'hello world' });

    await expect(
      readPieceFile(req, 'Xero', { id: 'asset:12', overrideAccess: false, maxBytes: 10 }),
    ).rejects.toMatchObject({ code: 'chat.file-too-large' });
  });

  it('gives an action called from a custom tool the chat fallback when it passes ctx', async () => {
    const create = vi.fn().mockResolvedValue({
      id: 41,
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
            const doc = await createPieceFile(actionReq, 'Maker', { overrideAccess, file });

            return { id: doc.id };
          },
        },
      ],
    });

    const maker = piece();

    await expect(maker.make({ input: {}, req, ctx: toolCtx(req, 9) })).resolves.toEqual({
      id: 'asset:41',
    });
    await expect(maker.make({ input: {}, req })).rejects.toThrow(
      'Maker requires a files collection',
    );
  });

  it('tells the model a file input takes the pointer as shown', () => {
    expect(z.toJSONSchema(pieceFileId).description).toContain('asset:12');
  });
});
