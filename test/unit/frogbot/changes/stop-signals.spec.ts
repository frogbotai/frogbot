import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, it } from 'vitest';

type Exit = { code: number | null; signal: NodeJS.Signals | null; stdout: string };

const dist = (file: string) =>
  JSON.stringify(pathToFileURL(resolve('packages/frogbot/dist', file)).href);

function serve({
  body = '',
  signal = 'SIGTERM',
  tabs,
}: {
  body?: string;
  signal?: NodeJS.Signals;
  tabs: number;
}): Promise<Exit> {
  const file = join(mkdtempSync(join(tmpdir(), 'frogbot-streams-')), 'server.mjs');

  writeFileSync(
    file,
    `import http from 'node:http';
import { Readable } from 'node:stream';
import { buildChangesEndpoint } from ${dist('changes/endpoint.js')};
import { installChangesRuntime } from ${dist('changes/runtime.js')};
import { holdLease, trackJobs } from ${dist('jobs/stop.js')};
import { onStopSignal } from ${dist('utilities/stopSignal.js')};

function createPayload() {
  const payload = { collections: {}, crons: [{ stop() {} }], logger: console };
  const db = { commitTransaction() {}, rollbackTransaction() {} };
  installChangesRuntime({ db, payload });
  return payload;
}

const payloads = [createPayload(), createPayload()];
const { handler } = buildChangesEndpoint();
let requests = 0;

const server = http.createServer(async (req, res) => {
  if (req.url === '/answer') {
    res.setHeader('Connection', 'close');
    res.write('half ');
    res.on('finish', () => console.log('answered'));
    process.once('answer', () => res.end('whole'));
    return;
  }
  const { body, headers } = await handler({
    headers: new Headers(),
    payload: payloads[requests++ % 2],
    searchParams: new URLSearchParams(),
    user: { id: 1, collection: 'users' },
  });
  res.writeHead(200, Object.fromEntries(headers));
  Readable.fromWeb(body).pipe(res);
});

const agent = new http.Agent({ keepAlive: true });
const get = (path, onEnd) => new Promise((opened) => {
  http.get({ agent, path, port: server.address().port }, (res) => {
    res.on('data', opened);
    res.on('end', onEnd);
    res.on('error', () => {});
  });
});

const drain = (signal) => {
  server.close(() => process.exit(signal === 'SIGTERM' ? 143 : 130));
};

await new Promise((listening) => server.listen(0, '127.0.0.1', listening));
server.keepAliveTimeout = 0;
${body}
for (let tab = 0; tab < ${tabs}; tab++) await get('/', () => console.log('ended'));
console.log('ready');
`,
  );

  return new Promise((done) => {
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
    let stdout = '';
    let hung: NodeJS.Timeout | undefined;

    child.stdout.on('data', (chunk: Buffer) => {
      const ready = !stdout.includes('ready');

      stdout += chunk.toString();

      if (!ready || !stdout.includes('ready')) return;

      child.kill(signal);
      hung = setTimeout(() => child.kill('SIGKILL'), 4000);
    });

    child.on('exit', (code, exitSignal) => {
      clearTimeout(hung);
      done({ code, signal: exitSignal, stdout });
    });
  });
}

const DRAIN = `for (const name of ['SIGTERM', 'SIGINT']) process.on(name, drain);`;

it.each([
  { signal: 'SIGTERM', tabs: 1, code: 143 },
  { signal: 'SIGTERM', tabs: 20, code: 143 },
  { signal: 'SIGINT', tabs: 2, code: 130 },
] as const)(
  '$signal ends the $tabs open streams of every instance, so a server that waits for its responses exits',
  async ({ code, signal, tabs }) => {
    expect(await serve({ body: DRAIN, signal, tabs })).toMatchObject({ code, signal: null });
  },
);

it('an answer in progress still finishes', async () => {
  const { code, stdout } = await serve({
    body: `${DRAIN}
await get('/answer', () => {});
process.on('SIGTERM', () => setTimeout(() => process.emit('answer'), 300));`,
    tabs: 1,
  });

  expect(code).toBe(143);
  expect(stdout).toContain('answered');
});

it('a stream opened after the signal ends at once', async () => {
  const { code, stdout } = await serve({
    body: `process.on('SIGTERM', () => void get('/', () => { console.log('late'); drain('SIGTERM'); }));`,
    tabs: 1,
  });

  expect(code).toBe(143);
  expect(stdout).toContain('late');
});

it.each(['SIGTERM', 'SIGINT'] as const)(
  'a server with no %s listener of its own still dies by the signal',
  async (signal) => {
    expect(await serve({ signal, tabs: 1 })).toMatchObject({ code: null, signal });
  },
);

it('jobs and streams share one listener, and the exit still waits for the leases', async () => {
  const { code, stdout } = await serve({
    body: `${DRAIN}
const release = async (tokens) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  console.log('released ' + tokens.join(','));
};
trackJobs({ payload: payloads[0], release });
holdLease({ payload: payloads[0], token: 'a' });
await get('/', () => {});
console.log('listeners ' + process.listenerCount('SIGTERM'));`,
    tabs: 1,
  });

  expect(code).toBe(143);
  expect(stdout).toContain('listeners 2');
  expect(stdout).toContain('released a');
});

it('a stop handler that throws does not keep the others from running', async () => {
  const { code, stdout } = await serve({
    body: `${DRAIN}
onStopSignal(() => { throw new Error('boom'); });
trackJobs({ payload: payloads[0], release: async () => console.log('released') });
holdLease({ payload: payloads[0], token: 'a' });`,
    tabs: 1,
  });

  expect(code).toBe(143);
  expect(stdout).toContain('released');
});
