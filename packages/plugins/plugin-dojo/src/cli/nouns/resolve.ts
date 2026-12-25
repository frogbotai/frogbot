import type { DojoClient } from '../dojo.js';
import { dojoJSON, segment } from '../dojo.js';
import { DojoStop } from '../error.js';

/** An app as `GET /api/apps/:app/cli` describes it to its editors and owners. */
export type DojoApp = {
  id: string | number;
  slug: string;
  url: string;
  status?: string;
  /** The id of the live deployment. */
  deployment?: string | number | null;
  started: boolean;
  level?: 'editor' | 'owner';
  /** The id of the workspace the app is in. */
  workspace?: string | number;
};

/** The id of a related document, whether Dojo sent it as an id or populated it. */
export function relationId(value: unknown): string | number | undefined {
  const id = value && typeof value === 'object' && 'id' in value ? value.id : value;

  return typeof id === 'string' || typeof id === 'number' ? id : undefined;
}

/**
 * The app named by slug or id, read with `GET /api/apps/:app/cli`. Refuses digits that are one app's id
 * and another app's slug, unless `ref` is the folder's `linked` app, which is always an id.
 */
export async function findApp(
  dojo: DojoClient,
  ref: string,
  { linked = false }: { linked?: boolean } = {},
): Promise<DojoApp> {
  const app = await dojoJSON<Partial<Omit<DojoApp, 'workspace'>> & { workspace?: unknown }>(
    dojo,
    `/api/apps/${segment(ref)}/cli`,
    {
      what: `Couldn't find the app "${ref}"`,
      needs: 'editor or owner access to the app',
    },
  );

  if ((typeof app.id !== 'string' && typeof app.id !== 'number') || typeof app.slug !== 'string') {
    throw new DojoStop("Couldn't read the app: Dojo sent no id or slug.");
  }

  if (!linked && /^\d+$/.test(ref) && app.slug !== ref) {
    const { docs } = await dojoJSON<{ docs: unknown[] }>(
      dojo,
      `/api/apps?depth=0&limit=1&${whereEquals('slug', ref)}`,
      { what: `Couldn't find the app "${ref}"` },
    );

    if (docs.length > 0) {
      throw new DojoStop(
        `"${ref}" is the id of ${app.slug} and the slug of another app. Name that app by its id.`,
      );
    }
  }

  const workspace = relationId(app.workspace);

  return {
    id: app.id,
    slug: app.slug,
    url: app.url ?? appAddress(app.slug),
    status: app.status,
    deployment: app.deployment,
    started: app.started === true,
    level: app.level,
    ...(workspace !== undefined && { workspace }),
  };
}

/** The item `ref` names by id, or by its name in any case. Refuses a name two items have. */
export function byIdOrName<T extends { id: string | number; name: string }>(
  items: T[],
  ref: string,
  { many, none }: { many: string; none: string },
): T {
  const byId = items.find(({ id }) => String(id) === ref);

  if (byId) return byId;

  const wanted = ref.trim().toLowerCase();
  const named = items.filter(({ name }) => name.trim().toLowerCase() === wanted);
  const [only] = named;

  if (named.length > 1) {
    throw new DojoStop(
      `"${ref}" names ${named.length} ${many} (${named.map(({ id }) => id).join(', ')}). Name one by its id.`,
    );
  }

  if (!only) throw new DojoStop(none);

  return only;
}

/** The live address of an app on Dojo. */
export function appAddress(slug: string): string {
  return `https://${slug}.frogbot.app`;
}

/** Payload's `where` query for one field equal to a value. */
export function whereEquals(field: string, value: string | number): string {
  return `where[${field}][equals]=${encodeURIComponent(String(value))}`;
}
