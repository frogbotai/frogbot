import type { VerbFlag, VerbInput } from '../command.js';
import type { DojoClient } from '../dojo.js';
import { dojoJSON, dojoList, segment } from '../dojo.js';
import { ShareError } from '../error.js';
import { count } from '../format.js';
import { dojoProgram } from '../io.js';
import { whereEquals } from './resolve.js';

type TrashedApp = { id: string | number; name: string; slug: string };

/** `--purge-trash` on a delete that Dojo refuses while apps in Trash remain. */
export const purgeTrashFlag = (what: 'workspace' | 'project'): VerbFlag => ({
  type: 'boolean',
  help: `First delete this ${what}'s apps in Trash for good. Apps outside Trash still block the delete.`,
});

async function trashedApps(
  dojo: DojoClient,
  field: 'workspace' | 'project',
  id: string | number,
  name: string,
  program: string,
): Promise<TrashedApp[]> {
  const apps = await dojoList<TrashedApp & { deletedAt?: string | null }>(
    dojo,
    `/api/apps?depth=0&limit=100&trash=true&${whereEquals(field, id)}`,
    { what: `Couldn't list the apps of ${name}` },
  );

  const live = apps.filter(({ deletedAt }) => !deletedAt).map(({ slug }) => slug);

  if (live.length > 0) {
    throw new ShareError(
      `${name} still holds ${count(live.length, 'app')} outside Trash (${live.join(', ')}), so nothing was deleted. Move each with ${program} apps move or delete it with ${program} apps delete, then rerun with --purge-trash.`,
    );
  }

  return apps.map(({ id: appId, name: appName, slug }) => ({ id: appId, name: appName, slug }));
}

function purgeNotice(apps: TrashedApp[]): string {
  return apps.length
    ? ` ${count(apps.length, 'app')} in Trash (${apps.map(({ slug }) => slug).join(', ')}) ${apps.length === 1 ? 'is' : 'are'} deleted for good first, even if apps you can't see still block the delete.`
    : '';
}

async function purgeApps(dojo: DojoClient, apps: TrashedApp[]): Promise<void> {
  for (const [index, app] of apps.entries()) {
    await purgeOne(dojo, app).catch((error: unknown) => {
      const gone = apps.slice(0, index).map(({ slug }) => slug);

      if (!(error instanceof ShareError) || gone.length === 0) throw error;

      throw error.withNote(`Already deleted for good: ${gone.join(', ')}. Rerun to carry on.`, {
        purged: gone,
      });
    });
  }
}

async function purgeOne(dojo: DojoClient, app: TrashedApp): Promise<void> {
  await dojoJSON<{ deleted: boolean }>(dojo, `/api/apps/${segment(app.id)}/delete-permanently`, {
    method: 'POST',
    body: { name: app.name.trim() },
    what: `Dojo couldn't delete ${app.slug} for good`,
    needs: 'Admin access to the app',
  });
}

async function namingPurge<T>(
  purged: string[] | undefined,
  program: string,
  send: () => Promise<T>,
): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof ShareError)) throw error;

    const gone = purged?.length ? `Already deleted for good from Trash: ${purged.join(', ')}.` : '';
    const left =
      error.status !== 409
        ? ''
        : purged
          ? `The apps left are ones you can't see: their Admins can move them with ${program} apps move or delete them with ${program} apps delete, then rerun.`
          : `Rerun with --purge-trash to delete its apps in Trash for good first; apps outside Trash need ${program} apps move or ${program} apps delete.`;

    const next = [gone, left].filter(Boolean).join(' ');

    if (!next) throw error;

    throw error.withNote(next, { purged: purged?.length ? purged : undefined });
  }
}

/** Deletes a workspace or project after asking. With `--purge-trash`, deletes its trashed apps for good first. */
export async function deleteWithPurge(
  { io, dojo, confirm, values }: VerbInput,
  {
    field,
    id,
    name,
    question,
    send,
  }: {
    field: 'workspace' | 'project';
    id: string | number;
    name: string;
    question: string;
    send: () => Promise<unknown>;
  },
): Promise<string[]> {
  const purging = values['purge-trash'] === true;
  const program = dojoProgram(io.program);
  const apps = purging ? await trashedApps(dojo(), field, id, name, program) : [];
  const purged = apps.map(({ slug }) => slug);

  await confirm(`${question}${purgeNotice(apps)}`);
  await purgeApps(dojo(), apps);
  await namingPurge(purging ? purged : undefined, program, send);

  return purged;
}

/** The output line that names what `--purge-trash` deleted for good. */
export function purgedLine(purged: string[]): string[] {
  return purged.length ? [`[frogbot] Deleted for good from Trash: ${purged.join(', ')}.`] : [];
}
