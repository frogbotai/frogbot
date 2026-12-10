import type * as Dns from 'node:dns/promises';
import { once } from 'node:events';
import { createServer } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { isPrivateAddress } from '../../../packages/pieces/piece-http/src/address.js';
import { createHttp } from '../../../packages/pieces/piece-http/src/index.js';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

const lookups = vi.hoisted(() => ({ rebind: false, calls: 0 }));

vi.mock('node:dns/promises', async (original) => {
  const real = await original<typeof Dns>();

  return {
    ...real,
    lookup: (host: string, options: never) => {
      if (host.endsWith('.invalid')) {
        return Promise.reject(
          Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' }),
        );
      }

      if (!lookups.rebind || host !== 'rebind.test') return real.lookup(host, options);
      lookups.calls += 1;

      return Promise.resolve(
        lookups.calls === 1
          ? [{ address: '192.0.2.10', family: 4 }]
          : [{ address: '127.0.0.1', family: 4 }],
      );
    },
  };
});

const http = createHttp({ allowPrivateNetwork: true });
const servers: ReturnType<typeof createServer>[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  lookups.rebind = false;
  lookups.calls = 0;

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
    'http://localhost:65000/',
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

  it.each([
    '::7f00:1',
    '64:ff9b::7f00:1',
    '::ffff:0:7f00:1',
    '2002:7f00:1::',
    '::ffff:a9fe:a9fe',
    'fd00::1',
    'fe80::1',
  ])('treats %s as private', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '2606:4700:4700::1111', '64:ff9b::808:808', '2002:808:808::'])(
    'treats %s as public',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );

  it('connects only to the address it checked, so a host that rebinds to a private address is never reached', async () => {
    const port = await listen(createServer((_req, res) => res.end('internal secret')));
    lookups.rebind = true;

    await expect(
      createHttp().sendRequest({
        input: { method: 'GET', url: `http://rebind.test:${port}/`, timeout: 1 },
        req: {} as never,
      }),
    ).rejects.toThrow();
    expect(lookups.calls).toBe(1);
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

  it.each([
    [302, 'DELETE', 'DELETE'],
    [302, 'PUT', 'PUT'],
    [302, 'POST', 'GET'],
    [303, 'PUT', 'GET'],
    [307, 'POST', 'POST'],
  ] as const)('a %i redirect turns %s into %s, as fetch does', async (status, method, expected) => {
    const target = createServer((req, res) => res.end(req.method));
    const targetPort = await listen(target);
    const redirector = createServer((_req, res) => {
      res.writeHead(status, { location: `http://127.0.0.1:${targetPort}/` });
      res.end();
    });

    const port = await listen(redirector);

    const result = await http.sendRequest({
      input: { method, url: `http://127.0.0.1:${port}/` },
      req: {} as never,
    });

    expect(result.body).toBe(expected);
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

describe('review fixes', () => {
  it('drops proxy-authorization and host on a redirect to another origin', async () => {
    const target = createServer((req, res) =>
      res.end(
        JSON.stringify({ proxy: req.headers['proxy-authorization'], host: req.headers.host }),
      ),
    );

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
        headers: { 'proxy-authorization': 'Basic secret', host: `127.0.0.1:${port}` },
      },
      req: {} as never,
    });

    expect(result.body).toEqual({ host: `localhost:${targetPort}` });
  });

  it('names the full URL when a host name resolves to a private address', async () => {
    await expect(
      createHttp().sendRequest({
        input: { method: 'GET', url: 'http://localhost:65000/admin' },
        req: {} as never,
      }),
    ).rejects.toThrow('Refused to fetch http://localhost:65000/admin: it resolves to a private');
  });

  it('reports a host that does not resolve without the allowPrivateNetwork hint', async () => {
    const error = await createHttp()
      .sendRequest({
        input: { method: 'GET', url: 'http://missing.invalid/page' },
        req: {} as never,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('http://missing.invalid/page');
    expect(String(error)).toContain('could not be resolved');
    expect(String(error)).not.toContain('allowPrivateNetwork');
  });

  it.each([300, 304])('does not follow a %i response with a location', async (status) => {
    const target = createServer((_req, res) => res.end('followed'));
    const targetPort = await listen(target);
    const redirector = createServer((_req, res) => {
      res.writeHead(status, { location: `http://127.0.0.1:${targetPort}/` });
      res.end();
    });

    const port = await listen(redirector);

    await expect(
      http.sendRequest({
        input: { method: 'GET', url: `http://127.0.0.1:${port}/` },
        req: {} as never,
      }),
    ).rejects.toThrow(`HTTP request failed with ${status}`);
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

  it("returns an HTML page's title from its head, and none for other text", async () => {
    const page = await http.fetchPage({
      input: {
        url: await serve(
          '<html><head><title> Frogs &amp; toads &#8211; &#x27;n&#39; &#60;more&#62; </title></head><body><title>Late</title></body></html>',
        ),
      },
      req: {} as never,
    });

    const bare = await http.fetchPage({
      input: {
        url: await serve(
          '<!doctype html><body><svg><title>Menu icon</title></svg><p>Hi</p></body>',
        ),
      },
      req: {} as never,
    });

    const markdown = await http.fetchPage({
      input: { url: await serve('<title>No</title>', { 'content-type': 'text/markdown' }) },
      req: {} as never,
    });

    expect(page.title).toBe("Frogs & toads – 'n' <more>");
    expect(bare).not.toHaveProperty('title');
    expect(markdown).not.toHaveProperty('title');
  });

  it('decodes a title once, named entities included, skipping comments and collapsing whitespace', async () => {
    const result = await http.fetchPage({
      input: {
        url: await serve(
          '<html><head><!-- <title>Old</title> --><title>\n  Frogs&rsquo; guide &mdash;\n  &amp;lt;b&amp;gt; &amp;#39;\n</title></head><body></body></html>',
        ),
      },
      req: {} as never,
    });

    expect(result.title).toBe('Frogs\u2019 guide \u2014 &lt;b&gt; &#39;');
  });

  it('keeps the title intact when lowercasing would change its length', async () => {
    const result = await http.fetchPage({
      input: { url: await serve('<title>İstanbul İİ guide</title>') },
      req: {} as never,
    });

    expect(result.title).toBe('İstanbul İİ guide');
  });

  it('reads the title of a large page with an unclosed <title> in linear time, capped in length', async () => {
    for (const body of [
      `<title>${'a '.repeat(300_000)}`,
      '<title>'.repeat(80_000),
      `<title>${'x'.repeat(2_000)}</title>`,
    ]) {
      const url = await serve(body);
      const started = performance.now();
      const result = await http.fetchPage({ input: { url, format: 'html' }, req: {} as never });

      expect(performance.now() - started).toBeLessThan(1_000);
      expect((result.title ?? '').length).toBeLessThanOrEqual(300);
    }
  }, 30_000);

  it('names the fetch-page card', () => {
    expect({ ...http.fetchPage }.component).toBe('@frogbotai/ui/chat#FetchPageToolRender');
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

  it("returns the page's own https favicon, preferring rel icon over apple-touch-icon", async () => {
    const url = await serve(`<html><head>
<link rel="apple-touch-icon" href="https://cdn.example.com/touch.png">
<link href='https://cdn.example.com/a.ico?v=1&amp;s=2' rel='Shortcut Icon'>
</head><body>Hi</body></html>`);

    const result = await http.fetchPage({ input: { url }, req: {} as never });

    expect(result.favicon).toBe('https://cdn.example.com/a.ico?v=1&s=2');
  });

  it('resolves a relative favicon against the final URL and drops it unless https', async () => {
    const relative = await serve('<link rel="icon" href="/favicon.png"><p>Hi</p>');
    const plain = await serve('<p>No icon</p>');
    const text = await serve('<link rel="icon" href="https://cdn.example.com/a.ico">', {
      'content-type': 'text/plain',
    });

    for (const url of [relative, plain, text]) {
      const result = await http.fetchPage({ input: { url }, req: {} as never });

      expect(result).not.toHaveProperty('favicon');
    }
  });

  it('reads the favicon from a page of unclosed <link tags in linear time', async () => {
    for (const body of ['<link '.repeat(50_000), '<link'.repeat(40_000)]) {
      const url = await serve(body);
      const started = performance.now();

      await http.fetchPage({ input: { url, timeout: 2 }, req: {} as never });

      expect(performance.now() - started).toBeLessThan(2_000);
    }
  }, 60_000);

  it('ignores a commented-out icon link', async () => {
    const url = await serve(`<html><head>
<!-- <link rel="icon" href="https://old-cdn.example/retired.ico"> -->
<link rel="icon" href="https://cdn.example/current.ico">
</head><body>Hi<!-- <link rel="icon" href="https://unclosed.example/x.ico"></body></html>`);

    const result = await http.fetchPage({ input: { url }, req: {} as never });

    expect(result.favicon).toBe('https://cdn.example/current.ico');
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
