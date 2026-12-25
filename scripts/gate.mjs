#!/usr/bin/env node
import { globSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROOT } from './lib/workspace.mjs';
import { STEPS } from './prerelease.mjs';

const INT_SHARDS = 12;
const E2E_SHARDS = 4;

const SCAFFOLD = 'test/e2e/scaffold.e2e.spec.ts';
const CREATE_APP = 'test/e2e/create-frogbot-app/createFrogBotApp.e2e.spec.ts';

/** Projects that call paid model APIs, which only `pnpm bump` runs, with the owner's keys. */
export const PAID_PROJECTS = ['gateway-e2e', 'gateway-zen', 'live'];

/**
 * The `pnpm bump` steps that get no job of their own: they set the machine up, change files for the
 * release, or are split into many jobs below. Every other step gets one.
 */
export const STEPS_WITHOUT_JOB = [
  'install',
  'sync-catalog',
  'lint',
  'format',
  'build',
  'services',
  'test',
  'version',
  'notes',
];

const GENERATED_APPS = {
  'sqlite-zen': [],
  'sqlite-none': [],
  'postgres-none': ['loads the Postgres config'],
  'mongodb-none': ['loads the MongoDB config'],
  'asana-sqlite-none': [],
};

const quote = (arg) => (/^[\w./=:-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`);

const command = (argv) => argv.map(quote).join(' ');

const stepJobs = STEPS.filter(({ name }) => !STEPS_WITHOUT_JOB.includes(name)).map(
  ({ name, run, docker = false }) => ({ name, run: command(run), services: docker }),
);

const tests = (name, project, ...args) => ({
  name,
  run: command(['pnpm', 'vitest', 'run', '--project', project, ...args]),
  services: true,
});

const shards = (total, job) => Array.from({ length: total }, (_, index) => job(index + 1));

const none = (patterns) => `^(?!.*(${patterns.join('|')}))`;

function e2eJobs({ files, templates }) {
  const service = files.filter((file) => file.startsWith('test/e2e/service/'));
  const shared = files.filter((file) => ![...service, SCAFFOLD, CREATE_APP].includes(file));
  const generated = Object.entries(GENERATED_APPS);

  return [
    ...shards(E2E_SHARDS, (shard) =>
      tests(`e2e ${shard}/${E2E_SHARDS}`, 'e2e', `--shard=${shard}/${E2E_SHARDS}`, ...shared),
    ),
    ...service.map((file) =>
      tests(`e2e service ${path.basename(file).split('.')[0]}`, 'e2e', file),
    ),
    ...templates.map((name) =>
      tests(`e2e scaffold ${name}`, 'e2e', SCAFFOLD, '-t', `templates/${name} via`),
    ),
    tests('e2e scaffold rest', 'e2e', SCAFFOLD, '-t', none(['templates/'])),
    ...generated.map(([name, needs]) =>
      tests(
        `e2e create-app ${name}`,
        'e2e',
        CREATE_APP,
        '-t',
        [
          `(installs|loads config and generates types for|builds the complete) '${name}'`,
          ...needs,
        ].join('|'),
      ),
    ),
    tests('e2e create-app uploads', 'e2e', CREATE_APP, '-t', 'uploaded files'),
    tests(
      'e2e create-app rest',
      'e2e',
      CREATE_APP,
      '-t',
      none([`builds the complete '(${Object.keys(GENERATED_APPS).join('|')})'`, 'uploaded files']),
    ),
  ];
}

const splits = {
  int: () =>
    shards(INT_SHARDS, (shard) =>
      tests(`int ${shard}/${INT_SHARDS}`, 'int', `--shard=${shard}/${INT_SHARDS}`),
    ),
  e2e: e2eJobs,
};

const { run: testRun } = STEPS.find(({ name }) => name === 'test');

/** The vitest projects `pnpm bump` runs. */
export const PROJECTS = testRun.filter((_, index) => testRun[index - 1] === '--project');

/**
 * The jobs the `gate` workflow runs: what `pnpm bump` builds and tests, split so no machine works
 * for more than a few minutes. A new step, project, template or e2e file gets a job without a change
 * here.
 * @param {{ files: string[], templates: string[] }} inputs
 */
export function gateJobs({ files, templates }) {
  return [
    ...stepJobs,
    {
      name: 'build examples and fixtures',
      run: `pnpm -r --filter '!./templates/*' --filter '!./packages/**' build`,
      services: false,
    },
    ...templates.map((name) => ({
      name: `build templates/${name}`,
      run: `TEMPLATE=${quote(name)} pnpm build:templates`,
      services: false,
    })),
    ...PROJECTS.filter((project) => !PAID_PROJECTS.includes(project)).flatMap((project) =>
      splits[project] ? splits[project]({ files, templates }) : [tests(project, project)],
    ),
  ];
}

/** The e2e files and templates in this checkout. */
export function gateInputs() {
  return {
    files: globSync('test/e2e/**/*.e2e.spec.ts', {
      cwd: ROOT,
      exclude: (name) => name === 'node_modules',
    }).sort(),
    templates: globSync('templates/*/package.json', { cwd: ROOT })
      .map((file) => path.basename(path.dirname(file)))
      .sort(),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(gateJobs(gateInputs())));
}
