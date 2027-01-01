import { randomUUID } from 'node:crypto';

import { type CollectionConfig, type Endpoint, frogbotError, type FrogBotRequest } from 'frogbot';
import { createCredentialEncryption } from 'frogbot/connections';
import { overrideFields } from 'frogbot/internal';
import { z } from 'zod';

import { trustedHosts, validateEnvironment } from '../config.js';
import type { Environment, EnvironmentsPluginOptions } from '../types.js';
import { machine } from './machine.js';
import type { SavedEnvironment, SavedEnvironmentInput } from './types.js';
import { inputSchema, keySchema, parse, settingsSchema } from './validation.js';

const slug = 'vm-environment-revisions';
const deny = () => false;

/** One insert per version. The unique version key also arbitrates concurrent edits. */
export function savedCollection({
  fields,
  ...overrides
}: NonNullable<EnvironmentsPluginOptions['savedOverrides']> = {}): CollectionConfig {
  return {
    ...overrides,
    slug,
    admin: { hidden: true, ...overrides.admin },
    access: { read: deny, create: deny, update: deny, delete: deny, ...overrides.access },
    custom: { frogbot: { internal: true }, ...overrides.custom },
    graphQL: false,
    hooks: {
      ...overrides.hooks,
      afterChange: [
        ...(overrides.hooks?.afterChange ?? []),
        async ({ operation, doc, req }) => {
          if (operation !== 'create' || doc.revision === 1) return;

          const previous = await one(req, {
            key: versionKey(doc.series, doc.revision - 1),
          });

          if (!previous || !Object.keys(previous.sealed).length) return;

          const refs = Object.entries(previous.sealed).map(([name, { ref }]) => [name, { ref }]);

          await req.frogbot.update({
            collection: slug,
            id: previous.id,
            data: { sealed: Object.fromEntries(refs) },
            overrideAccess: true,
            req,
          });
        },
      ],
    },
    fields: overrideFields({
      option: '[plugin-environments] savedOverrides',
      fields,
      defaultFields: [
        { name: 'key', type: 'text', unique: true, required: true },
        { name: 'owner', type: 'text', index: true, required: true },
        { name: 'series', type: 'text', index: true, required: true },
        { name: 'revision', type: 'number', required: true },
        { name: 'settings', type: 'json', required: true },
        { name: 'sealed', type: 'json', required: true },
      ],
    }),
  };
}

const rowSchema = z.object({
  id: z.union([z.number(), z.string()]),
  settings: settingsSchema,
  sealed: z.record(z.string(), z.object({ ref: z.string(), encrypted: z.string().optional() })),
});

type Row = z.infer<typeof rowSchema>;

function owner(req: FrogBotRequest) {
  if (!req.user?.collection || req.user.id == null) {
    throw frogbotError('auth.unauthenticated');
  }

  return `${req.user.collection}:${String(req.user.id)}`;
}

const versionKey = (series: string, revision: number) => `saved:${series}:${revision}`;

async function one(
  req: FrogBotRequest,
  filter: { key: string } | { series: string },
): Promise<Row | undefined> {
  const { docs } = await req.frogbot.find({
    collection: slug,
    req,
    overrideAccess: true,
    depth: 0,
    limit: 1,
    pagination: false,
    sort: '-revision',
    where: {
      owner: { equals: owner(req) },
      ...('key' in filter
        ? { key: { equals: filter.key } }
        : { series: { equals: filter.series } }),
    },
  });

  return docs[0] ? rowSchema.parse(docs[0]) : undefined;
}

/** A specific version stays readable to its owner even after a newer one is saved. */
export async function getSavedEnvironment(
  req: FrogBotRequest,
  key: string,
): Promise<SavedEnvironment | undefined> {
  return (await one(req, { key }))?.settings;
}

function stale(): never {
  throw frogbotError('request.rejected', {
    status: 409,
    detail: 'This environment has changed. Reopen the latest version before saving.',
  });
}

export async function editable(req: FrogBotRequest, key: string): Promise<Row> {
  const environment = await getSavedEnvironment(req, key);
  if (!environment) throw frogbotError('doc.not-found', 'Environment unavailable.');

  const current = await one(req, { series: environment.series });
  if (!current || current.settings.key !== key || current.settings.archived) {
    stale();
  }

  return current;
}

async function insert(
  req: FrogBotRequest,
  settings: SavedEnvironment,
  sealed: Row['sealed'],
): Promise<SavedEnvironment> {
  const { key, revision, series } = settings;
  try {
    await req.frogbot.create({
      collection: slug,
      req,
      overrideAccess: true,
      depth: 0,
      data: { key, revision, series, owner: owner(req), settings, sealed },
    });
  } catch (error) {
    if (await getSavedEnvironment(req, key)) stale();

    throw error;
  }

  return settings;
}

