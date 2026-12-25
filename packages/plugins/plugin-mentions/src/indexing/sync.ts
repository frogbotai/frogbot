import type { FrogBotRequest, Where } from 'frogbot';

import type { MentionsConfig } from '../types.js';
import type { ScannedField } from './scan.js';

type Id = number | string;

type Row = {
  agent?: null | string;
  chipId: string;
  excerpt?: null | string;
  fieldPath: string;
  id: Id;
  locale?: null | string;
  removed?: boolean | null;
  target?: null | { relationTo: string; value: Id | { id: Id } };
  trashed?: boolean | null;
};

/** A chip this save added that never fired before: the plugin notifies or wakes for it. */
export type FreshMention = {
  agent?: string;
  chipId: string;
  excerpt: string;
  fieldPath: string;
  /** The chip's stored name. */
  label: string;
  target?: { relationTo: string; value: Id };
};

/** Where a saved value lives: the record it links, and the comment on it when it's in one. */
export type Origin = {
  comment?: Id;
  source: { relationTo: string; value: Id };
};

function originWhere(config: MentionsConfig, origin: Origin): Where {
  if (origin.comment !== undefined) return { comment: { equals: origin.comment } };

  return {
    and: [
      { 'source.relationTo': { equals: origin.source.relationTo } },
      { 'source.value': { equals: origin.source.value } },
      ...(config.commentsSlug ? [{ comment: { exists: false } }] : []),
    ],
  };
}

function rowOf(doc: Record<string, unknown> & { id: Id }): Row {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const target = doc.target as Row['target'] | undefined;

  return {
    agent: text(doc.agent),
    chipId: String(doc.chipId),
    excerpt: text(doc.excerpt),
    fieldPath: String(doc.fieldPath),
    id: doc.id,
    locale: text(doc.locale),
    removed: doc.removed === true,
    target: target && typeof target === 'object' ? target : null,
    trashed: doc.trashed === true,
  };
}

const topKey = (fieldPath: string) => fieldPath.split('.')[0];

const chipKey = (chipId: string, locale: null | string | undefined) => `${chipId}|${locale ?? ''}`;

/** The row's unique key: one row per chip, locale, source and comment. */
export function rowKey(origin: Origin, chipId: string, locale: null | string): string {
  const { relationTo, value } = origin.source;

  return `${relationTo}:${String(value)}|${String(origin.comment ?? '')}|${chipKey(chipId, locale)}`;
}

function targetKey(target: Row['target']): string {
  if (!target) return '';

  const value = typeof target.value === 'object' ? target.value.id : target.value;

  return `${target.relationTo}:${String(value)}`;
}

async function missingTargets(req: FrogBotRequest, items: FreshMention[]): Promise<Set<string>> {
  const byCollection = new Map<string, Id[]>();

  for (const { target } of items) {
    if (target) {
      byCollection.set(target.relationTo, [
        ...(byCollection.get(target.relationTo) ?? []),
        target.value,
      ]);
    }
  }

  const missing = new Set<string>();

  for (const [collection, ids] of byCollection) {
    const { docs } = await req.frogbot.find({
      collection,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      req,
      select: {},
      trash: true,
      where: { id: { in: ids } },
    });

    const found = new Set(docs.map((doc) => String(doc.id)));

    for (const id of ids) if (!found.has(String(id))) missing.add(`${collection}:${String(id)}`);
  }

  return missing;
}

function legacyTargets(previous: ScannedField[]): Set<string> {
  return new Set(
    previous.flatMap((field) =>
      field.mentions
        .filter((mention) => !mention.chipId)
        .map((mention) =>
          mention.kind === 'agent'
            ? `${field.fieldPath}|agent:${String(mention.value)}`
            : `${field.fieldPath}|${mention.relationTo}:${String(mention.value)}`,
        ),
    ),
  );
}

/**
 * Brings the mentions rows of one saved document in line with `scanned`. Only rows of the saved
 * top-level fields and locales change, so a partial save keeps every other row. A chip id that
 * has a row anywhere, even a removed one, is never fresh; a removed chip's row is hidden, not
 * deleted, so pasting it back stays silent. Returns the chips that fire.
 */
