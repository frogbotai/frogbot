import { degrees, PDFDocument, PDFPage, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@frogbotai/gateway', () => ({ calculateModelCostUSD: vi.fn() }));
vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import { pieceInstanceTools } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createPdf } from '../../../packages/pieces/piece-pdf/src/index.js';

const actions = [
  'extractPdfText',
  'createPdfFromText',
  'createPdfFromImage',
  'countPdfPages',
  'extractPdfPages',
  'mergePdfFiles',
  'stampPdfText',
  'stampPdfImages',
] as const;

const files = new Map<string, { data: Buffer; filename: string; mimeType: string }>();

const findByID = vi.fn(({ id }: { id: string }) => {
  const file = files.get(id);

  if (!file) return Promise.reject(new Error(`Missing fixture ${id}`));

  return Promise.resolve({
    id,
    url: `/files/${id}`,
    filename: file.filename,
    mimeType: file.mimeType,
  });
});

const create = vi.fn(({ file }: { file: { data: Buffer; name: string; mimetype: string } }) => {
  const id = `output-${create.mock.calls.length}`;

  files.set(id, { data: file.data, filename: file.name, mimeType: file.mimetype });

  return Promise.resolve({ id, url: `/files/${id}` });
});

const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) => {
  const file = files.get(String(doc.id));

  return file ? new Response(new Uint8Array(file.data)) : undefined;
};

const req: Record<string, unknown> = {
  headers: new Headers({ authorization: 'Bearer test' }),
  signal: undefined,
  url: 'https://app.test/api',
  frogbot: {
    config: {
      files: { slug: 'files' },
      _internal: {
        payloadConfig: Promise.resolve({
          serverURL: 'https://app.test',
          collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
        }),
      },
    },
    findByID,
    create,
    createRequest: () => Promise.resolve(req),
    connections: { resolvePieceCredential: vi.fn() },
  },
};

async function pdf(pageCount = 1, text?: string) {
  const document = await PDFDocument.create();
  const font = text ? await document.embedFont(StandardFonts.Helvetica) : undefined;

  for (let index = 0; index < pageCount; index++) {
    const page = document.addPage();

    if (text && font) page.drawText(`${text} ${index + 1}`, { x: 20, y: 700, font });
  }

  return Buffer.from(await document.save());
}

beforeEach(async () => {
  vi.clearAllMocks();
  files.clear();

  files.set('one', {
    data: await pdf(1, 'hello'),
    filename: 'one.pdf',
    mimeType: 'application/pdf',
  });

  files.set('two', {
    data: await pdf(2),
    filename: 'two.pdf',
    mimeType: 'application/pdf',
  });

  files.set('image', {
    data: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
    filename: 'pixel.png',
    mimeType: 'image/png',
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(null, { status: 403 }))),
  );
});

afterEach(() => vi.restoreAllMocks());

describe('pdf', () => {
  it('registers every upstream action under semantic names', () => {
    const piece = createPdf();

    expect(pieceInstanceTools(piece)?.map(({ slug }) => slug)).toEqual(
      actions.map((action) => `pdf_${action}`),
    );
    expect(Object.keys(piece.triggers)).toEqual([]);
  });

  it('creates PDFs from text and images', async () => {
    const piece = createPdf();
    const text = await piece.createPdfFromText({
      input: { text: 'first\nsecond' },
      req: req as never,
    });

    const image = await piece.createPdfFromImage({ input: { image: 'image' }, req: req as never });

    expect(await PDFDocument.load(files.get(text.id as string)!.data)).toHaveProperty(
      'getPageCount',
    );
    expect((await PDFDocument.load(files.get(image.id as string)!.data)).getPageCount()).toBe(1);
    expect(image.filename).toBe('pixel.png.pdf');
  });

  it('counts, extracts text, merges, and rearranges pages', async () => {
    const piece = createPdf();

    await expect(piece.countPdfPages({ input: { file: 'two' }, req: req as never })).resolves.toBe(
      2,
    );
    await expect(
      piece.extractPdfText({ input: { file: 'one' }, req: req as never }),
    ).resolves.toContain('hello 1');

    const merged = await piece.mergePdfFiles({
      input: { files: ['one', 'two'], outputFileName: 'joined' },
      req: req as never,
    });

    const extracted = await piece.extractPdfPages({
      input: { file: 'two', pageRanges: [{ startPage: -1, endPage: -1 }] },
      req: req as never,
    });

    expect((await PDFDocument.load(files.get(merged.id as string)!.data)).getPageCount()).toBe(3);
    expect((await PDFDocument.load(files.get(extracted.id as string)!.data)).getPageCount()).toBe(
      1,
    );
  });

  it('stamps text and images while preserving a valid PDF', async () => {
    const piece = createPdf();
    const text = await piece.stampPdfText({
      input: {
        file: 'two',
        items: [
          {
            text: 'stamp',
            applyToAllPages: true,
            distanceFromLeft: 20,
            distanceFromTop: 20,
          },
        ],
      },
      req: req as never,
    });

    const image = await piece.stampPdfImages({
      input: {
        file: text.id,
        items: [{ image: 'image', distanceFromLeft: 20, distanceFromTop: 20, scale: 1 }],
      },
      req: req as never,
    });

    expect((await PDFDocument.load(files.get(image.id as string)!.data)).getPageCount()).toBe(2);
  });
});

