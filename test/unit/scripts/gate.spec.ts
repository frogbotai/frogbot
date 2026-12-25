import { existsSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { gateInputs, gateJobs, PAID_PROJECTS, PROJECTS } from '../../../scripts/gate.mjs';
import { ROOT } from '../../../scripts/lib/workspace.mjs';

const inputs = gateInputs();
const jobs = gateJobs(inputs);

const filterOf = (run: string) =>
  new RegExp(/ -t '(.*)'$/.exec(run)?.[1].replaceAll(`'\\''`, `'`) ?? '');

const jobsFor = (file: string, title: string) =>
  jobs.filter(({ run }) => run.includes(file) && filterOf(run).test(title)).map(({ name }) => name);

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

  it('leaves no test of a split file out', () => {
    const scaffold = 'test/e2e/scaffold.e2e.spec.ts';
    const createApp = 'test/e2e/create-frogbot-app/createFrogBotApp.e2e.spec.ts';

    expect(jobsFor(scaffold, 'scaffold e2e — templates/crm via next dev serves')).toEqual([
      'e2e scaffold crm',
    ]);

    expect(jobsFor(scaffold, 'branding gate finds zero Payload references')).toEqual([
      'e2e scaffold rest',
    ]);

    expect(
      jobsFor(createApp, "builds the complete 'sqlite-none' application for production (webpack)"),
    ).toEqual(['e2e create-app sqlite-none']);

    expect(jobsFor(createApp, "builds the complete 'brand-new' application")).toEqual([
      'e2e create-app rest',
    ]);

    expect(jobsFor(createApp, 'loads the Postgres config and generates types')).toEqual([
      'e2e create-app postgres-none',
      'e2e create-app rest',
    ]);

    expect(jobsFor(createApp, 'uploaded files in a production build keeps them')).toEqual([
      'e2e create-app uploads',
    ]);
  });
});
