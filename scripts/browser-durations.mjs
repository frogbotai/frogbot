#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

import { ROOT } from './lib/workspace.mjs';

const USAGE = `usage: node scripts/browser-durations.mjs <run id>...

Records how long each browser test file takes, from the logs of finished \`browser\` runs, in
test/browser/durations.json. The shards of the \`browser\` workflow are split by these times.`;

const FILE = path.join(ROOT, 'test', 'browser', 'durations.json');

const REPO = 'repos/frogbotai/frogbot/actions';

const PASSED = /✓\s+\d+ \[([^\]]+)\] › (\S+?):\d+:\d+ › .*\(([\d.]+)(ms|s|m)\)$/gm;

const UNITS = { ms: 0.001, s: 1, m: 60 };

/**
 * The seconds each spec file's passing tests took in a browser job's log, by project.
 * @param {string} log
 */
export function fileSeconds(log) {
  /** @type {Record<string, Record<string, number>>} */
  const seconds = {};

  for (const [, project, file, value, unit] of stripVTControlCharacters(log).matchAll(PASSED)) {
    if (project.endsWith('-setup')) continue;

    const name = file.split('/').at(-1);

    seconds[project] ??= {};
    seconds[project][name] = (seconds[project][name] ?? 0) + Number(value) * UNITS[unit];
  }

  return seconds;
}

export function medianSeconds(runs) {
  const samples = {};

  for (const run of runs) {
    for (const [project, files] of Object.entries(run)) {
      for (const [file, seconds] of Object.entries(files)) {
        samples[project] ??= {};
        (samples[project][file] ??= []).push(seconds);
      }
    }
  }

  const sorted = (record, map) =>
    Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, map(record[key])]),
    );

  return sorted(samples, (files) =>
    sorted(files, (values) =>
      Math.max(1, Math.round(values.sort((a, b) => a - b)[Math.floor(values.length / 2)])),
    ),
  );
}

const gh = (...args) =>
  execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 2 ** 28 });

function runLog(run) {
  return gh(`${REPO}/runs/${run}/jobs?per_page=100`, '--jq', '.jobs[].id')
    .trim()
    .split('\n')
    .map((job) => gh(`${REPO}/jobs/${job}/logs`))
    .join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const runs = process.argv.slice(2);

  if (runs.length === 0) {
    console.error(USAGE);
    process.exit(2);
  }

  const durations = medianSeconds(runs.map((run) => fileSeconds(runLog(run))));

  writeFileSync(FILE, `${JSON.stringify(durations, null, 2)}\n`);
}
