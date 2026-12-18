import type {
  Access,
  AccessArgs,
  AnyArtifactKind,
  CollectionBeforeDeleteHook,
  CollectionConfig,
  DocID,
  FrogBotRequest,
} from 'frogbot';
import { createFolderField } from 'frogbot';
import { ARTIFACT_DETACH_CHAT_CONTEXT_KEY } from 'frogbot/internal';
import type { Where } from 'payload';

import { canEditFolder, driveFilter } from './access.js';
import { driveFields, numericParent } from './collections.js';
import {
  type DriveItemDoc,
  type DriveRuntime,
  driveUser,
  relationId,
  trimPeople,
} from './runtime.js';
import type { DriveArtifactKindInfo, DriveArtifactPreview } from './types.js';
import { hasAccessToAll } from './visible.js';

type AccessResult = boolean | Where;

function either(a: AccessResult, b: AccessResult): AccessResult {
  if (a === true || b === true) return true;

  if (a === false) return b;

  if (b === false) return a;

  return { or: [a, b] };
}

async function ownedBy(runtime: DriveRuntime, req: FrogBotRequest): Promise<AccessResult> {
  if (await hasAccessToAll(runtime, req)) return true;

  const me = driveUser(runtime, req);

  return me === undefined ? false : { owner: { equals: me } };
}

function driveArtifactAccess(
  runtime: DriveRuntime,
  base: CollectionConfig['access'],
): Record<'create' | 'read' | 'update' | 'delete', Access> {
  const baseRule = (op: 'create' | 'read' | 'update' | 'delete', args: AccessArgs) =>
    base?.[op] ? base[op](args) : false;

  return {
    read: async (args) =>
      either(await baseRule('read', args), await driveFilter(runtime, args.req, 'view')),
    create: async (args) => {
      const data = args.data as Record<string, unknown> | undefined;
      const rawParent = data?.[runtime.folderField];
      const parent = relationId(rawParent);

      if (rawParent != null && parent === undefined) return false;

      if (parent !== undefined && !(await canEditFolder(runtime, args.req, parent))) {
        return false;
      }

      if (data?.chat !== undefined && data.chat !== null) {
        return baseRule('create', args);
      }

      return Boolean(driveUser(runtime, args.req));
    },
    update: async (args) => {
      const data = args.data as Record<string, unknown> | undefined;
      const target = data?.[runtime.folderField];

      if (target !== undefined && target !== null) {
        const parent = relationId(target);

        if (parent === undefined) return false;

        if (!(await canEditFolder(runtime, args.req, parent))) return false;
      }

      const driveEdit = await driveFilter(runtime, args.req, 'edit');

      if (args.id === undefined) return driveEdit;

      return either(await baseRule('update', args), driveEdit);
    },
    delete: async (args) => {
      const driveDelete = await ownedBy(runtime, args.req);

      if (args.id === undefined) return driveDelete;

      return either(await baseRule('delete', args), driveDelete);
    },
  };
}

/**
 * Adopts `frogbot-chat-artifacts` into Drive: attaches Payload's folder relationship (`_h_folders`),
 * trash, and Drive sharing fields/access so artifacts (Documents, Pages, Slides, or custom kinds)
 * live inside Drive folders in place and inherit folder permissions.
 */
export function withDriveArtifacts(
  runtime: DriveRuntime,
  collection: CollectionConfig,
  kinds: readonly AnyArtifactKind[],
): CollectionConfig {
  runtime.artifactsSlug = collection.slug;
  runtime.artifactKinds = kinds;

  const hooks = collection.hooks ?? {};
  const access = driveArtifactAccess(runtime, collection.access);

  runtime.access.artifact = access;

  return {
    ...collection,
    trash: true,
    access: { ...collection.access, ...access },
    fields: [
      ...collection.fields,
      createFolderField({ relationTo: runtime.foldersSlug }),
      ...driveFields(runtime, 'artifact'),
    ],
    hooks: {
      ...hooks,
      beforeValidate: [
        ...(hooks.beforeValidate ?? []),
        ({ data, req }) => numericParent(runtime, req, data),
      ],
      beforeChange: [
        ...(hooks.beforeChange ?? []),
        ({ data, operation, originalDoc, req }) => {
          const original =
            operation === 'update' ? (originalDoc as DriveItemDoc | undefined) : undefined;

          const owner =
            operation === 'create'
              ? (driveUser(runtime, req) ?? relationId(data.owner))
              : (relationId(original?.owner) ?? driveUser(runtime, req));

          return {
            ...data,
            owner: owner ?? null,
          };
        },
      ],
      afterRead: [
        ...(hooks.afterRead ?? []),
        ({ doc }) => trimPeople(runtime, doc as Record<string, unknown>),
      ],
    },
  };
}

