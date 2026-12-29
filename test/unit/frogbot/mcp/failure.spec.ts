import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { ToolExecutionOptions } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MCPConnections } from '../../../../packages/frogbot/src/mcp/connections.js';
import { mcpServer } from '../../../../packages/frogbot/src/mcp/server.js';
import { resolveMCPTools } from '../../../../packages/frogbot/src/mcp/tools.js';
import type { MCPServer } from '../../../../packages/frogbot/src/mcp/types.js';
import { isRunning, type Scratch, scratch } from './fixture.js';

const TIMEOUT = 2_000;
const SHORT = 1_500;
const UNAVAILABLE = `[frogbot] MCP server 'remote' for agent 'researcher' is unavailable: `;
const STARTUP = `${UNAVAILABLE}MCP client initialization timed out after ${TIMEOUT}ms`;

let http: Server;
let remote: MCPServer;
let connections: MCPConnections;
let hung: Set<string>;
let status: number;
let tools: string[];
let calls: string[];
let fixture: Scratch;
let offset: number;
const logger = { warn: vi.fn() };

beforeEach(async () => {
  hung = new Set();
  status = 200;
  tools = ['echo'];
  calls = [];
  offset = 0;
  logger.warn.mockReset();
  connections = new MCPConnections(logger);
  fixture = await scratch();

  http = createServer((req, res) => {
    let body = '';

    req
      .on('data', (chunk: Buffer) => (body += chunk.toString()))
      .on('end', () => {
        const message = (body ? JSON.parse(body) : { method: req.method }) as {
          id?: number;
          method: string;
          params?: { protocolVersion: string };
        };

        calls.push(message.method);

        if (hung.has(message.method)) return void res.on('close', () => calls.push('dropped'));
        if (req.method !== 'POST') return void res.writeHead(405).end();
        if (status !== 200) return void res.writeHead(status).end();
        if (message.id === undefined) return void res.writeHead(202).end();

        const result =
          message.method === 'initialize'
            ? {
                protocolVersion: message.params!.protocolVersion,
                capabilities: { tools: {} },
                serverInfo: { name: 'remote', version: '1' },
              }
            : { tools: tools.map((name) => ({ name, inputSchema: { type: 'object' } })) };

        res
          .writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'session-1' })
          .end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
      });
  });

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));

  remote = mcpServer({
    name: 'remote',
    type: 'remote',
    url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`,
    timeout: { startup: TIMEOUT, catalog: TIMEOUT },
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await connections.closeAll();
  http.closeAllConnections();
  http.close();
  await fixture.cleanup();
});

async function run({
  agent = 'researcher',
  servers = [remote],
  abortSignal,
}: { agent?: string; servers?: MCPServer[]; abortSignal?: AbortSignal } = {}) {
  const resolved = await resolveMCPTools({
    agent,
    servers,
    connections,
    reserved: new Set(),
    abortSignal,
    logger,
  });

  return Object.keys(resolved.tools);
}

const count = (method: string) => calls.filter((call) => call === method).length;

async function answersSoon() {
  const warnings = logger.warn.mock.calls.length;

  await run({ abortSignal: AbortSignal.timeout(SHORT) });

  return logger.warn.mock.calls.length > warnings;
}

const now = Date.now;

function later(ms: number) {
  offset += ms;
  vi.spyOn(Date, 'now').mockImplementation(() => now() + offset);
}

type Listing = () => Promise<{ tools: { name: string }[] }>;

const lists: Listing = () => Promise.resolve({ tools: [{ name: 'echo' }] });

function failsAfter(ms: number): Listing {
  return () => {
    later(ms);

    return Promise.reject(new Error('too slow'));
  };
}

function answerWith(...listings: Listing[]) {
  let tries = 0;

  vi.spyOn(connections, 'get').mockImplementation(() =>
    Promise.resolve({
      listTools: () => listings[Math.min(tries++, listings.length - 1)](),
      close: () => Promise.resolve(),
      toolsFromDefinitions: ({ tools }: Awaited<ReturnType<Listing>>) =>
        Object.fromEntries(tools.map(({ name }) => [name, { execute: () => 'ok' }])),
    } as never),
  );

  return () => tries;
}

describe('a server that hangs', () => {
  it('delays only the first run, and warns on every run that goes without it', async () => {
    hung.add('initialize');

    expect(await run()).toEqual([]);

    for (let i = 0; i < 3; i++) expect(await answersSoon()).toBe(true);

    expect(logger.warn.mock.calls).toEqual(Array.from({ length: 4 }, () => [STARTUP]));
  });

  it('keeps the tools of the other servers', async () => {
    hung.add('initialize');

    const servers = [remote, fixture.server()];

    expect(await run({ servers })).toContain('fixture_echo');
    expect(await run({ servers })).toContain('fixture_echo');
  });

  it('retries once at a time, however many runs ask', async () => {
    hung.add('initialize');

    await run();
    await Promise.all(Array.from({ length: 20 }, () => run()));

    await vi.waitFor(() => expect(count('initialize')).toBe(2));

    expect(await answersSoon()).toBe(true);
    expect(count('initialize')).toBe(2);
  });

  it('gives the tools back once a try behind a run succeeds, then lists live again', async () => {
    hung.add('initialize');
    await run();
    hung.clear();

    await vi.waitFor(
      async () => {
        await run();

        expect(await run()).toEqual(['remote_echo']);
      },
      { timeout: 5_000, interval: 50 },
    );

    tools = ['echo', 'added'];

    expect(await run()).toEqual(['remote_echo', 'remote_added']);

    tools = ['added'];

    expect(await run()).toEqual(['remote_added']);
  });

  it('is remembered when only listing hangs, even if it never answers the goodbye', async () => {
    hung = new Set(['tools/list', 'DELETE']);

    expect(await run()).toEqual([]);

    await vi.waitFor(() => expect(count('DELETE')).toBe(1));

    expect(await answersSoon()).toBe(true);
    expect(logger.warn).toHaveBeenLastCalledWith(
      `${UNAVAILABLE}listing tools timed out after ${TIMEOUT}ms`,
    );
  });

  it('is remembered when the first run stops while it connects', async () => {
    hung.add('initialize');

    expect(await run({ abortSignal: AbortSignal.timeout(100) })).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(count('dropped')).toBe(1), { timeout: 5_000 });

    expect(await answersSoon()).toBe(true);
  });

  it('delays both of two runs that start together, and no later one', async () => {
    hung.add('initialize');

    const first = run();

    await run({ abortSignal: AbortSignal.timeout(TIMEOUT - 200) });

    expect(await Promise.all([first, run()])).toEqual([[], []]);
    expect(await answersSoon()).toBe(true);
  });

  it('is remembered for its own agent only', async () => {
    hung.add('initialize');
    await run();
    hung.clear();

    expect(await run({ agent: 'support' })).toEqual(['remote_echo']);
  });

  it('is asked by the run itself after 5 minutes, if no retry could finish', async () => {
    hung.add('initialize');
    await run();
    hung.clear();
    later(5 * 60_000);

    await vi.waitFor(async () => expect(await run()).toEqual(['remote_echo']), { timeout: 5_000 });
  });

  it('is asked by the run itself when the host paused the retry past 5 minutes', async () => {
    hung.add('initialize');
    await run();
    later(10 * 60_000);

    await vi.waitFor(() => expect(count('dropped')).toBe(2), { timeout: 5_000 });

    hung.clear();

    expect(await run()).toEqual(['remote_echo']);
  });

  it('ends its retry on closeAll and starts no other', async () => {
    hung.add('initialize');
    await run();
    await vi.waitFor(() => expect(count('initialize')).toBe(2));

    await connections.closeAll();
    await run();
    await run();

    expect(count('initialize')).toBe(2);
  });
});

describe('a run after a failure', { timeout: 15_000 }, () => {
  const failedBefore = async () => {
    hung.add('initialize');
    await run();
    await vi.waitFor(() => expect(count('dropped')).toBe(2), { timeout: 5_000 });
  };

  it('has the tools again when the server is back and no try is running', async () => {
    await failedBefore();
    hung.clear();

    expect(await run()).toEqual(['remote_echo']);
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('waits a second for its own try, and not at all for one that runs longer', async () => {
    await failedBefore();

    const started = performance.now();

    expect(await run()).toEqual([]);

    const waited = performance.now();

    expect(await run()).toEqual([]);

    const answered = performance.now();

    expect(waited - started).toBeGreaterThan(900);
    expect(waited - started).toBeLessThan(TIMEOUT - 100);
    expect(answered - waited).toBeLessThan(300);
    expect(count('initialize')).toBe(3);
  });

  it('ends at once when it stops, and leaves the try to the other runs', async () => {
    let answer = () => {};

    const waits: Listing = () =>
      new Promise((resolve) => (answer = () => resolve({ tools: [{ name: 'echo' }] })));

    const tries = answerWith(failsAfter(2_000), failsAfter(2_000), waits);

    await run();
    await vi.waitFor(() => expect(tries()).toBe(2));
    await new Promise((resolve) => setImmediate(resolve));

    const stopped = run({ abortSignal: AbortSignal.timeout(50) });
    const other = run();

    expect(await run({ abortSignal: AbortSignal.abort() })).toEqual([]);
    expect(await stopped).toEqual([]);

    answer();

    expect(await other).toEqual(['remote_echo']);
    expect(tries()).toBe(3);
  });
});

describe('the latest try decides', () => {
  it('lets the next run ask once a retry fails at once, with its reason', async () => {
    hung.add('initialize');
    await run();
    await vi.waitFor(() => expect(count('dropped')).toBe(2), { timeout: 5_000 });

    hung.clear();
    status = 500;

    await vi.waitFor(async () => {
      logger.warn.mockClear();
      await run();

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('500'));
    });

    status = 200;

    expect(await run()).toEqual(['remote_echo']);
  });

  it('counts 5 minutes from when the try failed, however long it took', async () => {
    remote = { ...remote, timeout: { catalog: 6 * 60_000 } };

    const tries = answerWith(failsAfter(6 * 60_000), () => new Promise(() => {}));

    await run();
    later(4 * 60_000);

    expect(await answersSoon()).toBe(true);
    expect(tries()).toBe(2);
  });

  it('forgets a try the host paused for longer than 5 minutes', async () => {
    answerWith(failsAfter(10 * 60_000), lists);

    expect(await run()).toEqual([]);
    expect(await run()).toEqual(['remote_echo']);
  });

  it('ignores the failure of a retry that began before a success', async () => {
    vi.spyOn(connections, 'discard');

    let failRetry: (error: Error) => void = () => {};

    const tries = answerWith(
      failsAfter(2_000),
      () => new Promise((_resolve, reject) => (failRetry = reject)),
      lists,
    );

    expect(await run()).toEqual([]);
    expect(tries()).toBe(2);

    later(5 * 60_000);

    expect(await run()).toEqual(['remote_echo']);

    failRetry(new Error('too slow'));
    await vi.waitFor(() => expect(connections.discard).toHaveBeenCalledTimes(2));

    expect(await run()).toEqual(['remote_echo']);
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});

describe('closing', () => {
  it('waits a short time for goodbyes no server answers, and leaves none open', async () => {
    hung = new Set(['tools/list', 'DELETE']);
    await run();
    await vi.waitFor(() => expect(count('tools/list')).toBe(2), { timeout: 5_000 });

    const started = performance.now();

    await connections.closeAll();

    expect(performance.now() - started).toBeLessThan(5_000);

    await vi.waitFor(() => expect(count('dropped')).toBe(4));

    expect(count('DELETE')).toBe(2);
  });

  it('ends a run that waits on its first try', async () => {
    hung.add('initialize');

    const first = run();

    await vi.waitFor(() => expect(count('initialize')).toBe(1));
    await connections.closeAll();

    expect(await first).toEqual([]);
    expect(count('initialize')).toBe(1);
  });
});

describe('a server that fails at once', () => {
  it('has its tools back on the very next run', async () => {
    status = 500;

    expect(await run()).toEqual([]);

    status = 200;

    expect(await run()).toEqual(['remote_echo']);
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('answers a run that had stopped before it began', async () => {
    await expect(run({ abortSignal: AbortSignal.abort() })).resolves.toEqual([]);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('a local server that hangs', () => {
  it("keeps another chat's call alive when a run stops while the server is busy", async () => {
    const server = fixture.server({ timeout: { startup: 10_000, catalog: 500 } });

    const { tools } = await resolveMCPTools({
      agent: 'researcher',
      servers: [server],
      connections,
      reserved: new Set(),
      logger,
    });

    const call = tools.fixture_look_up.execute!({ ms: 1_500 }, {
      toolCallId: 'call-1',
      messages: [],
    } as unknown as ToolExecutionOptions<never>);

    await run({ servers: [server], abortSignal: AbortSignal.timeout(200) });

    await expect(call).resolves.toMatchObject({ content: [{ text: 'unblocked' }] });
  });

  it('is remembered when a run joins its listing just before the timeout', async () => {
    const server = fixture.server({
      hang: ['tools/list'],
      environment: { MCP_FIXTURE_IGNORE_TERM: '1' },
      timeout: { startup: 10_000, catalog: 3_000 },
    });

    const first = run({ servers: [server] });

    await vi.waitFor(() => expect(fixture.methods()).toContain('tools/list'), { timeout: 5_000 });
    await run({ servers: [server], abortSignal: AbortSignal.timeout(2_500) });

    const joined = run({ servers: [server] });

    expect(await Promise.all([first, joined])).toEqual([[], []]);

    logger.warn.mockClear();

    expect(await run({ servers: [server], abortSignal: AbortSignal.timeout(SHORT) })).toEqual([]);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('listing tools timed out after 3000ms'),
    );
  }, 15_000);

  it('leaves no process behind from its retries', async () => {
    const server = fixture.server({
      hang: ['tools/list'],
      timeout: { startup: 10_000, catalog: TIMEOUT },
    });

    await run({ servers: [server] });
    await run({ servers: [server] });
    await vi.waitFor(() => expect(fixture.starts()).toHaveLength(2), { timeout: 5_000 });

    const [first, second] = fixture.starts();

    expect(isRunning(first.pid)).toBe(false);

    await vi.waitFor(() => expect(isRunning(second.pid)).toBe(false), { timeout: 5_000 });

    expect(fixture.starts()).toHaveLength(2);
  });

  it('ends a retry that is still starting on closeAll', async () => {
    const server = fixture.server({ hang: ['initialize'], timeout: { startup: TIMEOUT } });

    await run({ servers: [server] });
    await vi.waitFor(() => expect(fixture.starts()).toHaveLength(2), { timeout: 5_000 });
    await connections.closeAll();

    await vi.waitFor(() => expect(fixture.starts().some(({ pid }) => isRunning(pid))).toBe(false));
  });
});
