import { createDataloaderCacheKey } from 'payload';

import type { CollectionConfig } from '../../../collections/config/types.js';
import { flattenTopLevelFields } from '../../../seams/config.js';
import { toPayloadRequest } from '../../../seams/request.js';
import type { FrogBotRequest } from '../../../types/request.js';
import { smallImageURL } from '../../../uploads/smallImage.js';
import type { Block, Field, FieldHook, TabAsField, TextField } from '../../config/types.js';
import { assertTopLevelOnly } from '../assertTopLevelOnly.js';
import { AVATAR_URL_FIELD, isAvatarField } from './select.js';

export type ResolveAvatarFieldsArgs = {
  blocks?: Block[];
  collections: CollectionConfig[];
  files?: { slug: string };
};

type FileDoc = { thumbnailURL?: unknown; url?: unknown };

type PictureURLProps = { file: unknown; req: FrogBotRequest; slug: string };

type RecordID = number | string;

function fieldName(field: Field | TabAsField): string {
  return 'name' in field && typeof field.name === 'string' ? field.name : '';
}

function pointAvatarAt(fields: Field[], relationTo: string): Field[] {
  return fields.map((field) => {
    if (isAvatarField(field)) return { ...field, relationTo } as Field;

    if (field.type === 'tabs') {
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({ ...tab, fields: pointAvatarAt(tab.fields, relationTo) })),
      };
    }

    return 'fields' in field
      ? { ...field, fields: pointAvatarAt(field.fields, relationTo) }
      : field;
  });
}

function pictureURL({ file, req, slug }: PictureURLProps): null | string {
  if (!file || typeof file !== 'object') return null;

  const { thumbnailURL, url } = file as FileDoc;

  if (typeof thumbnailURL === 'string' && thumbnailURL) return thumbnailURL;

  return typeof url === 'string' && url ? smallImageURL({ req, size: 'avatar', slug, url }) : null;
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

function avatarURLField({ field, slug }: { field: Field | TabAsField; slug: string }): TextField {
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

    if (typeof value === 'object') return pictureURL({ file: value, req, slug });

    if (typeof value !== 'number' && typeof value !== 'string') return null;

    try {
      const file = await loadFile({
        currentDepth,
        depth,
        draft,
        id: value,
        overrideAccess,
        req,
        showHiddenFields,
        slug,
      });

      return pictureURL({ file, req, slug });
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
  blocks,
  collections,
  files,
}: ResolveAvatarFieldsArgs): CollectionConfig[] {
  assertTopLevelOnly({ blocks, collections, factory: 'avatarField', isKind: isAvatarField });

  return collections.map((collection) => {
    const topLevelFields = flattenTopLevelFields(collection.fields);
    const found = topLevelFields.filter(isAvatarField);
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

    const taken = topLevelFields.some((field) => fieldName(field) === AVATAR_URL_FIELD);

    if (taken) throw fail(`"${AVATAR_URL_FIELD}" is already used by another field`);

    return {
      ...collection,
      fields: [
        ...pointAvatarAt(collection.fields, files.slug),
        avatarURLField({ field: avatar, slug: files.slug }),
      ],
    };
  });
}
