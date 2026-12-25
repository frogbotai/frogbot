import { getTranslation } from '@payloadcms/translations';
import { getDocumentThumbnailSelect } from '@payloadcms/ui/utilities/getDocumentThumbnailSelect';
import type { SearchIndexDescriptors } from 'frogbot';
import type { Field, PopulateType, SanitizedCollectionConfig, SelectType } from 'payload';
import { formatAdminURL } from 'payload/shared';
import type { ReactNode } from 'react';

import { getCardThumbnailPopulate, resolveCardThumbnail } from '../../views/cards/thumbnail.js';
import { getSettingsCollections, type SettingsEntry } from '../../views/Settings/resolveSection.js';
import {
  buildCollectionGroups,
  buildNavModel,
  type BuildNavModelProps,
} from '../Nav/buildNavModel.js';

export type PaletteRow = {
  createPath?: string;
  group: string | null;
  label: string;
  path: string;
};

/**
 * A collection's record image in results: the upload field `field` names, else an upload
 * collection's own file. `select` and `populate` load it in the same request as the results.
 */
export type PaletteThumbnail = {
  field?: string;
  /** The collection's icon, drawn when a record has no image. */
  icon?: ReactNode;
  populate?: PopulateType;
  select: SelectType;
  upload: boolean;
};

export type PaletteCollection = {
  index?: string;
  label: string;
  searchFields: string[];
  slug: string;
  /** `admin.useAsSubtitle`: the fields shown, in order, as a second line under the title. */
  subtitleFields?: string[];
  thumbnail?: PaletteThumbnail;
  titleField: string;
};

export type BuildPaletteModelProps = BuildNavModelProps & {
  /** The root `settings` pages the user can open, already filtered by their `access`. */
  settingsEntries?: readonly SettingsEntry[];
};

export type PaletteModel = {
  collections: PaletteCollection[];
  rows: PaletteRow[];
};

function joinPath(parent: string, name: string): string {
  return name ? [parent, name].filter(Boolean).join('.') : parent;
}

function isGuarded(item: { access?: { read?: unknown } }): boolean {
  return Boolean(item.access?.read);
}

/** Lists the field paths that have, or sit under, field-level read access, as core's search does. */
export function getReadGuardedPaths(fields: readonly Field[]): Set<string> {
  const guarded = new Set<string>();

  function visit(items: readonly Field[], parentPath: string, parentGuarded: boolean): void {
    for (const field of items) {
      const name = 'name' in field && typeof field.name === 'string' ? field.name : '';
      const path = joinPath(parentPath, name);
      const readGuarded = parentGuarded || ('access' in field && isGuarded(field));

      if (name && readGuarded) guarded.add(path);

      if (field.type === 'tabs') {
        for (const tab of field.tabs) {
          const tabName = 'name' in tab && typeof tab.name === 'string' ? tab.name : '';

          visit(
            tab.fields,
            joinPath(path, tabName),
            readGuarded || ('access' in tab && isGuarded(tab)),
          );
        }
      } else if (field.type === 'blocks') {
        for (const block of field.blocks) {
          if (typeof block !== 'string') visit(block.fields, path, readGuarded);
        }
      } else if ('fields' in field && Array.isArray(field.fields)) {
        visit(field.fields, path, readGuarded);
      }
    }
  }

  visit(fields, '', false);

  return guarded;
}

/** Picks the first index with a lexical component whose ranked fields have no field-level read access. */
export function pickLexicalIndex(collection: SanitizedCollectionConfig): string | undefined {
  const indexes = (collection.custom?.frogbot as { search?: SearchIndexDescriptors } | undefined)
    ?.search;

  if (!indexes) return undefined;

  const guarded = getReadGuardedPaths(collection.fields);

  return Object.keys(indexes).find((name) => {
    const lexical = indexes[name]?.lexical;

    return lexical && !lexical.fields.some(({ path }) => guarded.has(path));
  });
}

function getSubtitleFields(collection: SanitizedCollectionConfig): string[] {
  const frogbot = collection.admin.custom?.frogbot as { useAsSubtitle?: unknown } | undefined;
  const fields = frogbot?.useAsSubtitle;

  return Array.isArray(fields) ? fields.filter((field) => typeof field === 'string') : [];
}

