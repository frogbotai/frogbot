import {
  type Access,
  type CollectionConfig,
  type CollectionOverrides,
  type Endpoint,
  type Field,
  flattenTopLevelFields,
  frogbotError,
  type FrogBotRequest,
  isFrogBotError,
  moneyField,
  type ProblemField,
  toFrogBotError,
} from 'frogbot';

import { invalidField } from './errors.js';
import {
  canMintKeys,
  countMintedApiKeys,
  keyScopeBeforeValidate,
  mintApiKey,
  revokeApiKey,
  rotateApiKey,
  sessionRequired,
} from './server/services.js';
import { signInRequired } from './strategy.js';

const managerComponent = (collectionSlug: string) => ({
  path: '@frogbotai/plugin-api-keys/rsc#ApiKeysManagerServer',
  clientProps: { collectionSlug },
});

type CollectionOptions = {
  authCollection: string;
  collectionSlug: string;
  tokenPrefix: string;
  usageCollection?: string;
  canRevokeAnyKey?: (req: FrogBotRequest) => boolean | Promise<boolean>;
  overrides: CollectionOverrides;
};

function routeKeyID(req: FrogBotRequest): string {
  if (!req.user) throw signInRequired(req);
  const id = req.routeParams?.id;
  if (typeof id !== 'string' || !id) {
    throw frogbotError('request.invalid', 'The key id is missing.');
  }

  return id;
}

function withFieldDetail(error: unknown): never {
  const fields = (error as { data?: { errors?: ProblemField[] } } | null)?.data?.errors;

  if (
    isFrogBotError(error) ||
    !fields?.length ||
    toFrogBotError(error).code !== 'request.invalid'
  ) {
    throw error;
  }

  throw frogbotError('request.invalid', {
    detail: fields.map(({ message }) => message).join(' '),
    fields: fields.map(({ path, message }) => ({ path, message })),
    cause: error,
  });
}

const dataFieldNames = (fields: Field[]): string[] =>
  flattenTopLevelFields(fields).flatMap((field) =>
    'name' in field && field.name ? [field.name] : [],
  );

const ownKeys: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

function createEndpoints({
  collectionSlug,
  tokenPrefix,
  canRevokeAnyKey,
}: Pick<CollectionOptions, 'collectionSlug' | 'tokenPrefix' | 'canRevokeAnyKey'>): Endpoint[] {
  return [
    {
      method: 'post',
      path: '/mint',
      handler: async (req) => {
        if (!req.user) throw signInRequired(req);
        if (!canMintKeys(req)) throw sessionRequired();
        const body = ((await req.json?.().catch(() => null)) ?? null) as {
          name?: unknown;
          data?: unknown;
          expiresAt?: unknown;
        } | null;

        const name = typeof body?.name === 'string' ? body.name.trim() : '';
        if (!name) throw invalidField('name', 'Name is required.');

        const data = body?.data ?? {};
        if (typeof data !== 'object' || data === null || Array.isArray(data)) {
          throw invalidField('data', 'data must be an object.');
        }

        const expiresAt = body?.expiresAt ?? null;
        if (expiresAt !== null && typeof expiresAt !== 'string') {
          throw invalidField('expiresAt', 'expiresAt must be a date string.');
        }

        return Response.json(
          await mintApiKey({
            req,
            collectionSlug,
            tokenPrefix,
            name,
            data: data as Record<string, unknown>,
            expiresAt,
          }).catch(withFieldDetail),
          { status: 201 },
        );
      },
    },
    {
      method: 'post',
      path: '/:id/revoke',
      handler: async (req) => {
        const id = routeKeyID(req);
        const text = (await req.text?.()) ?? '';
        let cascade: unknown = true;

        try {
          const body: unknown = text.trim() ? JSON.parse(text) : null;
          if (typeof body === 'object' && body !== null && 'cascade' in body) {
            cascade = body.cascade;
          }
        } catch {
          throw frogbotError('request.invalid-json');
        }

        if (typeof cascade !== 'boolean') {
          throw invalidField('cascade', 'cascade must be true or false.');
        }

        const anyOwner = (await canRevokeAnyKey?.(req)) === true;
        const {
          name: _name,
          owner: _owner,
          ...result
        } = await revokeApiKey({ req, collectionSlug, id, anyOwner, cascade });

        return Response.json(result);
      },
    },
    {
      method: 'get',
      path: '/:id/minted-count',
      handler: async (req) => {
        const id = routeKeyID(req);
        const anyOwner = (await canRevokeAnyKey?.(req)) === true;

        return Response.json({
          count: await countMintedApiKeys({ req, collectionSlug, id, anyOwner }),
        });
      },
    },
    {
      method: 'post',
      path: '/:id/rotate',
      handler: async (req) => {
        const id = routeKeyID(req);

        return Response.json(
          await rotateApiKey({ req, collectionSlug, id, tokenPrefix }).catch(withFieldDetail),
          { status: 201 },
        );
      },
    },
  ];
}

