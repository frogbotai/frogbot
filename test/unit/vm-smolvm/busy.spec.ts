import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { smolvmAdapter } from '../../../packages/vm-smolvm/src/index.js';

const LAUNCH =
  'failed to create agent manager: agent operation failed: admit VM startup: another launch still owns this machine';

type Refusal = { status: number; code: string; error: string };

const owned: Refusal = { status: 500, code: 'INTERNAL_ERROR', error: LAUNCH };

describe('a smolvm machine whose last process is still shutting down', () => {
  let server: Server | undefined;

  async function serve(refuse: (asked: string, times: number) => Refusal | undefined) {
    const asked: string[] = [];

    const next = createServer((request, response) => {
      const line = `${request.method} ${request.url?.replace('/api/v1/machines/frogbot-vm-1', '')}`;

      asked.push(line);

      const refusal = refuse(line, asked.filter((each) => each === line).length);

      if (refusal) {
        const { status, ...body } = refusal;

        return void response.writeHead(status).end(JSON.stringify(body));
      }

      response.end('{"name":"frogbot-vm-1","state":"stopped"}');
    });

    server = next;

    await new Promise<void>((resolve) => next.listen(0, '127.0.0.1', resolve));

    const url = `http://127.0.0.1:${(next.address() as AddressInfo).port}`;

    return {
      adapter: smolvmAdapter({ url }),
      asked,
      ref: { vmId: 'vm-1', binding: { url, machine: 'frogbot-vm-1' } },
    };
  }

  afterEach(async () => {
    vi.useRealTimers();
    server?.closeAllConnections();

    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));

    server = undefined;
  });

  it.each([
    owned,
    { status: 409, code: 'CONFLICT', error: 'another launch still owns this machine' },
    { ...owned, error: LAUNCH.replace('machine', 'disk or runtime path') },
    { ...owned, error: 'admit VM startup: the recorded machine process is still present' },
    {
      ...owned,
      error: 'admit VM startup: an executing startup was not included in the environment review',
    },
    {
      status: 409,
      code: 'CONFLICT',
      error: "machine 'm' changed state while unreachable recovery was in progress; retry start",
    },
    {
      status: 409,
      code: 'CONFLICT',
      error: 'machine process changed during this operation; retry with current state',
    },
    {
      status: 409,
      code: 'CONFLICT',
      error: 'the previous run of this machine was stopped, but process 7 is still present',
    },
    { ...owned, error: 'another process is already starting or running this VM' },
  ])('starts it once the process is gone: $status $error', async (refusal) => {
    const { adapter, asked, ref } = await serve((line, times) =>
      line === 'POST /start' && times < 3 ? refusal : undefined,
    );

    await adapter.start({ ...ref, credentials: {} });

    expect(asked).toEqual(['PUT /credential-values', 'POST /start', 'POST /start', 'POST /start']);
  });

  it.each(['resume', 'destroy'] as const)('waits to %s it too', async (action) => {
    const { adapter, asked, ref } = await serve((line, times) =>
      !line.startsWith('PUT') && times === 1 ? owned : undefined,
    );

    await adapter[action]!({ ...ref, credentials: {} });

    expect(asked.filter((line) => !line.startsWith('PUT'))).toHaveLength(2);
  });

  it('gives up after 30 seconds with a retryable error that never says to delete the VM', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });

    const { adapter, asked, ref } = await serve((line, times) => {
      if (line !== 'POST /start') return undefined;
      if (times === 2) vi.setSystemTime(Date.now() + 30_000);

      return owned;
    });

    const error: unknown = await adapter
      .start({ ...ref, credentials: {} })
      .catch((cause: unknown) => cause);

    expect(error).toMatchObject({ code: 'vm.busy', status: 409, retryable: true });
    expect(error).toHaveProperty('cause.message', expect.stringContaining('another launch'));
    expect(asked.filter((line) => line === 'POST /start')).toHaveLength(2);
  });

  it.each(['start', 'resume', 'stop', 'pause'] as const)(
    'stops waiting to %s it when the caller aborts',
    async (action) => {
      const controller = new AbortController();

      const { adapter, asked, ref } = await serve((line, times) => {
        if (line !== `POST /${action}`) return undefined;
        if (times === 2) setImmediate(() => controller.abort());

        return owned;
      });

      await expect(
        adapter[action]!({ ...ref, credentials: {}, signal: controller.signal }),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(asked.filter((line) => line === `POST /${action}`)).toHaveLength(2);
    },
  );

  it("doesn't retry any other failure", async () => {
    const { adapter, asked, ref } = await serve((line) =>
      line === 'POST /start' ? { ...owned, error: 'no space left on device' } : undefined,
    );

    await expect(adapter.start({ ...ref, credentials: {} })).rejects.toThrow('no space left');
    expect(asked).toEqual(['PUT /credential-values', 'POST /start']);
  });
});
