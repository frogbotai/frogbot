import { toProblem } from '../../errors/toProblem.js';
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

/**
 * Reads the workspace and immediate checkout instructions for the chat. Preparing an opted-in environment must succeed
 * before the model runs, except for someone who may not use the chat's VM: their turn runs without it. Once the VM is
 * ready, a missing or unreadable file is still optional.
 */
export async function loadRepoContext({
  req,
  chatId,
  overrideAccess,
  appSkills,
  prepare,
  signal,
}: {
  req: FrogBotRequest;
  chatId: number | string;
  overrideAccess: boolean;
  appSkills: readonly SkillConfig[];
  prepare?: () => Promise<string>;
  signal?: AbortSignal;
}): Promise<TurnContext['repo']> {
  signal?.throwIfAborted();

  let id: string | undefined;

  if (prepare) {
    try {
      id = await untilAborted(prepare(), signal);
    } catch (error) {
      signal?.throwIfAborted();

      if (toProblem(error).code !== 'auth.forbidden') throw error;

      logSkipped(req, 'instructions', error);

      return undefined;
    }
  }

  signal?.throwIfAborted();

  try {
    const target = id
      ? { req, overrideAccess, id }
      : await untilAborted(runningChatVM({ req, agent: { chatId }, overrideAccess }), signal);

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
