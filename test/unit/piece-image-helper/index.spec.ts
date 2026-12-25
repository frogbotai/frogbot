import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const convertHeic = vi.hoisted(() => vi.fn());

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));
vi.mock('heic-convert', () => ({ default: convertHeic }));

import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createImageHelper } from '../../../packages/pieces/piece-image-helper/src/index.js';

const imageHelper = createImageHelper();
const uploads: Array<{ data: Buffer; name: string; mimetype: string; size: number }> = [];

let source: Buffer;

beforeEach(async () => {
  source = await sharp({ create: { width: 4, height: 2, channels: 4, background: 'red' } })
    .png()
    .toBuffer();

  uploads.length = 0;
  convertHeic.mockReset();
  convertHeic.mockImplementation(() => Promise.resolve(source));

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(null, { status: 403 }))),
  );
});

afterEach(() => vi.unstubAllGlobals());

const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) =>
  doc.id === 'source' ? new Response(new Uint8Array(source)) : undefined;

async function savedSize(index = 0) {
  const { width, height } = await sharp(uploads[index].data).metadata();

  return [width, height];
}

function request({ mimeType = 'image/png' } = {}) {
  const req: Record<string, unknown> = {
    headers: new Headers({ authorization: 'Bearer test' }),
    url: 'https://frogbot.test/workflows',
    frogbot: {
      config: {
        files: { slug: 'files' },
        _internal: {
          payloadConfig: Promise.resolve({
            serverURL: 'https://frogbot.test',
            collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
          }),
        },
      },
      findByID: vi.fn(() =>
        Promise.resolve({
          id: 'source',
          filename: 'source.png',
          mimeType,
          url: '/api/files/source.png',
        }),
      ),
      create: vi.fn(({ file }: { file: (typeof uploads)[number] }) => {
        uploads.push(file);

        return Promise.resolve({ id: `saved-${uploads.length}`, url: `/api/files/${file.name}` });
      }),
      createRequest: () => Promise.resolve(req),
    },
  };

  return req as never;
}

describe('image-helper definition', () => {
  it('registers every upstream action with semantic native names', () => {
    const definition = pieceFactoryDefinition(createImageHelper);

    expect(definition.actions.map((action) => action.slug)).toEqual([
      'imageToBase64',
      'getMetadata',
      'crop',
      'rotate',
      'resize',
      'compress',
      'convertFormat',
    ]);
  });
});