/**
 * Runs before chat deletion cascades to `frogbot-chat-artifacts`: any artifact owned in Drive,
 * filed in a folder, or shared in Drive is detached (`chat: null`) instead of deleted so deleting a
 * chat never destroys saved Slide decks, Documents, or Pages.
 */
export function detachDriveArtifacts(runtime: DriveRuntime): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    if (!runtime.artifactsSlug) return;

    const { docs } = await req.frogbot.find({
      collection: runtime.artifactsSlug,
      where: {
        and: [
          { chat: { equals: id } },
          {
            or: [
              { [runtime.folderField]: { exists: true } },
              { owner: { exists: true } },
              { everyone: { exists: true } },
            ],
          },
        ],
      },
      select: { id: true },
      depth: 0,
      trash: true,
      pagination: false,
      overrideAccess: true,
      req,
    });

    if (docs.length === 0) return;

    req.context[ARTIFACT_DETACH_CHAT_CONTEXT_KEY] = true;

    try {
      for (const doc of docs) {
        await req.frogbot.update({
          collection: runtime.artifactsSlug,
          id: (doc as { id: DocID }).id,
          data: { chat: null },
          depth: 0,
          overrideAccess: true,
          req,
        });
      }
    } finally {
      delete req.context[ARTIFACT_DETACH_CHAT_CONTEXT_KEY];
    }
  };
}

/** Returns starter content for creating a standalone artifact of `kind` in Drive, or `undefined`. */
export function starterContentForKind(kind: AnyArtifactKind): unknown {
  if (kind.defaultContent) return kind.defaultContent();

  const stringAttempt = kind.content.safeParse('');

  if (stringAttempt.success) return stringAttempt.data;

  if (kind.slug === 'slides') {
    const starterDeck = {
      v: 5,
      size: '16:9',
      slides: [
        {
          id: 'cover',
          html: '<section id="cover" style="background:#0f172a;color:#f8fafc;padding:128px;display:flex;flex-direction:column;justify-content:center;gap:24px"><h1 style="font-size:88px;line-height:1.08;margin:0">Untitled presentation</h1><p style="font-size:32px;opacity:0.75;margin:0">Edit slides here or ask an agent to build your deck.</p></section>',
        },
      ],
    };

    const parsed = kind.content.safeParse(starterDeck);

    if (parsed.success) return parsed.data;
  }

  return undefined;
}

/** Summarizes registered artifact kinds for `GET /api/drive/config`. */
export function describeArtifactKinds(runtime: DriveRuntime): DriveArtifactKindInfo[] {
  return runtime.artifactKinds.map((kind) => ({
    slug: kind.slug,
    label: kind.label,
    ...(kind.icon ? { icon: kind.icon } : {}),
    canCreate: starterContentForKind(kind) !== undefined,
  }));
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTagText(html: string, tag: string): string | undefined {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html);

  if (!match?.[1]) return undefined;

  const text = stripTags(match[1]);

  return text || undefined;
}

function extractBackground(html: string): string | undefined {
  const sectionTag = /<section\b[^>]*>/i.exec(html)?.[0];

  if (!sectionTag) return undefined;

  const style = /style\s*=\s*["']([^"']+)["']/i.exec(sectionTag)?.[1];

  if (!style) return undefined;

  const bg = /background(?:-color)?\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim();

  if (!bg || bg.length > 160 || /url\s*\(/i.test(bg)) return undefined;

  return bg;
}

/** Extracts lightweight visual preview metadata for a Drive grid card from an artifact's content. */
export function extractArtifactPreview(
  kind: string,
  content: unknown,
): DriveArtifactPreview | null {
  if (kind === 'slides' && typeof content === 'object' && content !== null) {
    const slides = (content as { slides?: unknown }).slides;

    if (Array.isArray(slides)) {
      const first = slides[0] as { html?: unknown; title?: unknown } | undefined;
      const html = typeof first?.html === 'string' ? first.html : '';
      const headline =
        (typeof first?.title === 'string' && first.title.trim()) ||
        (html
          ? (extractTagText(html, 'h1') ?? extractTagText(html, 'h2') ?? extractTagText(html, 'h3'))
          : undefined);

      const background = html ? extractBackground(html) : undefined;

      return {
        kind: 'slides',
        slideCount: slides.length,
        ...(headline ? { headline: headline.slice(0, 120) } : {}),
        ...(background ? { background } : {}),
      };
    }
  }

  if (kind === 'document' && typeof content === 'string') {
    const snippet = content
      .replace(/^#+\s*/gm, '')
      .replace(/[*_`~[\]()>#-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

    return { kind: 'document', ...(snippet ? { snippet } : {}) };
  }

  if (kind === 'page' && typeof content === 'string') {
    const title =
      extractTagText(content, 'title') ??
      extractTagText(content, 'h1') ??
      extractTagText(content, 'h2');

    return { kind: 'page', ...(title ? { title: title.slice(0, 120) } : {}) };
  }

  return { kind: 'generic' };
}
