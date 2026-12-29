import type { RenderServerComponent } from '@frogbotai/ui/admin/rsc';

import { commentsCustomKey } from '../fields/comments.js';
import type { CommentsTarget } from '../shared.js';
import type { CommentsConfig } from '../types.js';

type RenderArgs = Parameters<typeof RenderServerComponent>[0];

export type Doc = Record<string, unknown> & { id: number | string };

export type AvatarSetting =
  'default' | 'gravatar' | { Component: RenderArgs['Component'] } | undefined;

/** The parts of `req.frogbot` the comments components read. */
export type CommentsFrogBot = {
  collections: Record<string, { config: { admin?: { useAsTitle?: string } } } | undefined>;
  config: { custom?: Record<string, unknown> };
  find: (args: {
    collection: string;
    depth: number;
    limit: number;
    overrideAccess: false;
    req: unknown;
    sort: string;
    where: Record<string, unknown>;
  }) => Promise<{ docs: Doc[] }>;
  findByID: (args: {
    collection: string;
    depth: number;
    disableErrors: true;
    id: number | string;
    overrideAccess: false;
    req: unknown;
  }) => Promise<Doc | null>;
};

/**
 * The admin's avatar setting and import map, which `req.frogbot` doesn't carry yet (#1333). Only
 * `RecordComments` reads them, to render a custom `admin.avatar` component.
 */
export type CommentsAvatars = {
  config: { admin?: { avatar?: AvatarSetting } };
  /** Unset until Payload has loaded the admin once. */
  importMap?: RenderArgs['importMap'];
};

/** The request the comments components read with: `req.frogbot` and the signed-in user. */
export type CommentsRequest = {
  frogbot: CommentsFrogBot;
  payload?: CommentsAvatars;
  user?: ({ id: number | string } & Record<string, unknown>) | null;
};

/**
 * Where a record's comments live, read with the signed-in user's access: the plugin's config,
 * the comments target and the body field's schema path. `null` when there's no user, the
 * collection has no comments, or the user can't read the record.
 */
export async function commentsTarget({
  collection,
  id,
  req,
}: {
  collection: string;
  id: number | string;
  req: CommentsRequest;
}): Promise<{ options: CommentsConfig; schemaPath: string; target: CommentsTarget } | null> {
  const { frogbot, user } = req;
  const options = frogbot.config.custom?.[commentsCustomKey] as CommentsConfig | undefined;
  const bodyField = options?.bodies[collection];

  if (!user || !options || !bodyField) return null;

  const record = await frogbot
    .findByID({ collection, depth: 0, disableErrors: true, id, overrideAccess: false, req })
    .catch(() => null);

  if (!record) return null;

  const since = typeof record.createdAt === 'string' ? record.createdAt : undefined;
  const titleField = frogbot.collections[options.userSlug]?.config.admin?.useAsTitle;

  return {
    options,
    schemaPath: `collection.${options.commentsSlug}.${bodyField}`,
    target: { collection, commentsSlug: options.commentsSlug, documentId: id, since, titleField },
  };
}
