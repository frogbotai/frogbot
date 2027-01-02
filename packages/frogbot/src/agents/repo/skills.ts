import { posix } from 'node:path';

import { parse } from 'yaml';

import type { SkillLookup } from '../../skills/tools.js';
import type { SkillConfig, SkillResource } from '../../skills/types.js';
import type { ToolCtx } from '../../tools/types.js';
import { isRecord } from '../../utilities/isRecord.js';
import { fenceRepoText } from './fence.js';
import { entriesOf, logSkipped, readText, type RepoTarget } from './files.js';
import { runningChatVM } from './vm.js';

/** The folders repo skills live in, in the order a clashing id is taken from. */
export const SKILL_FOLDERS = ['.agents/skills', '.claude/skills'] as const;

/** A skill from the repo. The model is never offered one whose `disable-model-invocation` is on. */
export type RepoSkill = { skill: SkillConfig; invocable: boolean };

const FRONT_MATTER = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[^\S\r\n]*(?:\r?\n|$)/;

function flag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;

  return (
    typeof value === 'string' && ['true', 'yes', 'on', '1'].includes(value.trim().toLowerCase())
  );
}

async function filesUnder(target: RepoTarget, folder: string, prefix = ''): Promise<string[]> {
  const entries = await entriesOf(target, posix.join(folder, prefix));
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;

      return entry.type === 'directory'
        ? filesUnder(target, folder, path)
        : Promise.resolve([path]);
    }),
  );

  return nested.flat().sort();
}

function resourcesOf(target: RepoTarget, folder: string): () => Promise<SkillResource[]> {
  return async () =>
    (await filesUnder(target, folder))
      .filter((path) => path !== 'SKILL.md')
      .map((path) => ({
        path,
        content: async () => {
          const text = await readText(target, posix.join(folder, path));

          if (text === undefined) {
            throw new Error(`Resource '${path}' is gone, or larger than 1 MiB.`);
          }

          return fenceRepoText(text);
        },
      }));
}

/** A `SKILL.md`'s front matter and body, or `undefined` when its front matter isn't YAML. */
export function parseSkillFile(
  text: string,
): { description?: string; invocable: boolean; body: string } | undefined {
  const match = FRONT_MATTER.exec(text);
  let data: unknown = {};

  if (match) {
    try {
      data = parse(match[1] ?? '') ?? {};
    } catch {
      return undefined;
    }
  }

  const fields = isRecord(data) ? data : {};
  const description =
    typeof fields.description === 'string' && fields.description.trim()
      ? fields.description.trim()
      : undefined;

  return {
    ...(description ? { description } : {}),
    invocable: !flag(fields['disable-model-invocation']),
    body: match ? text.slice(match[0].length) : text,
  };
}

async function skillAt(
  target: RepoTarget,
  folder: string,
  id: string,
): Promise<RepoSkill | undefined> {
  const path = posix.join(folder, id);
  const text = await readText(target, posix.join(path, 'SKILL.md'));

  if (text === undefined) return undefined;

  const parsed = parseSkillFile(text);

  if (!parsed) {
    logSkipped(target.req, `skill '${path}'`, new Error('its front matter is not valid YAML.'));

    return undefined;
  }

  return {
    skill: {
      slug: id,
      ...(parsed.description ? { description: parsed.description } : {}),
      instructions: fenceRepoText(parsed.body),
      resources: resourcesOf(target, path),
    },
    invocable: parsed.invocable,
  };
}

async function skillOrSkip(
  target: RepoTarget,
  folder: string,
  id: string,
): Promise<RepoSkill | undefined> {
  try {
    return await skillAt(target, folder, id);
  } catch (error) {
    logSkipped(target.req, `skill '${posix.join(folder, id)}'`, error);

    return undefined;
  }
}

async function folderEntries(target: RepoTarget, folder: string) {
  try {
    return await entriesOf(target, folder);
  } catch (error) {
    logSkipped(target.req, `skills in '${folder}'`, error);

    return [];
  }
}

/**
 * The skills in `.agents/skills/<id>/SKILL.md`, then `.claude/skills/<id>/SKILL.md`; the first with an id wins, as in
 * OpenCode. A skill,
 * or a folder, that can't be read is logged and skipped. A skill's body and resources come back fenced as repo text.
 */
export async function repoSkills(target: RepoTarget): Promise<RepoSkill[]> {
  const found = await Promise.all(
    SKILL_FOLDERS.map(async (folder) => {
      const entries = await folderEntries(target, folder);
      const skills = await Promise.all(
        entries
          .filter(({ type }) => type !== 'file')
          .map(({ name }) => skillOrSkip(target, folder, name)),
      );

      return skills.flatMap((skill) => (skill ? [skill] : []));
    }),
  );

  const seen = new Set<string>();

  return found.flat().filter(({ skill }) => !seen.has(skill.slug) && seen.add(skill.slug));
}

/** The repo skills the model may use beside the app's own, whose ids win. */
export function offeredSkills(
  skills: readonly RepoSkill[],
  app: readonly SkillConfig[],
): SkillConfig[] {
  const appIds = new Set(app.map(({ slug }) => slug));

  return skills.flatMap(({ skill, invocable }) =>
    invocable && !appIds.has(skill.slug) ? [skill] : [],
  );
}

/**
 * The app's skills, then the skills of the chat's repo that no app skill shares an id with, read once per run. A paused
 * or stopped VM is started first, as the coding tools do, except for a call that names an app skill, which never touches
 * the VM. Before the chat has a VM only the app's skills are found, and the repo is read again on the next call.
 */
export function withRepoSkills(app: readonly SkillConfig[]): SkillLookup {
  const runs = new WeakMap<object, Map<string, Promise<readonly SkillConfig[]>>>();

  async function read(ctx: ToolCtx): Promise<readonly SkillConfig[] | undefined> {
    const target = await runningChatVM({ ...ctx, wake: true });

    if (!target) return undefined;

    return [...app, ...offeredSkills(await repoSkills(target), app)];
  }

  return async (ctx, skill) => {
    if (skill !== undefined && app.some(({ slug }) => slug === skill)) return app;

    const byRun = runs.get(ctx.req) ?? new Map<string, Promise<readonly SkillConfig[]>>();
    const cached = byRun.get(ctx.agent.runId);

    if (cached) return cached;

    runs.set(ctx.req, byRun);

    const attempt = read(ctx).then(
      (skills) => {
        if (skills) return skills;

        byRun.delete(ctx.agent.runId);

        return app;
      },
      (error: unknown) => {
        byRun.delete(ctx.agent.runId);
        logSkipped(ctx.req, 'skills', error);

        return app;
      },
    );

    byRun.set(ctx.agent.runId, attempt);

    return attempt;
  };
}