describe('image-helper execution', () => {
  it('converts an image to a data URL and supports a MIME override', async () => {
    const result = await imageHelper.imageToBase64({
      input: { image: 'source', mimeType: 'image/custom' },
      req: request(),
    });

    expect(result).toBe(`data:image/custom;base64,${source.toString('base64')}`);
  });

  it('reads real image metadata', async () => {
    const result = await imageHelper.getMetadata({
      input: { image: 'source' },
      req: request(),
    });

    expect(result).toMatchObject({
      'Image Width': { value: 4 },
      'Image Height': { value: 2 },
    });
  });

  it('crops an image and saves the resulting dimensions', async () => {
    const result = await imageHelper.crop({
      input: { image: 'source', left: 1, top: 0, width: 2, height: 1, resultFileName: 'crop' },
      req: request(),
    });

    expect(result).toEqual({
      id: 'saved-1',
      filename: 'crop.png',
      mimeType: 'image/png',
      size: uploads[0].data.length,
      url: '/api/files/crop.png',
    });
    await expect(savedSize()).resolves.toEqual([2, 1]);
  });

  it('edits a WebP image and keeps its format', async () => {
    source = await sharp(source).webp().toBuffer();

    const result = await imageHelper.crop({
      input: { image: 'source', left: 1, top: 0, width: 2, height: 1 },
      req: request({ mimeType: 'image/webp' }),
    });

    expect(result).toMatchObject({ filename: 'image.webp', mimeType: 'image/webp' });
    await expect(sharp(uploads[0].data).metadata()).resolves.toMatchObject({
      format: 'webp',
      width: 2,
      height: 1,
    });
  });

  it('refuses a crop outside the image', async () => {
    await expect(
      imageHelper.crop({
        input: { image: 'source', left: 3, top: 0, width: 4, height: 2 },
        req: request(),
      }),
    ).rejects.toThrow('bad extract area');

    expect(uploads).toEqual([]);
  });

  it('turns a photo upright before editing it', async () => {
    source = await sharp(source).withMetadata({ orientation: 6 }).jpeg().toBuffer();

    const result = await imageHelper.crop({
      input: { image: 'source', left: 0, top: 0, width: 2, height: 4 },
      req: request({ mimeType: 'image/jpeg' }),
    });

    expect(result.filename).toBe('image.jpg');
    await expect(savedSize()).resolves.toEqual([2, 4]);
  });

  it('makes a photo-like PNG much smaller', async () => {
    const noise = { type: 'gaussian', mean: 128, sigma: 30 } as const;
    const photo = { width: 64, height: 64, channels: 3, background: 'black', noise } as const;

    source = await sharp({ create: photo }).png().toBuffer();

    await imageHelper.compress({
      input: { image: 'source', format: 'png', quality: 60 },
      req: request(),
    });

    expect(uploads[0].data.length).toBeLessThan(source.length / 2);
  });

  it('rotates an image clockwise and saves it', async () => {
    const result = await imageHelper.rotate({
      input: { image: 'source', degrees: 90 },
      req: request(),
    });

    expect(result.filename).toBe('image.png');
    await expect(savedSize()).resolves.toEqual([2, 4]);
  });

  it('resizes an image with and without preserving aspect ratio', async () => {
    await imageHelper.resize({
      input: { image: 'source', width: 8, height: 8, maintainAspectRatio: true },
      req: request(),
    });

    await imageHelper.resize({
      input: { image: 'source', width: 8, height: 8, maintainAspectRatio: false },
      req: request(),
    });

    await expect(savedSize(0)).resolves.toEqual([8, 4]);
    await expect(savedSize(1)).resolves.toEqual([8, 8]);
  });

  it('compresses an image to the requested format', async () => {
    const compressed = await imageHelper.compress({
      input: { image: 'source', quality: 60, format: 'jpg', resultFileName: 'small' },
      req: request(),
    });

    expect(compressed).toMatchObject({ filename: 'small.jpg', mimeType: 'image/jpeg' });
    expect(uploads[0].data.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it.each([
    ['JPEG', 'jpg', 'image/jpeg'],
    ['PNG', 'png', 'image/png'],
    ['TIFF', 'tiff', 'image/tiff'],
  ] as const)('converts an image to %s', async (outputFormat, extension, mimeType) => {
    const result = await imageHelper.convertFormat({
      input: { image: 'source', outputFormat, resultFileName: 'converted' },
      req: request(),
    });

    expect(result).toMatchObject({
      sourceMimeType: 'image/png',
      file: { filename: `converted.${extension}`, mimeType },
    });
    await expect(sharp(uploads[0].data).metadata()).resolves.toMatchObject({
      format: outputFormat.toLowerCase(),
      width: 4,
      height: 2,
    });
  });

  it('converts an image to AVIF', async () => {
    const result = await imageHelper.convertFormat({
      input: { image: 'source', outputFormat: 'AVIF' },
      req: request(),
    });

    const metadata = await sharp(uploads[0].data).metadata();

    expect(result.file).toMatchObject({ filename: 'image.avif', mimeType: 'image/avif' });
    expect(metadata).toMatchObject({ format: 'heif', width: 4, height: 2 });
  });

  it('keeps transparency when it writes a TIFF', async () => {
    source = await sharp({ create: { width: 4, height: 2, channels: 4, background: '#f000' } })
      .png()
      .toBuffer();

    await imageHelper.convertFormat({
      input: { image: 'source', outputFormat: 'TIFF' },
      req: request(),
    });

    source = uploads[0].data;

    await imageHelper.rotate({
      input: { image: 'source', degrees: 90 },
      req: request({ mimeType: 'image/tiff' }),
    });

    for (const { data } of uploads) {
      await expect(sharp(data).metadata()).resolves.toMatchObject({
        format: 'tiff',
        hasAlpha: true,
      });
    }
  });

  it('edits a HEIC photo', async () => {
    const result = await imageHelper.rotate({
      input: { image: 'source', degrees: 90 },
      req: request({ mimeType: 'image/heic' }),
    });

    expect(convertHeic).toHaveBeenCalledWith({ buffer: source, format: 'PNG' });
    expect(result.filename).toBe('image.png');
  });

  it.each(['image/heic', 'image/heif'])('decodes %s before conversion', async (mimeType) => {
    const result = await imageHelper.convertFormat({
      input: { image: 'source', outputFormat: 'PNG' },
      req: request({ mimeType }),
    });

    expect(convertHeic).toHaveBeenCalledWith({ buffer: source, format: 'PNG' });
    expect(result).toMatchObject({
      sourceMimeType: mimeType,
      file: { filename: 'image.png', mimeType: 'image/png' },
    });
  });

  it('rejects corrupt image input without saving a file', async () => {
    source = Buffer.from('not an image');

    await expect(
      imageHelper.resize({
        input: { image: 'source', width: 8, height: 8, maintainAspectRatio: false },
        req: request(),
      }),
    ).rejects.toThrow();

    expect(uploads).toEqual([]);
  });

  it('requires the configured files collection', async () => {
    const req = request() as { frogbot: { config: { files?: unknown } } };
    delete req.frogbot.config.files;

    await expect(
      imageHelper.imageToBase64({ input: { image: 'source' }, req: req as never }),
    ).rejects.toThrow('requires a files collection');
  });
});
