#!/usr/bin/env node
// check: full-only
// check: heavy
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { importMaps, openLog } from './check.mjs';
import { acquireSlot } from './lib/slot.mjs';
import { readJSON, ROOT } from './lib/workspace.mjs';

export const BASELINE = 'test/typecheck-baseline.json';

export const TSCONFIG = 'test/tsconfig.json';

export const HEAP_MB = 16_384;

export const PROGRAM_MB = 2_048;

export const MEMORY_SHARE = 0.25;

export const ELSEWHERE = {
  'test/types':
    'the `typecheck` scripts of `frogbot`, `sdk`, `ui`, `richtext-lexical`, `plugin-seo`, `plugin-mcp`, `plugin-roles`',
  'test/e2e/fixtures/sdk-frontend': '`test/e2e/sdkPackaging.e2e.spec.ts`',
};

const ALWAYS_EXCLUDED = ['node_modules', 'dist', '.tmp', '.apps'];

export const WRITE_LINE = `run \`pnpm check test-types --write\` to lower ${BASELINE}`;

const USAGE = [
  'usage: pnpm check test-types [--write]',
  '       node scripts/check-test-types.mjs --shard <k>/<n> <result.json>',
  '       node scripts/check-test-types.mjs --merge <result.json>...',
].join('\n');

const LOCATED = /^(\S.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;

const GLOBAL = /^error (TS\d+): (.*)$/;

const AUGMENTS = /^declare module ['"]frogbot(?:\/[^'"]*)?['"]/m;

const NEXT_TYPES = '.next/';

export function parseTsc(output, tsconfig = TSCONFIG) {
  const errors = [];
  const global = [];

  for (const line of output.split(/\r?\n/)) {
    const located = LOCATED.exec(line);

    if (located) {
      const [, file, row, column, code, message] = located;

      errors.push({
        file: file.split(path.sep).join('/'),
        line: Number(row),
        column: Number(column),
        code,
        message,
      });

      continue;
    }

    const config = GLOBAL.exec(line);

    if (config) global.push(`${tsconfig} ${config[1]} ${config[2]}`);
  }

  return { errors, global };
}

export function mergeErrors(lists) {
  const seen = new Set();

  return lists.flat().filter(({ file, line, column, code }) => {
    const key = `${file}:${line}:${column}:${code}`;

    if (seen.has(key)) return false;

    seen.add(key);

    return true;
  });
}

function nearestDir(file, dirs) {
  return dirs
    .filter((dir) => file.startsWith(`${dir}/`))
    .reduce((nearest, dir) => (dir.length > nearest.length ? dir : nearest), '');
}

export function layoutProblems({ programs, augmented }) {
  const dirs = programs.map(({ config }) => path.posix.dirname(config));
  const owner = (file) => nearestDir(file, dirs);
  const nested = [...dirs, ...Object.keys(ELSEWHERE)];

  return [
    ...programs.flatMap(({ config, exclude }) => {
      const dir = path.posix.dirname(config);
      const inside = nested.filter((child) => owner(child) === dir);
      const excluded = exclude.map((entry) => path.posix.join(dir, entry));

      return [
        ...inside
          .filter((child) => !excluded.includes(child))
          .map(
            (child) =>
              `${config} compiles ${child} again; add "${path.posix.relative(dir, child)}" to its exclude`,
          ),
        ...exclude
          .filter(
            (entry) =>
              !ALWAYS_EXCLUDED.includes(entry) && !inside.includes(path.posix.join(dir, entry)),
          )
          .map((entry) => `${config} excludes "${entry}", which has no tsconfig.json`),
      ];
    }),
    ...augmented
      .filter((file) => owner(file) === 'test')
      .map(
        (file) =>
          `${file} augments frogbot for all of ${TSCONFIG}; give its folder a tsconfig.json`,
      ),
  ];
}

function typeRoots(dir) {
  const roots = [];

  for (let current = dir; ; current = path.dirname(current)) {
    roots.push(path.join(current, 'node_modules', '@types'));
    if (current === path.dirname(current)) return roots;
  }
}

export function stableConfig(config, { dir, buildInfo }) {
  const include = config.include ?? [];

  if (
    !include.some((entry) => entry.startsWith(NEXT_TYPES)) &&
    !config.compilerOptions?.incremental
  ) {
    return undefined;
  }

  return {
    extends: path.join(dir, 'tsconfig.json'),
    compilerOptions: { tsBuildInfoFile: buildInfo, typeRoots: typeRoots(dir) },
    include: include
      .filter((entry) => !entry.startsWith(NEXT_TYPES))
      .map((entry) => path.join(dir, entry)),
  };
}

export function poolSize({
  cores = os.availableParallelism(),
  memoryMB = os.totalmem() / 2 ** 20,
} = {}) {
  return Math.max(1, Math.min(cores, Math.floor((memoryMB * MEMORY_SHARE) / PROGRAM_MB)));
}

export function discoverPrograms(root = ROOT) {
  const configs = [];
  const sources = [];
  const augmented = [];

  const walk = (dir) => {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const file = path.posix.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.') && !ELSEWHERE[file]) {
          walk(file);
        }
      } else if (entry.name === 'tsconfig.json') {
        configs.push(file);
      } else if (/\.tsx?$/.test(entry.name)) {
        sources.push(file);

        if (AUGMENTS.test(readFileSync(path.join(root, file), 'utf8'))) augmented.push(file);
      }
    }
  };

  walk('test');

  const dirs = configs.map((config) => path.posix.dirname(config));
  const size = Object.fromEntries(dirs.map((dir) => [dir, 0]));

  for (const file of sources) {
    const owner = nearestDir(file, dirs);

    if (owner) size[owner] += 1;
  }

  return {
    programs: configs.sort(
      (a, b) => size[path.posix.dirname(b)] - size[path.posix.dirname(a)] || a.localeCompare(b),
    ),
    augmented: augmented.sort(),
  };
}

