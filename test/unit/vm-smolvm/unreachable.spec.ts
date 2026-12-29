import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import {
  type AddressInfo,
  createServer as createTcpServer,
  type Server as TcpServer,
} from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { smolvmAdapter } from '../../../packages/vm-smolvm/src/index.js';

const unreachable = { code: 'vm.unreachable', status: 503 };

describe('a smolvm server that stops answering', () => {
  let server: Server | TcpServer | undefined;

  async function listen(next: Server | TcpServer): Promise<number> {
    server = next;

    await new Promise<void>((resolve) => next.listen(0, '127.0.0.1', resolve));

    return (next.address() as AddressInfo).port;
  }

  async function serve(listener: RequestListener) {
    const url = `http://127.0.0.1:${await listen(createServer(listener))}`;
    const ref = { vmId: 'vm-1', binding: { url, machine: 'frogbot-vm-1' } };

    return { adapter: smolvmAdapter({ url }), ref };
  }

  afterEach(async () => {
    vi.useRealTimers();

    await new Promise<void>((resolve) => {
      if (server && 'closeAllConnections' in server) server.closeAllConnections();
      if (!server?.close(() => resolve())) resolve();
    });

    server = undefined;
  });

  it.each([
    [404, '404 page not found'],
    [404, '{"message":"no Route matched with those values"}'],
    [404, '{"code":"route_not_found","error":"no such app"}'],
    [502, '<html>502 Bad Gateway</html>'],
    [503, ''],
    [504, 'upstream request timeout'],
    [521, '<html>521 Web server is down</html>'],
  ])('is unreachable when a proxy answers %i for it: %s', async (status, body) => {
    const { adapter, ref } = await serve((_, response) => {
      response.writeHead(status).end(body);
    });

    const driver = await adapter.connect(ref);

    const calls = [
      () => adapter.inspect(ref),
      () => adapter.lookup!({ vmId: 'vm-1', labels: {} }),
      () => adapter.stop(ref),
      () => adapter.destroy(ref),
      () => driver.exec.start({ execId: 'proxied-exec', command: 'true' }),
      () => driver.files.stat({ path: '/workspace' }),
    ];

    for (const call of calls) await expect(call()).rejects.toMatchObject(unreachable);
  });

  it.each([[''], ['<html>Sign in</html>'], ['null'], ['{"ok":true}']])(
    'is unreachable, never without the machine, when a proxy answers 200 for it: %s',
    async (body) => {
      const { adapter, ref } = await serve((_, response) => void response.end(body));

      await expect(adapter.inspect(ref)).rejects.toMatchObject(unreachable);
      await expect(adapter.lookup!({ vmId: 'vm-1', labels: {} })).rejects.toMatchObject(
        unreachable,
      );
    },
  );

  it("keeps smolvm's own errors", async () => {
    const { adapter, ref } = await serve((_, response) => {
      response.writeHead(503).end('{"error":"draining","code":"UNAVAILABLE"}');
    });

    await expect(adapter.inspect(ref)).rejects.toThrow('smolvm 503 UNAVAILABLE: draining');
  });

  it('is unreachable when it takes a question about its machines and never answers', async () => {
    let asked = 0;

    const { adapter, ref } = await serve(() => {
      asked += 1;
    });

    vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });

    const calls = Promise.allSettled([
      adapter.inspect(ref),
      adapter.lookup!({ vmId: 'vm-1', labels: {} }),
    ]);

    await vi.waitUntil(() => asked === 2, { interval: 0 });
    vi.advanceTimersByTime(10_000);

    expect(await calls).toEqual([
      { status: 'rejected', reason: expect.objectContaining(unreachable) },
      { status: 'rejected', reason: expect.objectContaining(unreachable) },
    ]);
  });

  it('is unreachable when it stops partway through an answer', async () => {
    let answering: (() => void) | undefined;
    let cut = false;

    const started = new Promise<void>((resolve) => (answering = resolve));

    const { adapter, ref } = await serve((_, response) => {
      response.writeHead(200, { 'content-length': 100 }).write('{"name":');

      if (cut) response.destroy();
      else answering?.();
    });

    vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });

    const stalled = adapter.inspect(ref).catch((error: unknown) => error);

    await started;
    await vi.waitUntil(() => vi.getTimerCount() > 0, { interval: 0 });
    vi.advanceTimersByTime(10_000);

    expect(await stalled).toMatchObject(unreachable);

    vi.useRealTimers();
    cut = true;

    await expect(adapter.inspect(ref)).rejects.toMatchObject(unreachable);
  });

  it('is unreachable when it never finishes connecting', async () => {
    const silent = createTcpServer((socket) => socket.on('error', () => undefined).resume());
    const connected = once(silent, 'connection');
    const port = await listen(silent);

    const url = `https://127.0.0.1:${port}`;
    const ref = { vmId: 'vm-1', binding: { url, machine: 'frogbot-vm-1' } };

    vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });

    const stopping = smolvmAdapter({ url })
      .stop(ref)
      .catch((error: unknown) => error);

    await connected;
    vi.advanceTimersByTime(10_000);

    expect(await stopping).toMatchObject(unreachable);
  });

  it('has as long as it needs to start a machine', async () => {
    let answer: (() => void) | undefined;

    const { adapter, ref } = await serve((request, response) => {
      if (request.method === 'PUT') response.end('{}');
      else answer = () => response.end('{}');
    });

    vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });

    const starting = adapter.start({ ...ref, credentials: {} });

    await vi.waitUntil(() => answer, { interval: 0 });
    vi.advanceTimersByTime(240_000);
    answer?.();

    await expect(starting).resolves.toBeUndefined();
  });
});
