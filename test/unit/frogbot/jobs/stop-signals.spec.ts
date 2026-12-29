import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, it } from 'vitest';

const dist = (file: string) =>
  JSON.stringify(pathToFileURL(resolve('packages/frogbot/dist', file)).href);

type Exit = { code: number | null; signal: NodeJS.Signals | null; stdout: string };

function server(
  body: string,
  signals: Array<[number, NodeJS.Signals]> = [[0, 'SIGTERM']],
): Promise<Exit> {
  const file = join(mkdtempSync(join(tmpdir(), 'frogbot-stop-')), 'server.mjs');

  writeFileSync(
    file,
    `import { trackJobs, holdLease } from ${dist('jobs/stop.js')};
import { drainOnStop } from ${dist('utilities/stopSignal.js')};
const payload = { crons: [{ stop() {} }] };
${body}
console.log('ready');
`,
  );

  return new Promise((done) => {
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'inherit'] });
    let stdout = '';

    child.stdout.on('data', (chunk: Buffer) => {
      const ready = !stdout.includes('ready');

      stdout += chunk.toString();

      if (!ready || !stdout.includes('ready')) return;

      for (const [delay, signal] of signals) setTimeout(() => child.kill(signal), delay);
    });

    child.on('exit', (code, signal) => done({ code, signal, stdout }));
  });
}

it('alone, a release that hangs with nothing else alive still ends in death by SIGTERM', async () => {
  const result = await server(`
trackJobs({ payload, release: () => new Promise(() => {}) });
holdLease({ payload, token: 'a' });
setTimeout(() => {}, 500);
`);

  expect({ code: result.code, signal: result.signal }).toEqual({ code: null, signal: 'SIGTERM' });
});

it('a SIGTERM listener registered earlier that exits at once still waits for the release', async () => {
  const result = await server(`
process.on('SIGTERM', () => process.exit(0));
trackJobs({ payload, release: async (tokens) => console.log('released ' + tokens.join(',')) });
holdLease({ payload, token: 'a' });
setInterval(() => {}, 1000);
`);

  expect(result.code).toBe(0);
  expect(result.stdout).toContain('released a');
});

it('a drain longer than the exit grace holds the release and the exit until it settles', async () => {
  const result = await server(`
process.on('SIGTERM', () => process.exit(0));
trackJobs({ payload, release: async (tokens) => console.log('released ' + tokens.join(',')) });
holdLease({ payload, token: 'a' });
drainOnStop(() => new Promise((done) => setTimeout(() => { console.log('drained'); done(); }, 2500)));
setInterval(() => {}, 1000);
`);

  expect(result.code).toBe(0);
  expect(result.stdout.indexOf('drained')).toBeGreaterThan(-1);
  expect(result.stdout.indexOf('released a')).toBeGreaterThan(result.stdout.indexOf('drained'));
});

it('a drain alone, with no job runner, still holds a SIGTERM until it settles', async () => {
  const result = await server(`
drainOnStop(() => new Promise((done) => setTimeout(() => { console.log('drained'); done(); }, 300)));
setInterval(() => {}, 1000);
`);

  expect({ code: result.code, signal: result.signal }).toEqual({ code: null, signal: 'SIGTERM' });
  expect(result.stdout).toContain('drained');
});

it('a second signal during the drain waits for the drain instead of killing the process', async () => {
  const result = await server(
    `
drainOnStop(() => new Promise((done) => setTimeout(() => { console.log('drained'); done(); }, 1000)));
setInterval(() => {}, 1000);
`,
    [
      [0, 'SIGTERM'],
      [200, 'SIGINT'],
    ],
  );

  expect(result.stdout).toContain('drained');
  expect({ code: result.code, signal: result.signal }).toEqual({ code: null, signal: 'SIGTERM' });
});
