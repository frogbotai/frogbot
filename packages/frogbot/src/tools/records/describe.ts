import type { PayloadRequest } from 'payload';
import { z } from 'zod';

import { frogbotError } from '../../errors/catalog.js';
import { toPayloadRequest } from '../../seams/request.js';
import { isRecord } from '../../utilities/isRecord.js';
import type { Tool } from '../types.js';
import { collectionOf, named, type RecordToolOptions, type Setup, setup } from './shared.js';

/** May the person do this: on every record, on some records (their access narrows it), or not at all. */
export type RecordPermission = 'all' | 'some' | 'none';

export type DescribedField = {
  name: string;
  type: string;
  label?: string;
  required?: true;
  hasMany?: true;
  localized?: true;
  readOnly?: true;
  options?: string[];
  relationTo?: string | string[];
  fields?: DescribedField[];
  blocks?: { slug: string; fields: DescribedField[] }[];
};

export type DescribedCollection = {
  collection: string;
  label?: string;
  titleField: string;
  access: Record<'create' | 'read' | 'update' | 'delete', RecordPermission>;
  versions: false | { drafts: boolean };
  trash: boolean;
  upload: boolean;
  auth: boolean;
  fields: DescribedField[];
};

type Rule = (args: { req: PayloadRequest }) => unknown;

function isRule(value: unknown): value is Rule {
  return typeof value === 'function';
}

async function permission(rule: unknown, req: PayloadRequest, trusted: boolean) {
  if (trusted || !isRule(rule)) return 'all';

  try {
    const result = await rule({ req });

    if (result === true) return 'all';

    return isRecord(result) ? 'some' : 'none';
  } catch {
    return 'none';
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function optionValues(options: unknown): string[] | undefined {
  if (!Array.isArray(options)) return undefined;

  return options.flatMap((option) => {
    if (typeof option === 'string') return [option];

    return isRecord(option) && typeof option.value === 'string' ? [option.value] : [];
  });
}

type Walk = { req: PayloadRequest; trusted: boolean };

async function describeFields(fields: unknown, walk: Walk): Promise<DescribedField[]> {
  if (!Array.isArray(fields)) return [];

  const described = await Promise.all(fields.map((field) => describeField(field, walk)));

  return described.flat();
}

async function describeField(field: unknown, walk: Walk): Promise<DescribedField[]> {
  if (!isRecord(field) || field.hidden === true) return [];

  const name = text(field.name);
  const type = String(field.type);

  if (!name) {
    if (type === 'tabs' && Array.isArray(field.tabs)) {
      const tabs = await Promise.all(
        field.tabs.map((tab: unknown) =>
          isRecord(tab) && text(tab.name)
            ? describeField({ ...tab, type: 'group' }, walk)
            : describeFields(isRecord(tab) ? tab.fields : [], walk),
        ),
      );

      return tabs.flat();
    }

    return describeFields(field.fields, walk);
  }

  const access = isRecord(field.access) ? field.access : {};

  if ((await permission(access.read, walk.req, walk.trusted)) === 'none') return [];

  const admin = isRecord(field.admin) ? field.admin : {};
  const readOnly =
    admin.readOnly === true || (await permission(access.update, walk.req, walk.trusted)) === 'none';

  const label = text(field.label);
  const options = optionValues(field.options);
  const relationTo = field.relationTo;
  const nested = type === 'blocks' ? undefined : await describeFields(field.fields, walk);
  const blocks =
    type === 'blocks' && Array.isArray(field.blocks)
      ? await Promise.all(
          field.blocks.filter(isRecord).map(async (block) => ({
            slug: String(block.slug),
            fields: await describeFields(block.fields, walk),
          })),
        )
      : undefined;

  return [
    {
      name,
      type,
      ...(label ? { label } : {}),
      ...(field.required === true ? { required: true as const } : {}),
      ...(field.hasMany === true ? { hasMany: true as const } : {}),
      ...(field.localized === true ? { localized: true as const } : {}),
      ...(readOnly ? { readOnly: true as const } : {}),
      ...(options?.length ? { options } : {}),
      ...(typeof relationTo === 'string' || Array.isArray(relationTo) ? { relationTo } : {}),
      ...(nested?.length ? { fields: nested } : {}),
      ...(blocks ? { blocks } : {}),
    },
  ];
}

function describeInputOf(collection: Setup['collection']) {
  return z.object({ collection }).strict();
}

/**
 * The `describe_collection` tool: tells the model a listed collection's fields (name, type,
 * required, select options, relationships, nested fields and blocks), whether it keeps versions
 * and drafts, and what the run's user may do there. Fields the user may not read are left out.
 */
export function describeCollection(
  options: RecordToolOptions,
): Tool<ReturnType<typeof describeInputOf>, DescribedCollection> {
  const { name, listed, collection } = setup('describeCollection', options);

  return {
    slug: 'describe_collection',
    label: { en: 'Describe collection' },
    summary: ({ calls }) => named(calls, 'looked up'),
    description: `List the fields of one of these collections: ${listed}, with their types, select options and relationships, and what the person may do there. Call it before writing a where query or data for a collection you haven't described in this chat.`,
    inputSchema: describeInputOf(collection),
    annotations: { readOnlyHint: true, openWorldHint: false },
    approval: options.approval ?? false,
    async execute(input, ctx) {
      const slug = collectionOf(name, input.collection, ctx);
      const req = toPayloadRequest(ctx.req);
      const config = req.payload.collections[slug].config;
      const walk = { req, trusted: ctx.overrideAccess };
      const rules: Record<string, unknown> = { ...config.access };
      const [create, read, update, remove] = await Promise.all(
        (['create', 'read', 'update', 'delete'] as const).map((operation) =>
          permission(rules[operation], req, walk.trusted),
        ),
      );

      if (read === 'none') {
        throw frogbotError('auth.forbidden', {
          detail: `You may not read the '${slug}' collection.`,
        });
      }

      const label = text(config.labels?.plural);

      return {
        collection: slug,
        ...(label ? { label } : {}),
        titleField: config.admin?.useAsTitle ?? 'id',
        access: { create, read, update, delete: remove },
        versions: config.versions ? { drafts: Boolean(config.versions.drafts) } : false,
        trash: config.trash === true,
        upload: Boolean(config.upload),
        auth: Boolean(config.auth),
        fields: await describeFields(config.fields, walk),
      };
    },
  };
}
