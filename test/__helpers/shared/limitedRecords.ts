import type { Access, CollectionConfig, Field, FrogBot, Where } from 'frogbot';

type Id = number | string;

export type SeededUser = Record<string, unknown> & { id: Id };

export type LimitedRecord = { id: Id; slug: string };

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };

const mine: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

const collections: Record<string, Partial<CollectionConfig> & { rule: Access }> = {
  open: { rule: () => true, trash: true },
  closed: { rule: () => false },
  any: { rule: () => ({}) },
  'own-notes': { rule: mine },
  teams: {
    rule: ({ req }) => ({ team: { in: req.user?.teams ?? [] } }),
  },
  coded: { rule: mine, fields: [{ name: 'id', type: 'text', required: true }] },
  counted: { rule: mine, fields: [{ name: 'id', type: 'number', required: true }] },
  listed: {
    rule: ({ req }) => ({ 'owner.email': { equals: req.user?.email ?? '' } }),
    trash: true,
  },
  drafts: {
    rule: ({ req }) => {
      const published: Where = { _status: { equals: 'published' } };

      return req.user ? { or: [published, { owner: { equals: req.user.id } }] } : published;
    },
    trash: true,
    versions: { drafts: true },
  },
};

export const limitedSlugs = Object.keys(collections);

/** Users, and a collection for each kind of rule on `operation`: yes, no, own rows, a team's, by id. */
export function limitedCollections(
  operation: 'read' | 'update',
  fields: Field[],
): CollectionConfig[] {
  return [
    {
      slug: 'users',
      auth: true,
      access: open,
      fields: [{ name: 'teams', type: 'text', hasMany: true }],
    },
    ...Object.entries(collections).map(
      ([slug, { fields: own = [], rule, ...config }]): CollectionConfig => ({
        ...config,
        slug,
        access: { ...open, [operation]: rule },
        fields: [
          ...own,
          { name: 'owner', type: 'relationship', relationTo: 'users' },
          { name: 'team', type: 'text' },
          ...fields,
        ],
      }),
    ),
  ];
}

export function seededRandom(seed: number) {
  let state = seed;

  const int = (max: number) => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return Math.floor((state / 4294967296) * max);
  };

  return { int, pick: <T>(items: readonly T[]): T => items[int(items.length)] };
}

export type SeededRandom = ReturnType<typeof seededRandom>;

/** Four users, the last with no records, and `each` records in every collection. */
export async function seedLimited(frogbot: FrogBot, { pick }: SeededRandom, each: number) {
  const users: SeededUser[] = [];
  const records: LimitedRecord[] = [];

  for (const [name, teams] of [
    ['ana', ['red', 'blue']],
    ['sam', ['blue']],
    ['kim', []],
    ['loner', []],
  ] as const) {
    const data = { email: `${name}@frogbot.local`, password: 'password', teams: [...teams] };

    users.push(await frogbot.create({ collection: 'users', data, overrideAccess: true }));
  }

  for (const slug of limitedSlugs) {
    for (let index = 0; index < each; index++) {
      const { id } = await frogbot.create({
        collection: slug,
        data: {
          owner: pick(users.slice(0, 3)).id,
          team: pick(['red', 'blue', 'green']),
          ...(slug === 'coded' ? { id: index % 2 ? `A-${index}` : String(index + 1) } : {}),
          ...(slug === 'counted' ? { id: index % 2 ? index + 1 : -index - 0.5 } : {}),
          ...(slug === 'drafts' ? { _status: pick(['draft', 'published']) } : {}),
        },
        overrideAccess: true,
      });

      records.push({ id, slug });
    }
  }

  return { records, users };
}

/** Changes one random record: a new owner and team, in or out of the trash, or deleted. */
export async function shakeLimited(
  frogbot: FrogBot,
  { int, pick }: SeededRandom,
  { records, users }: { records: LimitedRecord[]; users: SeededUser[] },
) {
  const record = pick(records);
  const target = { collection: record.slug, id: record.id, overrideAccess: true, trash: true };
  const trash = ['open', 'listed', 'drafts'].includes(record.slug);

  if (int(6) === 0) {
    await frogbot.delete(target);
    records.splice(records.indexOf(record), 1);

    return;
  }

  await frogbot.update({
    ...target,
    data: {
      owner: pick(users.slice(0, 3)).id,
      team: pick(['red', 'blue', 'green']),
      ...(trash ? { deletedAt: int(2) ? new Date().toISOString() : null } : {}),
      ...(record.slug === 'drafts' ? { _status: pick(['draft', 'published']) } : {}),
    },
  });
}
