import { once } from 'node:events';
import { createServer } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { toAISDKTools } from '../../../packages/frogbot/src/agents/tools.js';
import {
  cutIndex,
  MAX_PART_JSON_BYTES,
  pagePart,
  withoutDataImages,
} from '../../../packages/pieces/piece-http/src/actions/pagePart.js';
import { createHttp } from '../../../packages/pieces/piece-http/src/index.js';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

const http = createHttp({ allowPrivateNetwork: true });
const servers: ReturnType<typeof createServer>[] = [];

afterEach(() =>
  Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  ),
);

async function listen(server: ReturnType<typeof createServer>): Promise<string> {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture address.');

  return `http://127.0.0.1:${address.port}/`;
}

function serve(body: string | Buffer, contentType = 'text/plain; charset=utf-8') {
  return listen(
    createServer((_req, res) => {
      res.writeHead(200, { 'content-type': contentType });
      res.end(body);
    }),
  );
}

function fetchPage(input: { url: string; maxCharacters?: number; offset?: number }) {
  return http.fetchPage({ input, req: {} as never });
}

function readAll(text: string, maxCharacters: number): string[] {
  const parts: string[] = [];
  let offset: number | undefined = 0;

  while (offset !== undefined) {
    const part: { content: string; nextOffset?: number } = pagePart({
      text,
      offset,
      maxCharacters,
    });

    parts.push(part.content);

    expect(part.nextOffset === undefined || part.nextOffset > offset).toBe(true);

    offset = part.nextOffset;
  }

  return parts;
}

async function modelSees(result: unknown): Promise<string> {
  const tool = toAISDKTools([
    {
      slug: 'fetchPage',
      description: 'Read a page',
      inputSchema: z.object({}),
      execute: () => result,
    },
  ]).fetchPage;

  const seen = await tool.toModelOutput?.({ toolCallId: 'call-1', input: {}, output: result });

  return JSON.stringify(seen?.value);
}

const jsonBytes = (text: string) => Buffer.byteLength(JSON.stringify(text), 'utf8');

describe('pagePart', () => {
  it('returns a text that fits whole, with no nextOffset', () => {
    expect(pagePart({ text: 'short page', offset: 0, maxCharacters: 40_000 })).toEqual({
      content: 'short page',
    });
    expect(pagePart({ text: '', offset: 0, maxCharacters: 10 })).toEqual({ content: '' });
  });

  it('cuts on the last newline near the limit, and nextOffset returns the rest', () => {
    const text = `${'a'.repeat(95)}\n${'b'.repeat(50)}`;
    const first = pagePart({ text, offset: 0, maxCharacters: 100 });

    expect(first).toEqual({ content: 'a'.repeat(95), nextOffset: 95 });
    expect(pagePart({ text, offset: 95, maxCharacters: 100 })).toEqual({
      content: `\n${'b'.repeat(50)}`,
    });
  });

  it('never splits a surrogate pair', () => {
    const text = `${'a'.repeat(9)}😀${'a'.repeat(10)}`;

    expect(pagePart({ text, offset: 0, maxCharacters: 10 })).toEqual({
      content: 'a'.repeat(9),
      nextOffset: 9,
    });
    expect(pagePart({ text: '😀😀', offset: 0, maxCharacters: 1 })).toEqual({
      content: '😀',
      nextOffset: 2,
    });
    expect(cutIndex('😀', 1)).toBe(0);
  });

  it('joins every part back into the text with no gap or overlap', () => {
    const lines = Array.from({ length: 300 }, (_, i) =>
      i % 7 === 0 ? `${'long '.repeat(40)}😀 ${i}` : `line ${i} 🐸 ü`,
    );

    const text = lines.join('\n');

    for (const max of [1, 2, 3, 97, 1000, 45_000]) {
      const parts = readAll(text, max);

      expect(parts.join('')).toBe(text);

      for (const part of parts) {
        expect(part.length).toBeLessThanOrEqual(Math.max(max, 2));
        expect(part).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
      }
    }
  });

  it('keeps 40,000 Chinese characters under the JSON byte budget, the rest reachable', () => {
    const text = '青蛙跳'.repeat(14_000);
    const first = pagePart({ text, offset: 0, maxCharacters: 40_000 });

    expect(jsonBytes(first.content)).toBeLessThanOrEqual(MAX_PART_JSON_BYTES);
    expect(jsonBytes(first.content)).toBeGreaterThan(MAX_PART_JSON_BYTES - 4);
    expect(first.nextOffset).toBe(first.content.length);
    expect(readAll(text, 40_000).join('')).toBe(text);
  });

  it('counts escaped characters against the byte budget', () => {
    const text = '\u0001'.repeat(40_000);
    const { content } = pagePart({ text, offset: 0, maxCharacters: 40_000 });

    expect(jsonBytes(content)).toBeLessThanOrEqual(MAX_PART_JSON_BYTES);
    expect(content.length).toBe(Math.floor((MAX_PART_JSON_BYTES - 2) / 6));
  });

  it('fails on an offset at or past the end, naming the length', () => {
    expect(() => pagePart({ text: 'abc', offset: 3, maxCharacters: 10 })).toThrow(
      /offset 3 .* 3 characters/,
    );
    expect(() => pagePart({ text: '', offset: 1, maxCharacters: 10 })).toThrow(/0 characters/);
  });
});