export function createApiKeysCollection(options: CollectionOptions): CollectionConfig {
  const { authCollection, collectionSlug, usageCollection } = options;
  const { fields: overrideFields, ...overrides } = options.overrides;
  const builtIns: Field[] = [
    { name: 'name', type: 'text', required: true },
    {
      name: 'owner',
      type: 'relationship',
      relationTo: authCollection,
      required: true,
      index: true,
      access: { update: () => false },
      admin: { position: 'sidebar' },
    },
    {
      name: 'prefix',
      type: 'text',
      required: true,
      index: true,
      access: { update: () => false },
      admin: { readOnly: true, position: 'sidebar' },
    },
    {
      name: 'tokenHash',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      access: { read: () => false, update: () => false },
      admin: { hidden: true },
    },
    {
      name: 'lastUsedAt',
      type: 'date',
      access: { update: () => false },
      admin: { readOnly: true, position: 'sidebar' },
    },
    {
      name: 'revokedAt',
      type: 'date',
      index: true,
      access: { update: () => false },
      admin: {
        readOnly: true,
        position: 'sidebar',
        condition: (_, siblingData) => Boolean(siblingData.revokedAt),
      },
    },
    {
      name: 'expiresAt',
      type: 'date',
      label: 'Expires',
      access: { update: () => false },
      admin: {
        readOnly: true,
        position: 'sidebar',
      },
    },
    {
      name: 'canMint',
      type: 'checkbox',
      label: 'Can mint keys',
      defaultValue: false,
      access: { update: () => false },
      admin: {
        readOnly: true,
        position: 'sidebar',
      },
    },
    {
      name: 'mintedBy',
      type: 'relationship',
      relationTo: collectionSlug,
      label: 'Minted By',
      access: { update: () => false },
      admin: {
        readOnly: true,
        position: 'sidebar',
      },
    },
    ...(usageCollection
      ? [
          moneyField({
            name: 'totalCostUSD',
            label: 'Total Cost (USD)',
            virtual: true,
            admin: { readOnly: true, position: 'sidebar' },
            hooks: {
              afterRead: [
                async ({ data, req }: { data?: Record<string, unknown>; req: FrogBotRequest }) => {
                  if (data?.id === undefined) return 0;

                  const { groups } = await req.frogbot.aggregate({
                    collection: usageCollection,
                    values: { total: { sum: 'costUSD' } },
                    where: { apiKey: { equals: data.id } },
                    overrideAccess: true,
                    ...(req.locale === 'all' ? {} : { req }),
                  });

                  return groups[0].values.total;
                },
              ],
            },
          }),
        ]
      : []),
    {
      name: 'actions',
      type: 'ui',
      admin: { components: { Cell: '@frogbotai/plugin-api-keys/client#ApiKeyActions' } },
    },
  ];

  const required = dataFieldNames(builtIns);
  const fields = overrideFields ? overrideFields({ defaultFields: builtIns }) : builtIns;
  const names = dataFieldNames(fields);
  const missing = required.find((name) => !names.includes(name));

  if (missing) throw new Error(`[plugin-api-keys] overrides.fields must keep '${missing}'.`);

  return {
    labels: { singular: 'API Key', plural: 'API Keys' },
    timestamps: true,
    versions: false,
    authorship: false,
    custom: { frogbot: { internal: true } },
    select: ({ select }) =>
      select && Object.values(select).includes(true) ? { ...select, owner: true } : undefined,
    ...overrides,
    slug: collectionSlug,
    access: {
      create: () => false,
      delete: () => false,
      read: ownKeys,
      update: ownKeys,
      ...overrides.access,
    },
    admin: {
      icon: 'key-round',
      useAsTitle: 'name',
      views: [
        {
          type: 'list',
          defaultFields: [
            'name',
            'prefix',
            ...(usageCollection ? ['totalCostUSD'] : []),
            'mintedBy',
            'lastUsedAt',
            'expiresAt',
            'revokedAt',
            'actions',
          ],
        },
      ],
      ...overrides.admin,
      components: {
        CreateButton: managerComponent(collectionSlug),
        ...overrides.admin?.components,
      },
    },
    endpoints: [...createEndpoints(options), ...(overrides.endpoints ?? [])],
    hooks: {
      ...overrides.hooks,
      beforeValidate: [keyScopeBeforeValidate, ...(overrides.hooks?.beforeValidate ?? [])],
    },
    fields,
  };
}