/** Only the latest active revision of each environment is available to new threads. */
export async function listSavedEnvironments(req: FrogBotRequest): Promise<SavedEnvironment[]> {
  const { docs } = await req.frogbot.find({
    collection: slug,
    req,
    overrideAccess: true,
    depth: 0,
    pagination: false,
    where: { owner: { equals: owner(req) } },
    select: { settings: true },
    sort: '-createdAt',
  });

  const latest = new Map<string, SavedEnvironment>();

  for (const row of docs) {
    const environment = settingsSchema.parse(row.settings);
    const head = latest.get(environment.series);
    if (!head || environment.revision > head.revision) {
      latest.set(environment.series, environment);
    }
  }

  return [...latest.values()].filter((item) => !item.archived);
}

export function asEnvironment(
  req: FrogBotRequest,
  { settings, sealed }: Pick<Row, 'settings' | 'sealed'>,
): Environment {
  const id = owner(req);
  let head: Promise<Row | undefined> | undefined;

  return machine(settings, async (actor, name) => {
    if (owner(actor) !== id) throw frogbotError('auth.forbidden');

    const latest = await (head ??= one(actor, { series: settings.series }));
    const current = latest?.sealed[name];

    if (!current?.encrypted || current.ref !== sealed[name]?.ref) {
      throw frogbotError('vm.invalid', 'This credential is no longer available.');
    }

    return createCredentialEncryption({
      secret: actor.frogbot.config.secret,
    }).decrypt(current.encrypted);
  });
}

/** Re-open the exact stored revision on every boot. Credential values stay behind server callbacks. */
export async function resolveSavedEnvironment({
  name,
  req,
}: {
  name: string;
  req: FrogBotRequest;
}): Promise<Environment | undefined> {
  if (!name.startsWith('saved:') || !req.user) return;

  const row = await one(req, { key: name });
  if (!row || row.settings.archived) return;

  return asEnvironment(req, row);
}

async function save(req: FrogBotRequest, input: SavedEnvironmentInput): Promise<SavedEnvironment> {
  const prior = input.key ? await editable(req, input.key) : undefined;
  const series = prior?.settings.series ?? randomUUID();
  const revision = (prior?.settings.revision ?? 0) + 1;
  if (
    (input.series !== undefined && input.series !== series) ||
    (input.revision !== undefined && input.revision !== revision - 1)
  ) {
    stale();
  }

  const { secrets, ...rest } = input;
  const settings: SavedEnvironment = {
    ...rest,
    series,
    revision,
    key: versionKey(series, revision),
    archived: false,
    repo: input.source === 'repo' ? input.repo : '',
    branch: input.source === 'repo' ? input.branch : '',
    ...(input.setupNetwork !== 'custom' && { setupHosts: undefined }),
    hosts: input.network === 'custom' ? input.hosts : [],
    secrets: secrets.map(({ name, hosts }) => ({ name, hosts })),
  };

  const sealed: Row['sealed'] = {};

  try {
    validateEnvironment(asEnvironment(req, { settings, sealed }));
  } catch (error) {
    throw frogbotError(
      'request.invalid',
      error instanceof Error ? error.message : 'Check the environment settings.',
    );
  }

  const encryption = createCredentialEncryption({
    secret: req.frogbot.config.secret,
  });

  for (const { name, hosts, value } of secrets) {
    const old = prior?.settings.secrets.find((item) => item.name === name);
    const retained =
      old && old.hosts.join(',') === hosts.join(',') ? prior?.sealed[name] : undefined;

    if (value !== undefined) {
      sealed[name] = {
        ref: retained?.ref ?? randomUUID(),
        encrypted: await encryption.encrypt(value),
      };

      continue;
    }

    if (!retained?.encrypted) {
      throw frogbotError(
        'request.invalid',
        `Enter a value for ${name} before saving it with these hosts.`,
      );
    }

    sealed[name] = retained;
  }

  return insert(req, settings, sealed);
}

async function archive(req: FrogBotRequest, key: string) {
  const { settings, sealed } = await editable(req, key);
  const revision = settings.revision + 1;

  return insert(
    req,
    {
      ...settings,
      revision,
      key: versionKey(settings.series, revision),
      archived: true,
    },
    sealed,
  );
}

const path = '/environments';
const json = (data: unknown) =>
  Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });

async function body(req: FrogBotRequest) {
  owner(req);
  const value = await req.json?.().catch(() => undefined);
  if (!value) throw frogbotError('request.invalid-json');

  return value;
}

export const savedEndpoints: Endpoint[] = [
  {
    path,
    method: 'get',
    async handler(req) {
      return json({ environments: await listSavedEnvironments(req), trustedHosts });
    },
  },
  {
    path,
    method: 'post',
    async handler(req) {
      const input = parse(inputSchema, await body(req));

      return json({ environment: await save(req, input) });
    },
  },
  {
    path: path + '/archive',
    method: 'post',
    async handler(req) {
      const { key } = parse(z.strictObject({ key: keySchema }), await body(req));

      return json({ environment: await archive(req, key) });
    },
  },
];