describe('stamping a rotated page', () => {
  it.each([
    { angle: 0, turn: 0, text: { x: 20, y: 370 }, image: { x: 20, y: 320 } },
    { angle: 90, turn: 90, text: { x: 30, y: 20 }, image: { x: 80, y: 20 } },
    { angle: 180, turn: 180, text: { x: 180, y: 30 }, image: { x: 180, y: 80 } },
    { angle: 270, turn: -90, text: { x: 170, y: 380 }, image: { x: 120, y: 380 } },
    { angle: -90, turn: -90, text: { x: 170, y: 380 }, image: { x: 120, y: 380 } },
  ])(
    'draws from the corner a reader sees on a page turned $angle degrees',
    async ({ angle, turn, ...expected }) => {
      const document = await PDFDocument.create();

      document.addPage([200, 400]).setRotation(degrees(angle));

      files.set('turned', {
        data: Buffer.from(await document.save()),
        filename: 'turned.pdf',
        mimeType: 'application/pdf',
      });

      const drawText = vi.spyOn(PDFPage.prototype, 'drawText');
      const drawImage = vi.spyOn(PDFPage.prototype, 'drawImage');
      const piece = createPdf();
      const position = { distanceFromLeft: 20, distanceFromTop: 30 };

      await piece.stampPdfText({
        input: { file: 'turned', items: [{ ...position, text: 'stamp' }] },
        req: req as never,
      });

      await piece.stampPdfImages({
        input: { file: 'turned', items: [{ ...position, image: 'image', scale: 50 }] },
        req: req as never,
      });

      expect(drawText.mock.calls[0]?.[1]).toMatchObject({
        ...expected.text,
        rotate: degrees(turn),
      });
      expect(drawImage.mock.calls[0]?.[1]).toMatchObject({
        ...expected.image,
        width: 50,
        height: 50,
        rotate: degrees(turn),
      });
    },
  );
});

describe('pdf failures', () => {
  it('keeps the code of a file that was not found', async () => {
    findByID.mockRejectedValueOnce(Object.assign(new Error('Not Found'), { status: 404 }));

    await expect(
      createPdf().countPdfPages({ input: { file: 'gone' }, req: req as never }),
    ).rejects.toMatchObject({
      code: 'chat.file-not-found',
      message: "File 'file:gone' not found.",
    });
  });
});

describe('pdf files in a chat turn', () => {
  it('reads an asset pointer’s bytes from storage when the request carries no credentials', async () => {
    const handler = vi.fn((_req: unknown, { doc }: { doc: { id: string } }) => {
      const file = files.get(String(doc.id));

      return file ? new Response(new Uint8Array(file.data)) : undefined;
    });

    const turnReq: Record<string, unknown> = {
      headers: new Headers(),
      user: { id: 'user-1' },
      context: {},
      frogbot: {
        config: {
          chat: { enabled: true, assetsSlug: 'assets' },
          files: { slug: 'files' },
          _internal: {
            payloadConfig: Promise.resolve({
              serverURL: 'https://app.test',
              collections: [{ slug: 'assets', upload: { handlers: [handler] } }],
            }),
          },
        },
        findByID,
        createRequest: () => Promise.resolve(turnReq),
      },
    };

    await expect(
      createPdf().countPdfPages({ input: { file: 'asset:two' }, req: turnReq as never }),
    ).resolves.toBe(2);
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'assets', id: 'two' }),
    );
  });
});