/** The collection's card image, as boards and galleries resolve it, or `undefined` for none. */
export function getPaletteThumbnail({
  collection,
  collections,
}: {
  collection: SanitizedCollectionConfig;
  collections: SanitizedCollectionConfig[];
}): PaletteThumbnail | undefined {
  const thumbnail = resolveCardThumbnail({ collectionConfig: collection, view: {} });

  if (!thumbnail || (!thumbnail.field && !thumbnail.upload)) return undefined;

  const fieldSelect: SelectType = thumbnail.field ? { [thumbnail.field]: true } : {};
  const select = thumbnail.upload
    ? getDocumentThumbnailSelect({ collectionConfig: collection, select: fieldSelect })
    : fieldSelect;

  const populate = getCardThumbnailPopulate({
    collectionConfig: collection,
    collections,
    thumbnail,
  });

  return {
    ...(thumbnail.field ? { field: thumbnail.field } : {}),
    ...(populate ? { populate } : {}),
    select,
    upload: thumbnail.upload,
  };
}

/** Builds the command palette's "go to" rows and searchable collections, in sidebar order, then Settings collections and pages. */
export function buildPaletteModel({
  settingsEntries = [],
  ...props
}: BuildPaletteModelProps): PaletteModel {
  const { config, i18n, permissions, visibleEntities } = props;
  const adminRoute = config.routes.admin;
  const collectionGroup = i18n.t('general:collections');
  const settingsGroup = i18n.t('general:settings');
  const { groups, items } = buildCollectionGroups(props);

  const entries = [
    ...buildNavModel(props).items.map(({ label, path }) => ({ group: null, label, path })),
    ...items.map(({ label, path }) => ({ group: collectionGroup, label, path })),
    ...groups.flatMap(({ items: groupItems, label: group }) =>
      groupItems.map(({ label, path }) => ({ group, label, path })),
    ),
    ...getSettingsCollections(config)
      .filter(
        ({ slug }) =>
          visibleEntities.collections.includes(slug) && permissions.collections?.[slug]?.read,
      )
      .map(({ labels, slug }) => ({
        group: settingsGroup,
        label: getTranslation(labels.plural, i18n),
        path: formatAdminURL({ adminRoute, path: `/collections/${slug}` }),
      })),
    ...settingsEntries.map((entry) => ({
      group: settingsGroup,
      label: getTranslation(entry.label, i18n),
      path: formatAdminURL({ adminRoute, path: `/settings/${entry.path}` }),
    })),
  ];

  const collectionByPath = new Map(
    config.collections.map((collection) => [
      formatAdminURL({ adminRoute, path: `/collections/${collection.slug}` }),
      collection,
    ]),
  );

  const seen = new Set<string>();
  const rows: PaletteRow[] = [];
  const collections: PaletteCollection[] = [];

  for (const entry of entries) {
    if (seen.has(entry.path)) continue;

    seen.add(entry.path);

    const collection = collectionByPath.get(entry.path);
    const collectionPermissions = collection && permissions.collections?.[collection.slug];

    rows.push(
      collection && collectionPermissions?.create
        ? {
            ...entry,
            createPath: formatAdminURL({
              adminRoute,
              path: `/collections/${collection.slug}/create`,
            }),
          }
        : entry,
    );

    if (
      !collection ||
      !collectionPermissions?.read ||
      !visibleEntities.collections.includes(collection.slug)
    ) {
      continue;
    }

    const titleField = collection.admin.useAsTitle || 'id';
    const label = getTranslation(collection.labels.plural, i18n);
    const index = pickLexicalIndex(collection);
    const subtitleFields = getSubtitleFields(collection);
    const thumbnail = getPaletteThumbnail({ collection, collections: config.collections });

    collections.push({
      ...(index ? { index } : {}),
      label: typeof label === 'string' ? label : collection.slug,
      searchFields: collection.admin.listSearchableFields?.length
        ? collection.admin.listSearchableFields
        : [titleField],
      slug: collection.slug,
      ...(subtitleFields.length ? { subtitleFields } : {}),
      ...(thumbnail ? { thumbnail } : {}),
      titleField,
    });
  }

  return { collections, rows };
}
