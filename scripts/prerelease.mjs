import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ROOT } from './lib/workspace.mjs';

export const BUMPS = ['major', 'minor', 'patch'];

export const STEPS = [
  { name: 'install', run: ['pnpm', 'install', '--frozen-lockfile'] },
  { name: 'check-single-frogbot', run: ['pnpm', 'check', 'single-frogbot'] },
  { name: 'sync-catalog', run: ['pnpm', 'sync:catalog'] },
  { name: 'lint', run: ['pnpm', 'lint:fix'] },
  { name: 'format', run: ['pnpm', 'prettier:write'] },
  { name: 'build', run: ['pnpm', 'build'] },
  { name: 'check-dist-imports', run: ['pnpm', 'check', 'dist-imports'] },
  { name: 'ui-package', run: ['node', 'scripts/test-ui-package.mjs'] },
  { name: 'ui-next', run: ['node', 'scripts/test-ui-next.mjs'] },
  { name: 'services', run: ['pnpm', 'docker:start'], docker: true },
  {
    name: 'test',
    run: [
      'pnpm',
      'vitest',
      'run',
      ...[
        'int',
        'e2e',
        'gateway-integration',
        'gateway-golden',
        'gateway-e2e',
        'gateway-zen',
        'live',
      ].flatMap((project) => ['--project', project]),
      '--maxWorkers=4',
    ],
    env: { RUN_E2E: '1', E2E_REQUIRE_KEYS: '1', RUN_COMPILER_CHECKS: '1' },
    docker: true,
  },
  {
    name: 'test-postgres',
    run: ['pnpm', 'test:int:pg', 'test/database/int.spec.ts', 'test/search/postgres'],
    docker: true,
  },
  {
    name: 'test-mongodb',
    run: [
      'pnpm',
      'test:int:mongo',
      'test/database/int.spec.ts',
      'test/search/mongodb',
      'test/kv/mongo-native.int.spec.ts',
    ],
    docker: true,
  },
  { name: 'version', run: (bump) => ['node', 'scripts/bump.mjs', bump] },
  { name: 'notes', run: ['node', 'scripts/release-changelog.mjs'] },
];

const DOCKER_WAIT_MS = 120_000;

function sh(cmd, args, options = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...options });
}

function dockerUp() {
  return sh('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function ensureDocker() {
  if (dockerUp()) return;

  if (process.env.CLAUDE_CODE_REMOTE === 'true') {
    fail(
      'Docker is not running. Start it with `bash scripts/cloud-services.sh mongodb mongodb-search postgres redis storage`, then rerun.',
    );
  }

  if (process.platform !== 'darwin') {
    fail('Docker is not running. Start the Docker daemon and rerun.');
  }

  console.log('Docker is not running. Starting Docker Desktop...');

  if (sh('open', ['-ga', 'Docker']).status !== 0) {
    fail('Could not launch Docker Desktop. Install or start it, then rerun.');
  }

  const deadline = Date.now() + DOCKER_WAIT_MS;

  while (Date.now() < deadline) {
    sleep(2000);

    if (dockerUp()) {
      console.log('Docker is ready.\n');

      return;
    }
  }

  fail(`Docker did not become ready within ${DOCKER_WAIT_MS / 1000}s.`);
}

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function usage() {
  return [
    `Usage: pnpm bump <${BUMPS.join('|')}> [--from <step>] [--list]`,
    `Steps: ${STEPS.map((s) => s.name).join(', ')}`,
  ].join('\n');
}

function parse(argv) {
  const args = { bump: undefined, from: undefined, list: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    if (arg === '--') continue;
    else if (arg === '--list') args.list = true;
    else if (arg === '--from') args.from = argv[++i];
    else if (arg.startsWith('--from=')) args.from = arg.slice('--from='.length);
    else if (!args.bump) args.bump = arg;
    else fail(`Unexpected argument "${arg}".\n${usage()}`);
  }

  return args;
}

function main() {
  const args = parse(process.argv.slice(2));

  if (args.list) {
    console.log(usage());

    return;
  }

  if (!BUMPS.includes(args.bump)) fail(usage());

  const start = args.from ? STEPS.findIndex((s) => s.name === args.from) : 0;

  if (start === -1) fail(`Unknown step "${args.from}".\n${usage()}`);

  const steps = STEPS.slice(start);

  if (steps.some((s) => s.docker)) ensureDocker();

  const began = Date.now();

  for (const [i, step] of steps.entries()) {
    const argv = typeof step.run === 'function' ? step.run(args.bump) : step.run;

    const env = Object.entries(step.env ?? {}).map(([name, value]) => `${name}=${value} `);

    console.log(
      `\n▶ [${start + i + 1}/${STEPS.length}] ${step.name}: ${env.join('')}${argv.join(' ')}\n`,
    );

    const t = Date.now();
    const result = sh(argv[0], argv.slice(1), { env: { ...process.env, ...step.env } });

    if (result.status !== 0) {
      fail(
        `Step "${step.name}" failed${result.error ? ` (${result.error.message})` : ''}.\n` +
          `  Fix it, then resume with: pnpm bump ${args.bump} --from ${step.name}`,
      );
    }

    console.log(`\n✔ ${step.name} (${Math.round((Date.now() - t) / 1000)}s)`);
  }

  console.log(`\n✔ Release gate passed in ${Math.round((Date.now() - began) / 1000)}s.`);

  console.log(
    '  Next: commit and push the version bump, then run `pnpm release` to publish, tag and post the GitHub release with the notes above.\n',
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
