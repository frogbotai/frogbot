import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { UNSAVED_WORK_SCRIPT } from '../../../../packages/frogbot/src/vm/unsavedWork.js';

const identity = {
  GIT_AUTHOR_NAME: 'Kit',
  GIT_AUTHOR_EMAIL: 'kit@example.com',
  GIT_COMMITTER_NAME: 'Kit',
  GIT_COMMITTER_EMAIL: 'kit@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
};

describe('the unsaved work script', { timeout: 30_000 }, () => {
  let root: string;
  let workdir: string;
  let repo: string;

  function git(...args: string[]) {
    execFileSync('git', args, { cwd: repo, env: { ...process.env, ...identity }, stdio: 'pipe' });
  }

  function commit(name: string) {
    writeFileSync(join(repo, name), name);
    git('add', '-A');
    git('commit', '-qm', name);
  }

  function count(cwd = workdir, env: Record<string, string> = {}) {
    const answers = ['/bin/sh', '/bin/bash'].map((shell) =>
      execFileSync(shell, ['-c', UNSAVED_WORK_SCRIPT], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, ...env },
        stdio: 'pipe',
      }),
    );

    expect(answers[1]).toBe(answers[0]);

    return answers[0]?.trim();
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'unsaved-work-'));
    workdir = join(root, 'workspace');
    repo = join(workdir, 'my app');

    mkdirSync(repo, { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function push() {
    execFileSync('git', ['init', '-q', '--bare', join(root, 'remote.git')], { stdio: 'pipe' });
    git('remote', 'add', 'origin', join(root, 'remote.git'));
    git('push', '-q', '-u', 'origin', 'main');
  }

  it('counts nothing in an empty workspace, and every file when nothing is in a repository', () => {
    expect(count()).toBe('0 0');

    mkdirSync(join(workdir, 'node_modules/left-pad'), { recursive: true });
    writeFileSync(join(workdir, 'node_modules/left-pad/index.js'), '');
    writeFileSync(join(workdir, 'notes.txt'), '');
    writeFileSync(join(repo, 'a file.txt'), '');

    expect(count()).toBe('2 0');
  });

  it('counts changed and untracked files, not ignored ones', () => {
    git('init', '-q', '-b', 'main');
    writeFileSync(join(repo, 'first.txt'), '');

    expect(count()).toBe('1 0');

    writeFileSync(join(repo, '.gitignore'), 'dist\n');
    commit('app.js');
    push();

    expect(count()).toBe('0 0');

    mkdirSync(join(repo, 'dist'));
    writeFileSync(join(repo, 'dist/out.js'), '');
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src/one.js'), '');
    writeFileSync(join(repo, 'src/two.js'), '');
    appendFileSync(join(repo, 'app.js'), 'more');

    expect(count()).toBe('3 0');
  });

  it('counts commits no remote has, on any branch, detached or stashed', () => {
    git('init', '-q', '-b', 'main');
    commit('one');

    expect(count()).toBe('0 1');

    push();

    expect(count()).toBe('0 0');

    commit('two');
    git('checkout', '-q', '-b', 'feature');
    commit('three');
    git('checkout', '-q', 'main');

    expect(count()).toBe('0 2');

    git('push', '-q', 'origin', 'main', 'feature');
    git('checkout', '-q', '--detach');
    commit('four');

    expect(count()).toBe('0 1');

    git('push', '-q', 'origin', 'HEAD:refs/heads/four');
    appendFileSync(join(repo, 'one'), 'more');
    git('stash', '-q');

    expect(count()).toBe('0 1');
  });

  it('counts work in worktrees and repositories inside a repository, ignored or not, once', () => {
    git('init', '-q', '-b', 'main');
    writeFileSync(join(repo, '.gitignore'), '.worktrees\n');
    commit('one');
    push();

    git('worktree', 'add', '-q', '.worktrees/feature', '-b', 'feature');
    git('worktree', 'add', '-q', '../beside', '-b', 'beside');

    expect(count()).toBe('0 0');

    writeFileSync(join(repo, '.worktrees/feature/new.ts'), '');

    expect(count()).toBe('1 0');

    commit('two');

    expect(count()).toBe('1 1');

    const nested = join(repo, 'vendor/lib');

    mkdirSync(nested, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: nested, stdio: 'pipe' });
    writeFileSync(join(nested, 'lib.js'), '');

    expect(count()).toBe('2 1');
    expect(count(repo)).toBe('2 1');
  });

  it("counts a detached worktree's commits, and none for a tag its remote has", () => {
    git('init', '-q', '-b', 'main');
    commit('one');
    push();
    git('checkout', '-q', '-b', 'release');
    commit('two');
    git('tag', 'v1');
    git('push', '-q', 'origin', 'v1');
    git('checkout', '-q', 'main');
    git('branch', '-qD', 'release');

    expect(count()).toBe('0 0');

    git('worktree', 'add', '-q', '--detach', '../beside');
    writeFileSync(join(workdir, 'beside/three'), '');
    git('-C', '../beside', 'add', '-A');
    git('-C', '../beside', 'commit', '-qm', 'three');

    expect(count()).toBe('0 1');
  });

  it('adds up every repository, and fails when one cannot be read', () => {
    git('init', '-q', '-b', 'main');
    commit('one');

    const other = join(workdir, 'other');

    mkdirSync(other);
    execFileSync('git', ['init', '-q'], { cwd: other, stdio: 'pipe' });
    writeFileSync(join(other, 'new.txt'), '');

    expect(count()).toBe('1 1');

    writeFileSync(join(other, '.git/HEAD'), 'broken');

    expect(() => count()).toThrow();
  });

  it('fails when an image has no `find`, or a folder cannot be read', () => {
    writeFileSync(join(workdir, 'notes.txt'), '');

    const bin = join(root, 'bin');

    mkdirSync(bin);

    for (const name of readdirSync('/usr/bin')) {
      if (name !== 'find') symlinkSync(join('/usr/bin', name), join(bin, name));
    }

    expect(() => count(workdir, { PATH: bin })).toThrow();

    writeFileSync(join(bin, 'find'), '#!/bin/sh\n/usr/bin/find "$@"\nexit 1\n', { mode: 0o755 });

    expect(() => count(workdir, { PATH: bin })).toThrow();
  });
});
