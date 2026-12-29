import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import { smolvmAdapter } from '../../../packages/vm-smolvm/src/index.js';

type State = 'paused' | 'running' | 'stopped';

const SAVED = 'machine has saved execution; use resume';

const LOST =
  "the machine's paused RAM image is lost, so it cannot be resumed; stop gives the pause up and leaves the machine stopped with its disks as they are";

describe('a paused smolvm machine', () => {
  let server: Server | undefined;

  async function serve({
    before,
    lost = false,
  }: { before?: (asked: string[]) => State | undefined; lost?: boolean } = {}) {
    const asked: string[] = [];
    let state: State = 'paused';

    function answer(action: string): string | undefined {
      if (action === 'start') {
        if (state === 'paused') return SAVED;

        state = 'running';
      }

      if (action === 'stop') {
        if (state === 'paused' && !lost) return `${SAVED} or delete`;

        state = 'stopped';
      }

      if (action === 'resume') {
        if (state !== 'paused') return 'machine has no saved execution state';
        if (lost) return LOST;

        state = 'running';
      }

      if (action === 'network' && state === 'paused') {
        return "machine 'm' must be stopped or running before its egress changes. Current state: Paused";
      }

      return undefined;
    }

    const next = createServer((request, response) => {
      const action = request.url?.split('/').at(-1) ?? '';

      asked.push(request.method === 'GET' ? 'inspect' : action);
      state = before?.(asked) ?? state;

      const refusal = answer(action);

      if (refusal) {
        return void response
          .writeHead(409)
          .end(JSON.stringify({ code: 'CONFLICT', error: refusal }));
      }

      response.end(JSON.stringify({ name: 'frogbot-vm-1', state }));
    });

    server = next;

    await new Promise<void>((resolve) => next.listen(0, '127.0.0.1', resolve));

    const url = `http://127.0.0.1:${(next.address() as AddressInfo).port}`;

    return {
      adapter: smolvmAdapter({ url }),
      asked,
      ref: { vmId: 'vm-1', binding: { url, machine: 'frogbot-vm-1' } },
      state: () => state,
    };
  }

  afterEach(async () => {
    server?.closeAllConnections();

    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));

    server = undefined;
  });

  it('boots from its disk when its memory is lost', async () => {
    const { adapter, asked, ref, state } = await serve({ lost: true });

    await adapter.start({ ...ref, credentials: {} });

    expect(state()).toBe('running');
    expect(asked.filter((line) => line !== 'inspect')).toEqual([
      'credential-values',
      'start',
      'resume',
      'stop',
      'start',
    ]);
  });

  it("stops on resume when its memory is lost, and says it isn't running", async () => {
    const { adapter, ref, state } = await serve({ lost: true });

    await expect(adapter.resume!({ ...ref, credentials: {} })).rejects.toMatchObject({
      code: 'vm.not-running',
      message: expect.stringContaining('with its files'),
    });

    expect(state()).toBe('stopped');
  });

  it('asks for a stop before its network changes', async () => {
    const { adapter, ref, state } = await serve();

    await expect(
      adapter.start({ ...ref, credentials: {}, network: ['example.com'] }),
    ).rejects.toMatchObject({ code: 'vm.running' });

    expect(state()).toBe('paused');
  });

  it.each([
    { action: 'start', at: 3, to: 'running' },
    { action: 'start', at: 4, to: 'running' },
    { action: 'start', at: 5, to: 'running' },
    { action: 'stop', at: 2, to: 'stopped' },
    { action: 'stop', at: 3, to: 'running' },
    { action: 'stop', at: 4, to: 'running' },
    { action: 'stop', at: 4, to: 'stopped' },
  ] as const)(
    'ends where the caller wants when it is $to by request $at of a $action',
    async ({ action, at, to }) => {
      const { adapter, ref, state } = await serve({
        before: (asked) => (asked.length === at ? to : undefined),
      });

      await adapter[action]({ ...ref, credentials: {} });

      expect(state()).toBe(action === 'start' ? 'running' : 'stopped');
    },
  );
});
