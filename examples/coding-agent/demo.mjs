#!/usr/bin/env node
/** Starts the demo: checks what it needs, starts smolvm unless it is up, then runs the app. */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const envFile = join(here, '.env');

const say = (text) => console.log(`\n▸ ${text}`);

function stop(text) {
  console.error(`\n✗ ${text}\n`);
  process.exit(1);
}

const pnpm = (args) =>
  execFileSync('pnpm', args, { cwd: root, stdio: 'inherit' });

if (!existsSync(envFile)) {
  const example = readFileSync(join(here, '.env.example'), 'utf8');

  writeFileSync(
    envFile,
    example.replace('dev-secret-change-me', randomBytes(24).toString('hex')),
  );
}

process.loadEnvFile(envFile);

if (!process.env.OPENAI_API_KEY) {
  stop(
    `Put your OpenAI key in ${envFile}, on the OPENAI_API_KEY line, then run this again.`,
  );
}

const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
}).toString();

const stamp = join(here, 'node_modules/.demo-built');

if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== commit) {
  say(
    'Installing and building FrogBot. This runs once for each version you pull.',
  );

  pnpm(['install']);
  pnpm(['--filter', './packages/**', 'build']);
  writeFileSync(stamp, commit);
}

const url = process.env.SMOLVM_URL ?? 'http://127.0.0.1:8080';

const isUp = () =>
  fetch(`${url}/api/v1/machines`)
    .then((response) => response.ok)
    .catch(() => false);

let smolvm;

if (!(await isUp())) {
  if (spawnSync('smolvm', ['--version']).error) {
    stop(
      'smolvm is missing. Install it with: brew install smol-machines/tap/smolvm',
    );
  }

  say('Starting the VM server.');

  smolvm = spawn('smolvm', ['serve', 'start', '--listen', new URL(url).host], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  for (let tries = 0; !(await isUp()); tries += 1) {
    if (tries === 60 || smolvm.exitCode !== null) {
      stop(`smolvm did not start on ${url}.`);
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

say('Starting the app. Open http://localhost:3000 when it is ready.');

const app = spawn(join(here, 'node_modules/.bin/frogbot'), ['dev'], {
  cwd: here,
  stdio: 'inherit',
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => app.kill(signal));
}

app.on('exit', (code) => {
  smolvm?.kill();
  process.exit(code ?? 0);
});
