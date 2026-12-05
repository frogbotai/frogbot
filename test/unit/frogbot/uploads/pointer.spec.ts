import type * as Payload from 'payload';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import {
  formatPointer,
  looksLikePointer,
  parsePointer,
} from '../../../../packages/frogbot/src/uploads/pointer.js';
import { readPointer } from '../../../../packages/frogbot/src/uploads/readPointer.js';

const { getFileByPath } = vi.hoisted(() => ({ getFileByPath: vi.fn() }));

vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof Payload>()),
  getFileByPath,
}));

function request({
  findByID,
  files = { slug: 'files' },
  chat = { enabled: true, assetsSlug: 'assets' },
}: {
  findByID: ReturnType<typeof vi.fn>;
  files?: { slug: string } | null;
  chat?: Record<string, unknown>;
}) {
  return {
    user: { id: 'user-1' },
    context: {},
    frogbot: {
      config: {
        chat,
        files,
        _internal: {
          payloadConfig: Promise.resolve({
            collections: [
              { slug: 'assets', upload: { staticDir: '/assets' } },
              { slug: 'files', upload: { staticDir: '/files' } },
            ],
          }),
        },
      },
      createRequest: vi.fn(),
      findByID,
    },
  } as unknown as FrogBotRequest;
}

describe('parsePointer', () => {
  it('parses asset and file pointers', () => {
    expect(parsePointer('asset:12')).toEqual({ role: 'asset', id: '12' });
    expect(parsePointer('file:7')).toEqual({ role: 'file', id: '7' });
    expect(parsePointer('file:6650f1c2a9e4b5d1f0c3e2a1')).toEqual({
      role: 'file',
      id: '6650f1c2a9e4b5d1f0c3e2a1',
    });
  });

  it.each([
    'asset:',
    'file:7 ',
    'files:7',
    'Asset:12',
    'asset:12:3',
    'asset:../etc',
    'asset:1 OR 1=1',
    'media:7',
    '7',
    '',
    `asset:${'1'.repeat(65)}`,
    7,
    null,
    { role: 'asset', id: '1' },
  ])('refuses %j', (value) => {
    expect(() => parsePointer(value)).toThrow('is not a file pointer');
  });

  it('tells a pointer from a bare ID, including a malformed pointer', () => {
    expect(looksLikePointer('asset:12')).toBe(true);
    expect(looksLikePointer('file:')).toBe(true);
    expect(looksLikePointer('12')).toBe(false);
    expect(looksLikePointer(12)).toBe(false);
  });

  it('treats a padded or capitalized pointer as a pointer, so it is refused, not read as a bare ID', () => {
    expect(looksLikePointer(' asset:12')).toBe(true);
    expect(looksLikePointer('Asset:12')).toBe(true);
    expect(looksLikePointer('FILE:7')).toBe(true);
  });

  it('formats a pointer', () => {
    expect(formatPointer({ role: 'asset', id: 12 })).toBe('asset:12');
  });

  it('refuses to format an ID that would not parse back', () => {
    expect(() => formatPointer({ role: 'asset', id: 'a b' })).toThrow('is not a file pointer');
  });
});

describe('readPointer', () => {
  beforeEach(() => {
    getFileByPath.mockReset();
  });

  it('reads an asset with the person’s access', async () => {
    const findByID = vi.fn().mockResolvedValue({
      id: 12,
      filename: 'report.pdf',
      mimeType: 'application/pdf',
    });

    getFileByPath.mockResolvedValue({ data: Buffer.from('%PDF') });

    const req = request({ findByID });
    const file = await readPointer({ req, pointer: 'asset:12' });

    expect(findByID).toHaveBeenCalledWith({
      collection: 'assets',
      id: '12',
      depth: 0,
      req,
      overrideAccess: false,
    });
    expect(getFileByPath).toHaveBeenCalledWith('/assets/report.pdf');
    expect(file).toMatchObject({
      collection: 'assets',
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      pointer: { role: 'asset', id: '12' },
    });
    expect(Buffer.from(file.data).toString()).toBe('%PDF');
  });

  it('refuses a file over maxBytes before reading it', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'big.pdf', filesize: 50 });
    const req = request({ findByID });

    await expect(readPointer({ req, pointer: 'asset:12', maxBytes: 10 })).rejects.toMatchObject({
      code: 'chat.file-too-large',
      message: "File 'asset:12' is larger than 10 bytes.",
    });
    expect(getFileByPath).not.toHaveBeenCalled();
  });

  it('returns a Buffer and a generic type for a file stored without one', async () => {
    const findByID = vi.fn().mockResolvedValue({ id: 12, filename: 'blob' });

    getFileByPath.mockResolvedValue({ data: Buffer.from('x') });

    const file = await readPointer({ req: request({ findByID }), pointer: 'asset:12' });

    expect(Buffer.isBuffer(file.data)).toBe(true);
    expect(file.mimeType).toBe('application/octet-stream');
  });

  it('reads a file pointer from the files collection', async () => {
    const findByID = vi
      .fn()
      .mockResolvedValue({ id: 7, filename: 'a.txt', mimeType: 'text/plain' });

    getFileByPath.mockResolvedValue({ data: Buffer.from('a') });

    await readPointer({ req: request({ findByID }), pointer: 'file:7' });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', id: '7' }),
    );
    expect(getFileByPath).toHaveBeenCalledWith('/files/a.txt');
  });

  it('refuses an asset the person can’t read', async () => {
    const findByID = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));

    await expect(readPointer({ req: request({ findByID }), pointer: 'asset:12' })).rejects.toThrow(
      "Access denied for file 'asset:12'.",
    );
    expect(getFileByPath).not.toHaveBeenCalled();
  });

  it('refuses an asset that is hidden from the person as not found', async () => {
    const findByID = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Not Found'), { status: 404 }));

    await expect(readPointer({ req: request({ findByID }), pointer: 'asset:12' })).rejects.toThrow(
      "File 'asset:12' not found.",
    );
  });

  it('refuses a file pointer when the app has no files collection', async () => {
    const findByID = vi.fn();

    await expect(
      readPointer({ req: request({ findByID, files: null }), pointer: 'file:7' }),
    ).rejects.toThrow('file: pointers need a files collection');
    expect(findByID).not.toHaveBeenCalled();
  });

  it('refuses an asset pointer when chat is off', async () => {
    const findByID = vi.fn();

    await expect(
      readPointer({ req: request({ findByID, chat: { enabled: false } }), pointer: 'asset:1' }),
    ).rejects.toThrow('Chat attachments need chat persistence.');
  });
});
