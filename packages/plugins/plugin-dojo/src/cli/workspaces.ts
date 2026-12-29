import type { VerbFlag, VerbInput } from './command.js';
import type { DojoClient } from './dojo.js';
import { dojoList } from './dojo.js';
import { DojoStop } from './error.js';
import type { DojoIO } from './io.js';
import { dojoProgram, say } from './io.js';

export type Workspace = { id: string | number; name: string; slug: string };

/** `--workspace <slug>`, for a verb that works in one workspace. */
export const workspaceFlag: VerbFlag = {
  type: 'string',
  value: 'slug',
  help: 'The workspace. Needed when you are in more than one.',
};

/** Every workspace the signed-in person is in. */
export async function listWorkspaces(dojo: DojoClient): Promise<Workspace[]> {
  return dojoList<Workspace>(dojo, '/api/workspaces?depth=0&limit=100', {
    what: "Couldn't list your workspaces",
  });
}

/**
 * The workspace a first deploy creates the app in: `slug`, the only one, or the person's pick. With none, says how to
 * make one and, with a TTY, reads them again when the person has.
 */
export async function chooseWorkspace({
  dojo,
  io,
  slug,
}: {
  dojo: DojoClient;
  io: DojoIO;
  slug?: string;
}): Promise<Workspace> {
  const create = `${dojo.url}/collections/workspaces/create`;

  for (let shown = false; ; shown = true) {
    const workspaces = await listWorkspaces(dojo);

    if (workspaces.length > 0) return pickWorkspace({ workspaces, slug, io });

    if (!io.isTTY) {
      throw new DojoStop(
        `Your Dojo account has no workspace yet. Create one with ${dojoProgram(io.program)} workspaces create <name>, then rerun.`,
      );
    }

    if (!shown) {
      say(io, '[frogbot] Your Dojo account has no workspace yet. Create one here, then come back:');
      say(io, create);
      io.openBrowser(create);
    }

    if (!(await io.prompts.confirm('Created it? Check again'))) {
      throw new DojoStop(
        `No workspace to deploy to. Create one with ${dojoProgram(io.program)} workspaces create <name>, then rerun.`,
      );
    }
  }
}

/**
 * The workspace `slug` names, or the only one; with several and no slug, the person's pick. When the thing worked on
 * lives in one of the person's workspaces (`home.id`), that one, and a `slug` naming another is refused with
 * `home.refuse`.
 */
export async function findWorkspace({
  dojo,
  io,
  slug,
  home,
}: {
  dojo: DojoClient;
  io: DojoIO;
  slug?: string;
  home?: { id: string | number; refuse: (homeSlug: string) => string };
}): Promise<Workspace> {
  const workspaces = await listWorkspaces(dojo);

  if (workspaces.length === 0) {
    throw new DojoStop(
      `You have no workspace yet. Create one with ${dojoProgram(io.program)} workspaces create <name>.`,
    );
  }

  const found = home && workspaces.find(({ id }) => String(id) === String(home.id));

  if (found && slug && slug !== found.slug) throw new DojoStop(home.refuse(found.slug));

  if (found) return found;

  return pickWorkspace({ workspaces, slug, io });
}

/** The workspace `--workspace` names, or the only one; with several and no flag, the person's pick. */
export async function inWorkspace({ io, dojo, text }: VerbInput): Promise<Workspace> {
  return findWorkspace({ dojo: dojo(), io, slug: text('workspace') });
}

async function pickWorkspace({
  workspaces,
  slug,
  io,
}: {
  workspaces: Workspace[];
  slug?: string;
  io: DojoIO;
}): Promise<Workspace> {
  const slugs = workspaces.map((workspace) => workspace.slug).join(', ');

  if (slug) {
    const chosen = workspaces.find((workspace) => workspace.slug === slug);

    if (!chosen) throw new DojoStop(`No workspace "${slug}" in Dojo. Yours: ${slugs}.`);

    return chosen;
  }

  const [only] = workspaces;

  if (!only) throw new DojoStop('No workspace to deploy to.');

  if (workspaces.length === 1) return only;

  if (!io.isTTY) {
    throw new DojoStop(
      `You're in more than one workspace (${slugs}). Rerun with --workspace <slug> to pick one.`,
      2,
    );
  }

  const picked = await io.prompts.select(
    'Which workspace?',
    workspaces.map((workspace) => ({ value: workspace.slug, label: workspace.name })),
  );

  return workspaces.find((workspace) => workspace.slug === picked) ?? only;
}
