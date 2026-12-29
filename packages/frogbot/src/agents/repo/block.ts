import type { SkillConfig } from '../../skills/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { untilAborted } from '../../utilities/untilAborted.js';
import type { TurnContext } from '../context/store.js';
import { REPO_TEXT_RULE, repoTag } from './fence.js';
import { instructionsIn, logSkipped, type RepoFile } from './files.js';
import { formatNested } from './nested.js';
import { checkoutInstructions } from './roots.js';
import { offeredSkills, repoSkills } from './skills.js';
import { runningChatVM } from './vm.js';

/** The root instructions and the listed skills, fenced, or `undefined` when there are neither. */
export function formatRepoBlock({
  root,
  skills,
  tag = repoTag(),
}: {
  root?: RepoFile;
  skills: readonly Pick<SkillConfig, 'slug' | 'description'>[];
  tag?: string;
}): string | undefined {
  const listed = skills.filter(({ description }) => description);

  if (!root && listed.length === 0) return undefined;

  return [
    `<${tag}>`,
    REPO_TEXT_RULE,
    ...(root ? ['', `# ${root.path}`, '', root.text.trimEnd()] : []),
    ...(listed.length === 0
      ? []
      : [
          '',
          "# The repository's skills",
          '',
          'Load one with `load_skill` when the task matches it.',
          '',
          ...listed.map(({ slug, description }) => `- ${slug}: ${description}`),
        ]),
    `</${tag}>`,
  ].join('\n');
}

/** Reads workspace and checkout instructions and skills from a running chat VM. Skips missing or unreadable files. */
export async function loadRepoContext({
  req,
  chatId,
  overrideAccess,
  appSkills,
  signal,
}: {
  req: FrogBotRequest;
  chatId: number | string;
  overrideAccess: boolean;
  appSkills: readonly SkillConfig[];
  signal?: AbortSignal;
}): Promise<TurnContext['repo']> {
  signal?.throwIfAborted();

  try {
    const target = await untilAborted(
      runningChatVM({ req, agent: { chatId }, overrideAccess }),
      signal,
    );

    if (!target) return undefined;

    signal?.throwIfAborted();

    const [root, skills, checkouts] = await untilAborted(
      Promise.all([
        instructionsIn(target, ''),
        repoSkills(target),
        checkoutInstructions(target, signal),
      ]),
      signal,
    );

    const workspace = formatRepoBlock({
      ...(root ? { root } : {}),
      skills: offeredSkills(skills, appSkills),
    });

    const text = [workspace, ...checkouts.map(formatNested)].filter(Boolean).join('\n\n');

    if (!text) return undefined;

    return checkouts.length === 0
      ? { text }
      : { text, checkouts: checkouts.map(({ path, sha256 }) => ({ path, sha256 })) };
  } catch (error) {
    signal?.throwIfAborted();
    logSkipped(req, 'instructions', error);

    return undefined;
  }
}
