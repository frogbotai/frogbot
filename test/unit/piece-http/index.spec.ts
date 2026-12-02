import { once } from 'node:events';
import { createServer } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHttp } from '../../../packages/pieces/piece-http/src/index.js';

const http = createHttp({ allowPrivateNetwork: true });
const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  vi.restoreAllMocks();

  return Promise.all(
    servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture address.');

  return address.port;
}

describe('http execution', () => {
  it('sends a request to a local server', async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));

      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json', 'x-fixture': 'http' });

        res.end(
          JSON.stringify({
            method: req.method,
            url: req.url,
            authorization: req.headers.authorization,
            body: JSON.parse(Buffer.concat(chunks).toString()),
          }),
        );
      });
    });

    const port = await listen(server);

    const result = await http.sendRequest({
      input: {
        method: 'POST',
        url: `http://127.0.0.1:${port}/items?existing=yes`,
        queryParams: { tag: ['one', 'two'], page: 2 },
        authType: 'BEARER_TOKEN',
        authFields: { token: 'secret' },
        bodyType: 'json',
        body: { name: 'frog' },
      },
      req: {} as never,
    });

    expect(result).toMatchObject({
      status: 200,
      headers: { 'x-fixture': 'http' },
      body: {
        method: 'POST',
        url: '/items?existing=yes&tag=one&tag=two&page=2',
        authorization: 'Bearer secret',
        body: { name: 'frog' },
      },
    });
  });

  it('parses duplicate query parameters as arrays', async () => {
    await expect(
      http.parseUrl({
        input: { url: 'https://example.com/path?tag=one&tag=two#section', returnArrays: true },
        req: {} as never,
      }),
    ).resolves.toEqual({
      baseUrl: 'https://example.com',
      domain: 'example.com',
      path: '/path',
      queryParameters: { tag: ['one', 'two'] },
      hash: 'section',
    });
  });
});

describe('private addresses', () => {
  it.each([
    'http://127.0.0.1:1/',
    'http://localhost:1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    'http://[::1]:1/',
    'http://[::ffff:127.0.0.1]:1/',
    'http://0x7f000001:1/',
  ])('sendRequest refuses %s by default', async (url) => {
    await expect(
      createHttp().sendRequest({ input: { method: 'GET', url }, req: {} as never }),
    ).rejects.toThrow(/private, loopback or link-local address.*allowPrivateNetwork/s);
  });

  it('fetchPage refuses a private address by default', async () => {
    await expect(
      createHttp().fetchPage({ input: { url: 'http://127.0.0.1:1/' }, req: {} as never }),
    ).rejects.toThrow(/private, loopback or link-local address/);
  });

  it('checks every redirect hop and refuses one that lands on a private address', async () => {
    const redirector = createServer((_req, res) => {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    });

    const port = await listen(redirector);
    const publicUrl = `http://93.184.215.14:${port}/`;
    const fetched: string[] = [];
    const original = globalThis.fetch;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      fetched.push(String(input));

      return original(String(input).replace('93.184.215.14', '127.0.0.1'), init);
    });

    await expect(
      createHttp().sendRequest({ input: { method: 'GET', url: publicUrl }, req: {} as never }),
    ).rejects.toThrow(/169\.254\.169\.254.*private/s);

    expect(fetched).toEqual([publicUrl]);
  });

  it('drops the authorization header on a redirect to another origin', async () => {
    const target = createServer((req, res) => res.end(String(req.headers.authorization)));
    const targetPort = await listen(target);
    const redirector = createServer((_req, res) => {
      res.writeHead(307, { location: `http://localhost:${targetPort}/` });
      res.end();
    });

    const port = await listen(redirector);

    const result = await http.sendRequest({
      input: {
        method: 'GET',
        url: `http://127.0.0.1:${port}/`,
        authType: 'BEARER_TOKEN',
        authFields: { token: 'secret' },
      },
      req: {} as never,
    });

    expect(result.body).toBe('undefined');
  });
});

describe('fetchPage', () => {
  const page = `<html><head><title>T</title><style>.x{}</style><script>alert(1)</script></head>
<body><h1>Frogs</h1><p>Frogs are <a href="/amphibians">amphibians</a> &amp; jump.</p></body></html>`;

  async function serve(body: string, headers: Record<string, string> = {}) {
    const server = createServer((req, res) => {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'x-accept': String(req.headers.accept),
        ...headers,
      });

      res.end(body);
    });

    return `http://127.0.0.1:${await listen(server)}/`;
  }

  it('returns markdown by default without scripts or styles', async () => {
    const url = await serve(page);
    const result = await http.fetchPage({ input: { url }, req: {} as never });

    expect(result).toMatchObject({ url, status: 200, contentType: 'text/html; charset=utf-8' });
    expect(result.content).toContain('# Frogs');
    expect(result.content).toContain('[amphibians](/amphibians) & jump.');
    expect(result.content).not.toMatch(/alert|\.x\{/);
  });

  it('returns plain text or the raw HTML when asked', async () => {
    const url = await serve(page);
    const text = await http.fetchPage({ input: { url, format: 'text' }, req: {} as never });
    const html = await http.fetchPage({ input: { url, format: 'html' }, req: {} as never });

    expect(text.content).toContain('Frogs are amphibians & jump.');
    expect(text.content).not.toMatch(/<|alert/);
    expect(html.content).toBe(page);
  });

  it('returns a non-HTML text body as it is', async () => {
    const url = await serve('# Already markdown', { 'content-type': 'text/markdown' });
    const result = await http.fetchPage({ input: { url }, req: {} as never });

    expect(result.content).toBe('# Already markdown');
  });

  it('refuses binary content', async () => {
    const url = await serve('PNG', { 'content-type': 'image/png' });

    await expect(http.fetchPage({ input: { url }, req: {} as never })).rejects.toThrow(
      /image\/png, not text/,
    );
  });

  it('refuses a page over 5 MB without reading it all', async () => {
    let written = 0;
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      const chunk = 'x'.repeat(64 * 1024);
      const write = () => {
        while (written < 50 * 1024 * 1024) {
          written += chunk.length;
          if (!res.write(chunk)) return void res.once('drain', write);
        }

        res.end();
      };

      res.on('close', () => undefined);
      write();
    });

    const url = `http://127.0.0.1:${await listen(server)}/`;

    await expect(http.fetchPage({ input: { url }, req: {} as never })).rejects.toThrow(
      /larger than 5242880 bytes/,
    );
    expect(written).toBeLessThan(50 * 1024 * 1024);
  });

  it('rejects a timeout over 120 seconds', async () => {
    await expect(
      http.fetchPage({ input: { url: 'https://example.com', timeout: 121 }, req: {} as never }),
    ).rejects.toThrow();
  });
});
