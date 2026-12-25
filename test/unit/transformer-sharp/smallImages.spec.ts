import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import { createCopies } from '../../../packages/transformer-sharp/src/copies';
import { sharpTransformer } from '../../../packages/transformer-sharp/src/index';

type Transformer = ReturnType<typeof sharpTransformer>;

type RequestArgs = Parameters<NonNullable<Transformer['handleRequest']>>[0];

type RoutingArgs = Parameters<NonNullable<Transformer['canTransform']>>[0];

const AVATAR = 'width=128&height=128';

function photo({ height = 600, width = 800 } = {}): Promise<Buffer> {
  return sharp({
    create: {
      background: '#888',
      channels: 3,
      height,
      noise: { mean: 128, sigma: 40, type: 'gaussian' },
      width,
    },
  })
    .jpeg()
    .toBuffer();
}

const file = await photo();

function request({
  documentID = 7,
  headers,
  image = file,
  method = 'GET',
  mimeType = 'image/jpeg',
  query = AVATAR,
  updatedAt = '2026-12-25T10:00:00.000Z',
}: {
  documentID?: number | string;
  headers?: Record<string, string>;
  image?: Buffer;
  method?: string;
  mimeType?: string;
  query?: string;
  updatedAt?: string;
} = {}) {
  const stored = vi.fn(() =>
    Promise.resolve(
      new Response(new Uint8Array(image), {
        headers: { 'Content-Type': mimeType, ETag: '"from-storage"' },
      }),
    ),
  );

  const args = {
    collectionSlug: 'files',
    doc: { updatedAt },
    documentID,
    filename: 'photo.jpg',
    getOriginalFile: stored,
    getSourceFile: stored,
    mimeType,
    operation: 'request',
    originalDoc: { updatedAt },
    purpose: 'request-override',
    req: { headers: new Headers(headers), method, searchParams: new URLSearchParams(query) },
  };

  return { args: args as unknown as RequestArgs & RoutingArgs, stored };
}

async function send(options: Parameters<typeof request>[0] = {}, transformer = sharpTransformer()) {
  const { args, stored } = request(options);
  const { response } = await transformer.handleRequest!(args);
  const body = Buffer.from(await response!.arrayBuffer());

  return { body, response: response!, stored };
}