export async function syncRows(args: {
  config: MentionsConfig;
  origin: Origin;
  previous?: ScannedField[];
  req: FrogBotRequest;
  scanned: ScannedField[];
  /** The top-level fields the save wrote, and its locale; `'all'` for every one. */
  scope: { keys: 'all' | Set<string>; locale: null | string };
  silent?: boolean;
  trashed?: boolean;
}): Promise<FreshMention[]> {
  const { config, origin, req, scanned } = args;
  const { scope } = args;
  const inScope = (row: Row) =>
    (scope.keys === 'all' || scope.keys.has(topKey(row.fieldPath))) &&
    (row.locale == null || scope.locale === 'all' || row.locale === scope.locale);

  const legacy = legacyTargets(args.previous ?? []);

  const { docs } = await req.frogbot.find({
    collection: config.slug,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    where: originWhere(config, origin),
  });

  const rows = docs.map(rowOf);
  const byChip = new Map(rows.map((row) => [chipKey(row.chipId, row.locale), row]));
  const seen = new Set<string>();
  const wanted: (FreshMention & { locale: null | string; seenBefore: boolean })[] = [];

  for (const field of scanned) {
    let unnamed = 0;

    for (const { chipId: own, ...mention } of field.mentions) {
      const chipId = own ?? `legacy:${field.fieldPath}:${field.locale ?? ''}:${unnamed++}`;

      if (seen.has(chipKey(chipId, field.locale))) continue;

      const target =
        mention.kind === 'record' &&
        mention.relationTo &&
        config.targets.includes(mention.relationTo)
          ? { relationTo: mention.relationTo, value: mention.value }
          : undefined;

      const agent = mention.kind === 'agent' ? String(mention.value) : undefined;

      if (!target && !agent) continue;

      seen.add(chipKey(chipId, field.locale));

      const key = `${field.fieldPath}|${agent ? `agent:${agent}` : `${target?.relationTo}:${String(target?.value)}`}`;

      wanted.push({
        ...(agent ? { agent } : {}),
        chipId,
        excerpt: mention.excerpt,
        fieldPath: field.fieldPath,
        label: mention.label,
        locale: field.locale,
        seenBefore: legacy.has(key),
        ...(target ? { target } : {}),
      });
    }
  }

  const isNew = (item: (typeof wanted)[number]) => !byChip.has(chipKey(item.chipId, item.locale));
  const unknownIds = wanted.filter(isNew).map((item) => item.chipId);
  const known = new Set<string>();

  if (unknownIds.length) {
    const { docs: elsewhere } = await req.frogbot.find({
      collection: config.slug,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      req,
      select: { chipId: true },
      where: { chipId: { in: unknownIds } },
    });

    for (const row of elsewhere) known.add(String(row.chipId));
  }

  const missing = await missingTargets(req, wanted.filter(isNew));

  const fresh: FreshMention[] = [];

  for (const item of wanted) {
    const { locale, seenBefore, ...mention } = item;
    const data = {
      agent: mention.agent ?? null,
      excerpt: mention.excerpt,
      fieldPath: mention.fieldPath,
      locale,
      removed: false,
      target: mention.target ?? null,
      trashed: Boolean(args.trashed),
    };

    const row = byChip.get(chipKey(mention.chipId, locale));

    if (row) {
      const same =
        !row.removed &&
        Boolean(row.trashed) === data.trashed &&
        row.fieldPath === data.fieldPath &&
        (row.locale ?? null) === locale &&
        (row.excerpt ?? '') === data.excerpt &&
        (row.agent ?? null) === data.agent &&
        targetKey(row.target) === targetKey(data.target);

      if (!same) {
        await req.frogbot.update({
          collection: config.slug,
          data,
          depth: 0,
          id: row.id,
          overrideAccess: true,
          req,
        });
      }

      continue;
    }

    if (mention.target && missing.has(targetKey(mention.target))) continue;

    await req.frogbot.create({
      collection: config.slug,
      data: {
        ...data,
        chipId: mention.chipId,
        key: rowKey(origin, mention.chipId, locale),
        source: origin.source,
        ...(origin.comment !== undefined ? { comment: origin.comment } : {}),
      },
      depth: 0,
      overrideAccess: true,
      req,
    });

    if (!args.silent && !seenBefore && !known.has(mention.chipId)) fresh.push(mention);
  }

  const gone = rows.filter(
    (row) => !row.removed && !seen.has(chipKey(row.chipId, row.locale)) && inScope(row),
  );

  if (gone.length) {
    await req.frogbot.update({
      collection: config.slug,
      data: { removed: true },
      depth: 0,
      overrideAccess: true,
      req,
      where: { id: { in: gone.map((row) => row.id) } },
    });
  }

  return fresh;
}