export function countErrors(errors) {
  const counts = {};

  for (const { file, code } of errors) {
    counts[file] ??= {};
    counts[file][code] = (counts[file][code] ?? 0) + 1;
  }

  return sortCounts(counts);
}

function sortCounts(counts) {
  return Object.fromEntries(
    Object.keys(counts)
      .sort()
      .map((file) => [
        file,
        Object.fromEntries(
          Object.keys(counts[file])
            .sort()
            .map((code) => [code, counts[file][code]]),
        ),
      ]),
  );
}

export function compareBaseline({ counts, baseline }) {
  const over = [];
  const dropped = [];
  const files = [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort();

  for (const file of files) {
    const found = counts[file] ?? {};
    const allowed = baseline[file] ?? {};
    const codes = [...new Set([...Object.keys(found), ...Object.keys(allowed)])].sort();

    for (const code of codes) {
      const entry = { file, code, count: found[code] ?? 0, baseline: allowed[code] ?? 0 };

      if (entry.count > entry.baseline) over.push(entry);
      else if (entry.count < entry.baseline) dropped.push(entry);
    }
  }

  return { over, dropped };
}

export function lowerBaseline({ counts, baseline }) {
  const lowered = {};

  for (const [file, codes] of Object.entries(baseline)) {
    for (const [code, allowed] of Object.entries(codes)) {
      const count = Math.min(allowed, counts[file]?.[code] ?? 0);

      if (count === 0) continue;

      lowered[file] ??= {};
      lowered[file][code] = count;
    }
  }

  return sortCounts(lowered);
}

export function reportLines({ errors, over, dropped }) {
  const lines = over.flatMap(({ file, code, count, baseline }) => [
    `${file} ${code} ${count} errors, baseline ${baseline}`,
    ...errors
      .filter((error) => error.file === file && error.code === code)
      .map((error) => `${error.file}:${error.line} ${error.code} ${error.message}`),
  ]);

  const fixed = dropped.map(
    ({ file, code, count, baseline }) => `${file} ${code} ${count} errors, baseline ${baseline}`,
  );

  return fixed.length > 0 ? [...lines, ...fixed, WRITE_LINE] : lines;
}

export function baselineTotal(baseline) {
  return Object.values(baseline)
    .flatMap((codes) => Object.values(codes))
    .reduce((total, count) => total + count, 0);
}

function tsc(config, tmp) {
  const dir = path.join(ROOT, path.dirname(config));
  const name = config.replaceAll('/', '_');
  const stable = stableConfig(readJSON(path.join(ROOT, config)), {
    dir,
    buildInfo: path.join(tmp, `${name}.tsbuildinfo`),
  });

  const project = stable ? path.join(tmp, name) : path.join(ROOT, config);

  if (stable) writeFileSync(project, JSON.stringify(stable));

  const heap = `--max-old-space-size=${HEAP_MB}`;

  return new Promise((resolve) => {
    const child = spawn(
      path.join(ROOT, 'node_modules', '.bin', 'tsc'),
      ['-p', project, '--noEmit', '--pretty', 'false'],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_OPTIONS: process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ${heap}` : heap,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (error) => resolve({ errors: [], global: [`${config} ${error.message}`] }));

    child.on('close', (code) => {
      const parsed = parseTsc(stdout, config);

      if (code !== 0 && parsed.errors.length === 0 && parsed.global.length === 0) {
        parsed.global.push(`${config} ${stderr.trim() || `tsc exited with code ${code}`}`);
      }

      resolve(parsed);
    });
  });
}

/** Splits the programs across `total` machines: shard `index` (from 1) takes every `total`th one. */
export function shardPrograms(programs, { index, total }) {
  return programs.filter((_, position) => position % total === index - 1);
}

export function parseShard(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? '');
  const index = Number(match?.[1]);
  const total = Number(match?.[2]);

  return match && index >= 1 && index <= total ? { index, total } : null;
}

async function typecheck(shard = { index: 1, total: 1 }) {
  const discovered = discoverPrograms();
  const { augmented } = discovered;
  const programs = shardPrograms(discovered.programs, shard);
  const problems = layoutProblems({
    programs: discovered.programs.map((config) => ({
      config,
      exclude: readJSON(path.join(ROOT, config)).exclude ?? [],
    })),
    augmented,
  });

  if (problems.length > 0) return { errors: [], global: problems };

  const generated = await importMaps(openLog(['test-types']));

  if (!generated.ok) return { errors: [], global: generated.groups.flat() };

  const tmp = mkdtempSync(path.join(os.tmpdir(), 'frogbot-test-types-'));
  const results = [];
  let next = 0;

  const worker = async () => {
    while (next < programs.length) {
      const index = next++;

      results[index] = await tsc(programs[index], tmp);
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(poolSize(), programs.length) }, worker));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  return {
    errors: mergeErrors(results.map(({ errors }) => errors)),
    global: results.flatMap(({ global }) => global),
  };
}

function writeBaseline(baseline) {
  writeFileSync(path.join(ROOT, BASELINE), `${JSON.stringify(baseline, null, 2)}\n`);
}

const OPTIONS = {
  write: { type: 'boolean', default: false },
  shard: { type: 'string' },
  merge: { type: 'boolean', default: false },
};

function parse(args) {
  try {
    return parseArgs({ args, options: OPTIONS, allowPositionals: true });
  } catch {
    return null;
  }
}

async function results(args) {
  const parsed = parse(args);

  if (!parsed) return null;

  const { values, positionals } = parsed;

  if (values.merge) {
    if (values.write || values.shard || positionals.length === 0) return null;

    const parts = positionals.map((file) => readJSON(path.resolve(file)));

    return {
      write: false,
      errors: mergeErrors(parts.map(({ errors }) => errors)),
      global: parts.flatMap(({ global }) => global),
    };
  }

  if (values.shard) {
    const shard = parseShard(values.shard);

    if (!shard || values.write || positionals.length !== 1) return null;

    await acquireSlot('test-types');

    const result = await typecheck(shard);

    writeFileSync(path.resolve(positionals[0]), JSON.stringify(result));
    console.log(`test-types shard ${values.shard}: ${result.errors.length} errors`);

    return { done: true };
  }

  if (positionals.length > 0) return null;

  await acquireSlot('test-types');

  return { write: values.write, ...(await typecheck()) };
}

async function main() {
  const outcome = await results(process.argv.slice(2));

  if (!outcome) {
    console.log(USAGE);
    process.exitCode = 2;

    return;
  }

  if (outcome.done) return;

  const { write, errors, global } = outcome;

  if (global.length > 0) {
    console.log(global.join('\n'));
    process.exitCode = 1;

    return;
  }

  const counts = countErrors(errors);
  const file = path.join(ROOT, BASELINE);

  if (write && !existsSync(file)) {
    writeBaseline(counts);
    console.log(`${BASELINE}: ${errors.length} errors in ${Object.keys(counts).length} files`);

    return;
  }

  const baseline = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const { over, dropped } = compareBaseline({ counts, baseline });

  if (write && over.length === 0) {
    const lowered = lowerBaseline({ counts, baseline });

    writeBaseline(lowered);

    console.log(
      `${BASELINE}: ${baselineTotal(lowered)} errors in ${Object.keys(lowered).length} files`,
    );

    return;
  }

  if (over.length === 0 && dropped.length === 0) return;

  console.log(reportLines({ errors, over, dropped: write ? [] : dropped }).join('\n'));
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