describe('sharpTransformer small images', () => {
  it('sends a photo as a 128 pixel square that the browser keeps and checks again', async () => {
    const { body, response } = await send();

    expect(await sharp(body).metadata()).toMatchObject({ format: 'jpeg', height: 128, width: 128 });
    expect(body.length).toBeLessThan(file.length / 20);
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('etag')).toMatch(/^"7-\d+"$/);
  });

  it('answers 304 without reading the file when the browser has this version', async () => {
    const etag = (await send()).response.headers.get('etag')!;

    for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const { body, response, stored } = await send({ headers: { 'if-none-match': header } });

      expect(response.status).toBe(304);
      expect(response.headers.get('etag')).toBe(etag);
      expect(body).toHaveLength(0);
      expect(stored).not.toHaveBeenCalled();
    }
  });

  it('resizes a photo once for everyone who looks at it', async () => {
    const transformer = sharpTransformer();
    const first = await send({}, transformer);
    const second = await send({}, transformer);
    const replaced = await send({ updatedAt: '2026-12-25T10:00:00.001Z' }, transformer);

    expect(first.stored).toHaveBeenCalledTimes(1);
    expect(second.stored).not.toHaveBeenCalled();
    expect(second.body).toEqual(first.body);
    expect([...second.response.headers]).toEqual([...first.response.headers]);
    expect(replaced.stored).toHaveBeenCalledTimes(1);
  });

  it('answers HEAD with the size, and still sends the photo after it', async () => {
    const transformer = sharpTransformer();
    const { args } = request({ method: 'HEAD' });
    const { response } = await transformer.handleRequest!(args);
    const { body } = await send({}, transformer);

    expect(response?.headers.get('content-length')).toBe(String(body.length));
    expect(body.length).toBeGreaterThan(0);
  });

  it('sends the new photo when the file was replaced under the same name', async () => {
    const etag = (await send()).response.headers.get('etag')!;

    const { response } = await send({
      headers: { 'if-none-match': etag },
      updatedAt: '2026-12-25T10:00:00.001Z',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).not.toBe(etag);
  });

  it('takes any text as a file id', async () => {
    const { response } = await send({ documentID: 'фото "1"' });

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toMatch(/^"[\w%-]+"$/);
  });

  it('keeps a photo smaller than the copy at its size', async () => {
    const { body } = await send({ image: await photo({ height: 40, width: 60 }) });

    expect(await sharp(body).metadata()).toMatchObject({ height: 40, width: 60 });
  });

  it('sends a GIF as it is, once, because making it small costs seconds of CPU', async () => {
    const image = await sharp(file).resize(300, 300).gif().toBuffer();
    const first = await send({ image, mimeType: 'image/gif' });
    const tag = first.response.headers.get('etag')!;
    const again = await send({ headers: { 'if-none-match': tag }, image, mimeType: 'image/gif' });

    expect(first.body).toEqual(image);
    expect(again.response.status).toBe(304);
  });

  it('sends the file as it is when sharp cannot read it', async () => {
    const image = Buffer.from('not really a jpeg');
    const { body, response } = await send({ image });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(body).toEqual(image);
  });

  it('does not let the browser keep an answer for a file that is missing', async () => {
    const { args } = request();
    const missing = () => Promise.resolve(new Response(null, { status: 404 }));

    const { response } = await sharpTransformer().handleRequest!({
      ...args,
      getOriginalFile: missing,
      getSourceFile: missing,
    });

    expect(response?.status).toBe(404);
    expect(response?.headers.get('etag')).toBeNull();
  });

  it('resizes only the two small sizes unless the app turns dynamic on', async () => {
    const takes = (query: string, options?: Parameters<typeof sharpTransformer>[0]) =>
      sharpTransformer(options).canTransform!(request({ query }).args);

    expect(await takes(AVATAR)).toBe(true);
    expect(await takes('')).toBe(false);
    expect(await takes('width=900')).toBe(false);
    expect(await takes('width=128&height=900')).toBe(false);
    expect(await takes('width=900', { dynamic: true })).toBe(true);
    expect(await takes(AVATAR, { dynamic: { collections: [] } })).toBe(true);
  });

  it("leaves the app's own dynamic sizes as Payload serves them", async () => {
    const { body, response } = await send(
      { query: 'width=300' },
      sharpTransformer({ dynamic: true }),
    );

    expect(await sharp(body).metadata()).toMatchObject({ height: 225, width: 300 });
    expect(response.headers.get('cache-control')).toBeNull();
  });

  it('still shows the photo when the app allows only smaller dynamic sizes', async () => {
    const { body, response } = await send(
      {},
      sharpTransformer({ dynamic: { maxHeight: 64, maxWidth: 64 } }),
    );

    expect(response.status).toBe(200);
    expect(body).toEqual(file);
  });
});

describe('createCopies', () => {
  const copy = (bytes: number) => ({ body: new ArrayBuffer(bytes), headers: new Headers() });

  const maker = (bytes: number) => vi.fn(() => Promise.resolve(copy(bytes)));

  it('drops the copy used longest ago when it is full', async () => {
    const find = createCopies(100);
    const again = maker(40);

    for (const key of ['a', 'b', 'a', 'c']) await find(key, maker(40));

    await find('a', again);

    expect(again).not.toHaveBeenCalled();

    await find('b', again);

    expect(again).toHaveBeenCalledTimes(1);
  });

  it('gives back a copy larger than its limit without keeping it', async () => {
    const find = createCopies(100);
    const huge = maker(101);
    const small = maker(100);

    expect(await find('huge', huge)).toBeDefined();

    await find('huge', huge);
    await find('small', small);
    await find('small', small);

    expect(huge).toHaveBeenCalledTimes(2);
    expect(small).toHaveBeenCalledTimes(1);
  });

  it('makes one copy for people who ask at the same time', async () => {
    const find = createCopies(100);
    const make = maker(40);
    const found = await Promise.all(Array.from({ length: 25 }, () => find('a', make)));

    expect(make).toHaveBeenCalledTimes(1);
    expect(new Set(found).size).toBe(1);
  });

  it('makes its own copy when the one it waited for failed', async () => {
    const find = createCopies(100);
    const failed = find('a', () => Promise.resolve(undefined));
    const own = find('a', maker(40));

    expect(await failed).toBeUndefined();
    expect(await own).toBeDefined();
  });
});
