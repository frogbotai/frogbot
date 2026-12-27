import type { FrogBotRequest } from 'frogbot';

import { run } from './vm';

export type ChangedFile = {
  path: string;
  added: number;
  removed: number;
  diff: string;
};

export type Changes = { branch: string; files: ChangedFile[] };

/** Everything since the branch left `origin`, committed or not, through an index of its own so git's stays as it is. */
const DIFF = `
set -e
index=$(mktemp)
cp "$(git rev-parse --git-path index)" "$index"
export GIT_INDEX_FILE="$index"
git add -A
main=$(git symbolic-ref -q --short refs/remotes/origin/HEAD || echo origin/main)
git branch --show-current
git diff --cached --no-color --no-ext-diff "$(git merge-base HEAD "$main")" | head -c 400000
rm -f "$index"`;

function fileOf(diff: string): ChangedFile {
  const body = diff.slice(diff.indexOf('\n@@') + 1).split('\n');

  return {
    path: /^diff --git a\/.* b\/(.*)$/m.exec(diff)?.[1] ?? '',
    added: body.filter((line) => line.startsWith('+')).length,
    removed: body.filter((line) => line.startsWith('-')).length,
    diff: diff.includes('\n@@') ? body.join('\n') : '',
  };
}

export async function changesIn(
  req: FrogBotRequest,
  id: string,
): Promise<Changes> {
  const printed = await run(req, id, DIFF);
  const end = printed.indexOf('\n');

  return {
    branch: printed.slice(0, end),
    files: printed
      .slice(end + 1)
      .split(/^(?=diff --git )/m)
      .filter(Boolean)
      .map(fileOf),
  };
}
