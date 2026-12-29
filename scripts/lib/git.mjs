import { spawnSync } from 'node:child_process';

import { PLAIN_ENV } from './workspace.mjs';

export function git(root, args) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: PLAIN_ENV,
    maxBuffer: 256 * 1024 * 1024,
  });

  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${(result.stderr ?? '').split('\n')[0]}`);
  }

  return result.stdout ?? '';
}

export function lines(text) {
  return text.split('\n').filter(Boolean);
}

export function changedFiles(root) {
  const base = git(root, ['merge-base', 'main', 'HEAD']).trim();
  const changed = lines(git(root, ['diff', '--name-only', base]));
  const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard']));

  return [...new Set([...changed, ...untracked])].sort();
}
