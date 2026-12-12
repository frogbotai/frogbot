import { createDataloaderCacheKey } from 'payload';

import type { CollectionConfig } from '../../../collections/config/types.js';
import { flattenTopLevelFields } from '../../../seams/config.js';
import { toPayloadRequest } from '../../../seams/request.js';
import type { FrogBotRequest } from '../../../types/request.js';
import type { Block, Field, FieldHook, TextField } from '../../config/types.js';
import { AVATAR_FILES_PLACEHOLDER, type AvatarKind } from './index.js';

export const AVATAR_URL_FIELD = 'avatarURL';

export type ResolveAvatarFieldsArgs = {
  blocks?: Block[];
  collections: CollectionConfig[];
  files?: { slug: string };
};

type FileDoc = { thumbnailURL?: unknown; url?: unknown };

type RecordID = number | string;

function isAvatar(field: Field): boolean {
  const admin = 'admin' in field ? (field.admin as { custom?: unknown } | undefined) : undefined;
  const custom = admin?.custom as { frogbot?: { kind?: Partial<AvatarKind> } } | undefined;

  return custom?.frogbot?.kind?.type === 'avatar';
}

function fieldName(field: Field): string {
  return 'name' in field && typeof field.name === 'string' ? field.name : '';
}

function childFieldLists(field: Field): Field[][] {
  if (field.type === 'tabs') return field.tabs.map((tab) => tab.fields);

  if (field.type === 'blocks') {
    return field.blocks.filter((block) => typeof block !== 'string').map((block) => block.fields);
  }

  return 'fields' in field && Array.isArray(field.fields) ? [field.fields] : [];
}

function rejectNested(fields: Field[], where: string): void {
  for (const field of fields) {
    if (isAvatar(field)) {
      throw new Error(
        `[frogbot] avatarField "${fieldName(field)}" must be a top-level field of the users collection; found in ${where}`,
      );
    }

    for (const children of childFieldLists(field)) rejectNested(children, where);
  }
}

function isLayout(field: Field): boolean {
  return (
    field.type === 'row' ||
    field.type === 'collapsible' ||
    (field.type === 'group' && !fieldName(field))
  );
}

function mapTopLevel(fields: Field[], where: string, visit: (field: Field) => Field): Field[] {
  return fields.map((field) => {
    if (isAvatar(field)) return visit(field);

    if (isLayout(field) && 'fields' in field) {
      return { ...field, fields: mapTopLevel(field.fields, where, visit) };
    }

    if (field.type === 'tabs') {
      return {
        ...field,
        tabs: field.tabs.map((tab) => {
          if ('name' in tab && tab.name) {
            rejectNested(tab.fields, where);

            return tab;
          }

          return { ...tab, fields: mapTopLevel(tab.fields, where, visit) };
        }),
      };
    }

    for (const children of childFieldLists(field)) rejectNested(children, where);

    return field;
  });
}

function pictureURL(file: unknown): null | string {
  if (!file || typeof file !== 'object') return null;

  const { thumbnailURL, url } = file as FileDoc;

  if (typeof thumbnailURL === 'string' && thumbnailURL) return thumbnailURL;

  return typeof url === 'string' && url ? url : null;
}

type LoadFileArgs = {
  currentDepth?: number;
  depth?: number;
  draft?: boolean;
  id: RecordID;
  overrideAccess?: boolean;
  req: FrogBotRequest;
  showHiddenFields?: boolean;
  slug: string;
};

function loadFile({
  currentDepth = 1,
  depth = 0,
  draft,
  id,
  overrideAccess,
  req,
  showHiddenFields,
  slug,
}: LoadFileArgs): Promise<unknown> {
  const payloadReq = toPayloadRequest(req);

  return payloadReq.payloadDataLoader.load(
    createDataloaderCacheKey({
      collectionSlug: slug,
      currentDepth: currentDepth + 1,
      depth,
      docID: id,
      draft: draft!,
      fallbackLocale: payloadReq.fallbackLocale!,
      locale: payloadReq.locale!,
      overrideAccess: overrideAccess!,
      select: payloadReq.payload.collections[slug]?.config.defaultPopulate,
      showHiddenFields: showHiddenFields!,
      transactionID: payloadReq.transactionID!,
    }),
  );
}

function avatarURLField({ field, slug }: { field: Field; slug: string }): TextField {
  const name = fieldName(field);
  const read = 'access' in field ? field.access?.read : undefined;

  const afterRead: FieldHook = async ({
    currentDepth,
    depth,
    draft,
    overrideAccess,
    req,
    showHiddenFields,
    siblingData,
  }) => {
    const value = (siblingData as Record<string, unknown> | undefined)?.[name];

    if (value === null || value === undefined || value === '') return null;

    if (typeof value === 'object') return pictureURL(value);

    if (typeof value !== 'number' && typeof value !== 'string') return null;

    try {
      return pictureURL(
        await loadFile({
          currentDepth,
          depth,
          draft,
          id: value,
          overrideAccess,
          req,
          showHiddenFields,
          slug,
        }),
      );
    } catch {
      return null;
    }
  };

  return {
    name: AVATAR_URL_FIELD,
    type: 'text',
    virtual: true,
    ...(read ? { access: { read } } : {}),
    admin: { hidden: true, readOnly: true },
    hooks: { afterRead: [afterRead] },
  };
}

/**
 * Points each `avatarField()` at the files collection and adds the read-only `avatarURL` beside
 * it. A field kind can't see the config, so this runs once the files collection is known.
 */
export function resolveAvatarFields({
  blocks = [],
  collections,
  files,
}: ResolveAvatarFieldsArgs): CollectionConfig[] {
  for (const block of blocks) rejectNested(block.fields, `block "${block.slug}"`);

  return collections.map((collection) => {
    const found: Field[] = [];
    const where = `an array, blocks, named group or named tab in collection "${collection.slug}"`;

    const fields = mapTopLevel(collection.fields, where, (field) => {
      found.push(field);

      return { ...field, relationTo: files?.slug ?? AVATAR_FILES_PLACEHOLDER } as Field;
    });

    const [avatar] = found;

    if (!avatar) return collection;

    const fail = (problem: string) =>
      new Error(
        `[frogbot] avatarField "${fieldName(avatar)}" in collection "${collection.slug}": ${problem}`,
      );

    if (found.length > 1) {
      throw fail(`a collection takes one avatarField, found ${found.map(fieldName).join(', ')}`);
    }

    if (!collection.auth) throw fail('it goes on an auth collection, such as users');

    if (!files) throw fail('the app has no files collection. Mark one collection `file: true`');

    const taken = flattenTopLevelFields(collection.fields).some(
      (field) => 'name' in field && field.name === AVATAR_URL_FIELD,
    );

    if (taken) throw fail(`"${AVATAR_URL_FIELD}" is already used by another field`);

    return {
      ...collection,
      fields: [...fields, avatarURLField({ field: avatar, slug: files.slug })],
    };
  });
}
