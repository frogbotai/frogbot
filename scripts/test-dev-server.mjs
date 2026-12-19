import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const APP = 'agency';
const PAGES = ['/', '/collections/tasks'];
const DEADLINE_MS = 120_000;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();

    server.once('error', reject);

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();

      server.close(() => resolve(port));
    });
  });
}

async function status(url, timeout) {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeout) });

    return response.status;
  } catch {
    return null;
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frogbot-dev-server-'));
const port = await freePort();
const started = Date.now();
let output = '';

const child = spawn('pnpm', ['--filter', APP, 'dev', '-p', String(port)], {
  detached: true,
  env: {
    ...process.env,
    DATABASE_URL: `file:${path.join(dir, 'dev.db')}`,
    FROGBOT_SECRET: 'test-dev-server-throwaway-secret',
    NEXT_TELEMETRY_DISABLED: '1',
  },
});

child.stdout.on('data', (chunk) => (output += chunk));
child.stderr.on('data', (chunk) => (output += chunk));

const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));

function fail(message) {
  console.error(`[test-dev-server] ${message}\n${output.split('\n').slice(-80).join('\n')}`);
  process.exitCode = 1;
}

try {
  for (const page of PAGES) {
    let code = null;

    while (code === null) {
      const left = DEADLINE_MS - (Date.now() - started);

      if (left <= 0) break;

      code = await Promise.race([
        status(`http://127.0.0.1:${port}${page}`, left),
        exited.then(() => 'exited'),
      ]);

      if (code === null) await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    if (code === 'exited') {
      fail(`\`pnpm --filter ${APP} dev\` exited before ${page} answered.`);
      break;
    }

    if (code === null) {
      fail(`${page} did not answer within ${DEADLINE_MS / 1000}s.`);
      break;
    }

    if (code >= 400) {
      fail(`${page} answered ${code}.`);
      break;
    }

    console.log(`[test-dev-server] ${page} answered ${code} after ${Date.now() - started}ms.`);
  }
} finally {
  process.kill(-child.pid, 'SIGTERM');
  await exited;
  fs.rmSync(dir, { recursive: true, force: true });
}