describe('withoutDataImages', () => {
  it('removes inline base64 images and keeps everything else', () => {
    expect(
      withoutDataImages(
        '![logo](data:image/png;base64,iVBORw0KGgo+/A==) and ![x](https://a.b/x.png)',
      ),
    ).toBe('![logo]() and ![x](https://a.b/x.png)');
    expect(withoutDataImages('<img src="data:image/svg+xml;base64,PHN2Zz4=">')).toBe(
      '<img src="">',
    );
  });

  it('removes a base64 image wrapped across lines, and nothing after it', () => {
    const line = 'QUFB'.repeat(16);

    expect(
      withoutDataImages(`![x](data:image/png;base64,${line}\n${line}\r\n  CCCC==) after`),
    ).toBe('![x]() after');
    expect(withoutDataImages('see data:image/png;base64,AAAA and more')).toBe('see  and more');
  });

  it('keeps the text after a data URI that ends a line', () => {
    expect(withoutDataImages('[logo]: data:image/png;base64,AAAA\n\nNext paragraph')).toBe(
      '[logo]: \n\nNext paragraph',
    );
    expect(withoutDataImages(`![x](data:image/png;base64,${'A'.repeat(64)}\nCCCC==)\nNext`)).toBe(
      '![x]()\nNext',
    );
  });

  it('keeps the first word of the next line after an unpadded data URI that ends a line', () => {
    const uri = `data:image/png;base64,${'QUFB'.repeat(16)}`;

    expect(withoutDataImages(`[logo]: ${uri}\nWelcome to the docs.`)).toBe(
      '[logo]: \nWelcome to the docs.',
    );
    expect(withoutDataImages(`${uri}\n${'a1'.repeat(32)} fixed it`)).toBe(
      `\n${'a1'.repeat(32)} fixed it`,
    );
    expect(withoutDataImages(`data:image/png;base64,${'A'.repeat(70)}\nBBBB)`)).toBe('\nBBBB)');
  });
});

