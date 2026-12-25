import { once } from 'node:events';
import { createServer } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/frogbot/src/getFrogBot.js', () => ({
  createDefaultRequest: vi.fn(),
}));

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock('@frogbotai/piece-http', () => import('../../../packages/pieces/piece-http/src/index.js'));

import { pieceActionDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createGraphql } from '../../../packages/pieces/piece-graphql/src/index.js';

const graphql = createGraphql({ allowPrivateNetwork: true });
const servers: ReturnType<typeof createServer>[] = [];

async function listen(server: ReturnType<typeof createServer>) {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('Missing fixture address.');

  return address.port;
}

afterEach(() =>
  Promise.all(
    servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  ),
);

describe('graphql', () => {
  it('exposes the semantic action name', () => {
    expect(graphql.sendRequest).toBeTypeOf('function');

    const definition = pieceActionDefinition(graphql.sendRequest);

    expect(
      definition?.output?.parse({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: { data: { frog: 'bot' } },
      }),
    ).toBeDefined();
  });

  it('rejects non-HTTP endpoints before transport', async () => {
    await expect(
      graphql.sendRequest({
        input: { url: 'file:///tmp/graphql', query: '{ frog }' },
        req: {} as never,
      }),
    ).rejects.toThrow('URL must use HTTP or HTTPS.');
  });

  it('refuses a private address unless the piece allows it', async () => {
    let requests = 0;

    const server = createServer((_req, res) => {
      requests += 1;
      res.end('{"data":{"frog":"bot"}}');
    });

    const port = await listen(server);

    await expect(
      createGraphql().sendRequest({
        input: { method: 'GET', url: `http://127.0.0.1:${port}/graphql`, query: '{ frog }' },
        req: {} as never,
      }),
    ).rejects.toThrow('private, loopback or link-local address');

    expect(requests).toBe(0);
  });

  it('maps a GraphQL request and returns the complete response', async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk) => chunks.push(chunk));

      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json', 'x-fixture': 'graphql' });

        res.end(
          JSON.stringify({
            method: req.method,
            url: req.url,
            authorization: req.headers.authorization,
            request: JSON.parse(Buffer.concat(chunks).toString()),
          }),
        );
      });
    });

    const port = await listen(server);

    const result = await graphql.sendRequest({
      input: {
        url: `http://127.0.0.1:${port}/graphql?existing=yes`,
        queryParams: { tag: ['one', 'two'], page: 2 },
        headers: { authorization: 'Bearer secret' },
        query: 'query Frog($name: String!) { frog(name: $name) }',
        variables: { name: 'bot' },
      },
      req: {} as never,
    });

    expect(result).toMatchObject({
      status: 200,
      headers: { 'x-fixture': 'graphql' },
      body: {
        method: 'POST',
        url: '/graphql?existing=yes&tag=one&tag=two&page=2',
        authorization: 'Bearer secret',
        request: {
          query: 'query Frog($name: String!) { frog(name: $name) }',
          variables: { name: 'bot' },
        },
      },
    });
  });

  it('encodes GET operations in the URL without a request body', async () => {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk) => chunks.push(chunk));

      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: { url: req.url, bytes: Buffer.concat(chunks).length } }));
      });
    });

    const port = await listen(server);

    const result = await graphql.sendRequest({
      input: {
        method: 'GET',
        url: `http://127.0.0.1:${port}/graphql`,
        query: 'query Frog($name: String!) { frog(name: $name) }',
        variables: { name: 'bot' },
      },
      req: {} as never,
    });

    const responseUrl = new URL(
      (result.body as { data: { url: string } }).data.url,
      `http://127.0.0.1:${port}`,
    );

    expect(responseUrl.searchParams.get('query')).toBe(
      'query Frog($name: String!) { frog(name: $name) }',
    );
    expect(responseUrl.searchParams.get('variables')).toBe('{"name":"bot"}');
    expect(result.body).toMatchObject({ data: { bytes: 0 } });
  });

  it('sends one content type, the caller’s own when it has one', async () => {
    const contentTypes: (string | undefined)[] = [];

    const server = createServer((req, res) => {
      contentTypes.push(req.headers['content-type']);
      res.end('{"data":{}}');
    });

    const url = `http://127.0.0.1:${await listen(server)}`;
    const headers = { 'Content-Type': 'application/graphql+json' };

    await graphql.sendRequest({ input: { url, query: '{ frog }' }, req: {} as never });
    await graphql.sendRequest({ input: { url, headers, query: '{ frog }' }, req: {} as never });

    expect(contentTypes).toEqual(['application/json', 'application/graphql+json']);
  });

  it('gives up on a response that is still arriving after the timeout', async () => {
    const server = createServer((_req, res) => {
      res.write('{"data":');
    });

    const port = await listen(server);

    await expect(
      graphql.sendRequest({
        input: { url: `http://127.0.0.1:${port}`, query: '{ frog }', timeout: 0.1 },
        req: {} as never,
      }),
    ).rejects.toThrow('GraphQL request failed: The operation was aborted due to timeout');
  });

  it('throws a useful error for a failed response', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ errors: [{ message: 'Invalid token' }] }));
    });

    const port = await listen(server);

    await expect(
      graphql.sendRequest({
        input: { url: `http://127.0.0.1:${port}`, query: '{ viewer { id } }' },
        req: {} as never,
      }),
    ).rejects.toThrow(
      'GraphQL request failed with status 401: {"errors":[{"message":"Invalid token"}]}',
    );
  });

  it('returns failed responses and transport errors in failsafe mode', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(500, { 'content-type': 'text/plain', 'x-fixture': 'failure' });
      res.end('Unavailable');
    });

    const port = await listen(server);

    await expect(
      graphql.sendRequest({
        input: { url: `http://127.0.0.1:${port}`, query: '{ frog }', failsafe: true },
        req: {} as never,
      }),
    ).resolves.toMatchObject({
      status: 500,
      headers: { 'x-fixture': 'failure' },
      body: 'Unavailable',
    });

    const closedServer = createServer();
    const closedPort = await listen(closedServer);
    await new Promise<void>((resolve) => closedServer.close(() => resolve()));
    servers.splice(servers.indexOf(closedServer), 1);

    const result = await graphql.sendRequest({
      input: {
        url: `http://127.0.0.1:${closedPort}`,
        query: '{ frog }',
        failsafe: true,
      },
      req: {} as never,
    });

    expect(result).toMatchObject({
      status: 0,
      headers: {},
      body: {
        errors: [{ message: expect.stringContaining('GraphQL request failed:') }],
      },
    });
  });
});
