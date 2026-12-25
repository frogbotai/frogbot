import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  gateInputs,
  gateJobs,
  PAID_PROJECTS,
  PROJECTS,
  STEPS_WITHOUT_JOB,
} from '../../../scripts/gate.mjs';
import { ROOT } from '../../../scripts/lib/workspace.mjs';
import { STEPS } from '../../../scripts/prerelease.mjs';

const inputs = gateInputs();
const jobs = gateJobs(inputs);

const filterOf = (run: string) =>
  new RegExp(/ -t '(.*)'$/.exec(run)?.[1].replaceAll(`'\\''`, `'`) ?? '');

describe('gate jobs', () => {
  it('runs every project `pnpm bump` tests, except the ones that call paid APIs', () => {
    for (const project of PROJECTS) {
      const runs = jobs.filter(({ run }) => run.includes(`--project ${project}`));

      expect([project, runs.length > 0]).toEqual([project, !PAID_PROJECTS.includes(project)]);
    }
  });

  it('gives a project `pnpm bump` adds a job', () => {
    expect(PROJECTS).toEqual(expect.arrayContaining(['int', 'e2e', 'gateway-integration', 'live']));
    expect(jobs.map(({ name }) => name)).toContain('gateway-golden');
  });

  it('names files that exist and gives every e2e file a job', () => {
    const named = jobs.flatMap(({ run }) => run.match(/test\/\S+\.e2e\.spec\.ts/g) ?? []);

    expect([...new Set(named)].sort()).toEqual(inputs.files);
    expect(named.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  it('builds and scaffolds every template, a new one included', () => {
    const names = gateJobs({ ...inputs, templates: ['blank', 'brand-new'] }).map(
      ({ name }) => name,
    );

    expect(names).toEqual(
      expect.arrayContaining(['build templates/brand-new', 'e2e scaffold brand-new']),
    );
  });

  it('gives every `pnpm bump` step a job, except the ones it names', () => {
    const steps = STEPS.map(({ name }) => name);
    const names = jobs.map(({ name }) => name);

    expect(steps.filter((name) => !names.includes(name))).toEqual(STEPS_WITHOUT_JOB);
  });

  it('leaves no test of a split file out, and no job without a test', () => {
    const split = jobs.filter(({ run }) => run.includes(' -t '));
    const files = [...new Set(split.map(({ run }) => /test\/\S+/.exec(run)?.[0] ?? ''))];
    const directory = mkdtempSync(path.join(tmpdir(), 'gate-'));
    const output = path.join(directory, 'tests.json');

    execFileSync('pnpm', ['vitest', 'list', '--project', 'e2e', ...files, `--json=${output}`], {
      cwd: ROOT,
      env: { ...process.env, RUN_E2E: '1', RUN_COMPILER_CHECKS: '1' },
      stdio: 'pipe',
    });

    const tests: { file: string; name: string }[] = JSON.parse(readFileSync(output, 'utf8'));

    rmSync(directory, { recursive: true });

    const jobsFor = ({ file, name }: { file: string; name: string }) =>
      split.filter(
        ({ run }) =>
          run.includes(path.relative(ROOT, file)) &&
          filterOf(run).test(name.replaceAll(' > ', ' ')),
      );

    expect(tests.length).toBeGreaterThan(0);
    expect(tests.filter((test) => jobsFor(test).length === 0)).toEqual([]);
    expect(split.filter((job) => !tests.some((test) => jobsFor(test).includes(job)))).toEqual([]);
  }, 60_000);
});