describe('fetchPage long pages', () => {
  it('returns a page that fits as before, with truncated false and no nextOffset', async () => {
    const url = await serve('<html><body><h1>Frogs</h1></body></html>', 'text/html');
    const result = await fetchPage({ url });

    expect(result).toMatchObject({ content: '# Frogs', truncated: false, totalCharacters: 7 });
    expect(result).not.toHaveProperty('nextOffset');
  });

  it('returns the first 40,000 characters by default, and reads on from nextOffset', async () => {
    const text = Array.from({ length: 8000 }, (_, i) => `Line ${i} of the page.`).join('\n');
    const url = await serve(text);
    const first = await fetchPage({ url });

    expect(first.truncated).toBe(true);
    expect(first.totalCharacters).toBe(text.length);
    expect(first.content.length).toBeLessThanOrEqual(40_000);
    expect(first.content.length).toBeGreaterThan(36_000);
    expect(text.startsWith(first.content)).toBe(true);
    expect(first.nextOffset).toBe(first.content.length);

    const parts = [first.content];
    let offset = first.nextOffset;

    while (offset !== undefined) {
      const next = await fetchPage({ url, offset, maxCharacters: 45_000 });
      parts.push(next.content);
      offset = next.nextOffset;
    }

    expect(parts.join('')).toBe(text);
  });

  it('strips inline images before counting', async () => {
    const image = `data:image/png;base64,${'A'.repeat(100_000)}`;
    const url = await serve(
      `<html><body><img alt="logo" src="${image}"><p>After</p></body></html>`,
      'text/html',
    );

    const result = await fetchPage({ url });

    expect(result.content).toBe('![logo]()\n\nAfter');
    expect(result.truncated).toBe(false);
  });

  it('removes a line-wrapped base64 image src before counting', async () => {
    const base64 = Array.from({ length: 2000 }, () => 'QUFB'.repeat(16)).join('\n');
    const url = await serve(
      `<html><body><img alt="logo" src="data:image/png;base64,${base64}"><p>After</p></body></html>`,
      'text/html',
    );

    await expect(fetchPage({ url })).resolves.toMatchObject({
      content: '![logo]()\n\nAfter',
      truncated: false,
    });
  });

  it('keeps the paragraph after a markdown image reference', async () => {
    const url = await serve(
      '[logo]: data:image/png;base64,AAAA\n\nWelcome to the docs.',
      'text/markdown',
    );

    await expect(fetchPage({ url })).resolves.toMatchObject({
      content: '[logo]: \n\nWelcome to the docs.',
    });
  });

  it('keeps the word after a wrapped markdown image reference', async () => {
    const url = await serve(
      `[logo]: data:image/png;base64,${'QUFB'.repeat(16)}\nWelcome to the docs.`,
      'text/markdown',
    );

    await expect(fetchPage({ url })).resolves.toMatchObject({
      content: '[logo]: \nWelcome to the docs.',
    });
  });

  it('keeps nextOffset in what the model sees when a long URL or favicon fills the result', async () => {
    const favicon = `https://cdn.example.com/icon.png?sig=${'s'.repeat(6000)}`;
    const html = await serve(
      `<html><head><title>${'標'.repeat(300)}</title><link rel="icon" href="${favicon}"></head><body><p>${'中'.repeat(60_000)}</p></body></html>`,
      'text/html; charset=utf-8',
    );

    const plain = await serve('y'.repeat(100_000));

    for (const input of [
      { url: `${html}?sig=${'t'.repeat(5200)}` },
      { url: `${plain}?token=${'t'.repeat(7000)}`, maxCharacters: 45_000 },
    ]) {
      const result = await fetchPage(input);
      const seen = await modelSees(result);

      expect(result.nextOffset).toBe(result.content.length);
      expect(seen).toContain(`"nextOffset":${result.nextOffset}`);
      expect(seen).not.toContain('output truncated');
    }
  });

  it('reads a page of many short lines after a data URI', async () => {
    const url = await serve(`data:image/png;base64,${'A\n'.repeat(2_620_000)}!`);

    await expect(fetchPage({ url })).resolves.toHaveProperty('content');
  });

  it('rejects a maxCharacters over 45,000 and an offset past the end', async () => {
    const url = await serve('abc');

    await expect(fetchPage({ url, maxCharacters: 45_001 })).rejects.toThrow();
    await expect(fetchPage({ url, offset: 3 })).rejects.toThrow(
      /past the end of the page, which has 3 characters/,
    );
  });

  it('returns the first part of a page over 5 MB without reading it all', async () => {
    let written = 0;
    const url = await listen(
      createServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'text/plain', 'content-length': 50 * 1024 * 1024 });
        const chunk = `${'é'.repeat(32 * 1024 - 1)}x`;
        const write = () => {
          while (written < 50 * 1024 * 1024) {
            written += Buffer.byteLength(chunk);
            if (!res.write(chunk)) return void res.once('drain', write);
          }

          res.end();
        };

        res.on('error', () => undefined);
        write();
      }),
    );

    const result = await fetchPage({ url });

    expect(result.truncated).toBe(true);
    expect(result.content.startsWith('é'.repeat(1000))).toBe(true);
    expect(result.totalCharacters).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(result.totalCharacters).toBeGreaterThan(2.5 * 1024 * 1024 - 64 * 1024);
    expect(written).toBeLessThan(50 * 1024 * 1024);
  });

  it('drops a character split by the 5 MB cap', async () => {
    const body = Buffer.concat([
      Buffer.alloc(5 * 1024 * 1024 - 1, 'a'),
      Buffer.from('é'),
      Buffer.from('tail'),
    ]);

    const url = await serve(body);
    const result = await fetchPage({ url, offset: 5 * 1024 * 1024 - 2 });

    expect(result).toMatchObject({
      content: 'a',
      truncated: true,
      totalCharacters: 5 * 1024 * 1024 - 1,
    });
  });
});
