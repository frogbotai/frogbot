import type { Access, CollectionConfig, Field, FrogBot, Where } from 'frogbot';

type Id = number | string;

export type SeededUser = Record<string, unknown> & { id: Id };

export type LimitedRecord = { id: Id; slug: string };

const open = { create: () => true, delete: () => true, read: () => true, update: () => true };

const mine: Access = ({ req }) => (req.user ? { owner: { equals: req.user.id } } : false);

let mixedRule: Where = {};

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
  mixed: {
    rule: () => structuredClone(mixedRule),
    trash: true,
    versions: { drafts: true },
    fields: [
      { name: 'title', type: 'text', localized: true },
      { name: 'scores', type: 'number', hasMany: true },
      { name: 'about', type: 'relationship', relationTo: ['users', 'open'] },
      { name: 'readers', type: 'relationship', relationTo: 'users', hasMany: true },
      { name: 'rows', type: 'array', fields: [{ name: 'word', type: 'text' }] },
      { name: 'children', type: 'join', collection: 'mixed', on: 'parent' },
      { name: 'parent', type: 'relationship', relationTo: 'mixed' },
    ],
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

const words = ['red', 'blue', 'green'];

const mixedData = ({ int, pick }: SeededRandom, users: SeededUser[], records: LimitedRecord[]) => {
  const some = <T>(items: T[]) => items.filter(() => int(2));
  const opens = records.filter(({ slug }) => slug === 'open');
  const about = pick([
    null,
    { relationTo: 'users', value: pick(users).id },
    ...opens.map(({ id }) => ({ relationTo: 'open', value: id })),
  ]);

  return {
    about,
    parent: pick([null, ...records.filter(({ slug }) => slug === 'mixed')])?.id ?? null,
    readers: some(users).map(({ id }) => id),
    rows: some(words).map((word) => ({ word })),
    scores: some([1, 2, 3]),
    title: pick([...words, null]),
  };
};

type RuleArgs = { random: SeededRandom; records: LimitedRecord[]; users: SeededUser[] };

function randomRule({ random, records, users }: RuleArgs, depth = 0): Where {
  const { int, pick } = random;
  const next = () => randomRule({ random, records, users }, depth + 1);

  if (depth < 3 && int(2)) {
    return { [pick(['and', 'or'])]: Array.from({ length: int(4) }, next) };
  }

  const some = <T>(items: T[]) => items.filter(() => int(2));
  const person = pick(users).id;
  const { id, slug } = pick(records.filter((record) => ['mixed', 'open'].includes(record.slug)));

  return pick<Where>([
    { title: { [pick(['equals', 'not_equals', 'contains'])]: pick(words) } },
    { title: { [pick(['in', 'not_in'])]: some(words) } },
    { team: { [pick(['in', 'not_in'])]: some(words) } },
    { owner: { [pick(['equals', 'not_equals'])]: person } },
    { owner: { [pick(['in', 'not_in'])]: some(users).map((user) => user.id) } },
    { 'owner.teams': { [pick(['equals', 'in'])]: pick(words) } },
    { readers: { [pick(['equals', 'in'])]: person } },
    { 'readers.email': { [pick(['equals', 'not_equals'])]: 'ana@frogbot.local' } },
    { 'about.value': { equals: person } },
    { 'about.relationTo': { [pick(['equals', 'not_equals'])]: 'users' } },
    { owner: { exists: Boolean(int(2)) } },
    { 'rows.word': { [pick(['equals', 'not_equals', 'in'])]: pick(words) } },
    { scores: { [pick(['equals', 'in'])]: int(4) } },
    { 'parent.team': { [pick(['equals', 'not_equals'])]: pick(words) } },
    { 'children.team': { equals: pick(words) } },
    { _status: { equals: pick(['draft', 'published']) } },
    ...(slug === 'mixed' ? [{ id: { [pick(['equals', 'not_equals'])]: id } }] : []),
  ]);
}

/** Gives the `mixed` collection a new random rule, the same for everyone, and returns it. */
export function shakeRule(args: RuleArgs): Where {
  mixedRule = randomRule(args);

  return mixedRule;
}

/** Four users, the last with no records, and `each` records in every collection. */
export async function seedLimited(frogbot: FrogBot, random: SeededRandom, each: number) {
  const { pick } = random;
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
          ...(slug === 'mixed' ? mixedData(random, users, records) : {}),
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
  random: SeededRandom,
  { records, users }: { records: LimitedRecord[]; users: SeededUser[] },
) {
  const { int, pick } = random;
  const record = pick(records);
  const target = { collection: record.slug, id: record.id, overrideAccess: true, trash: true };
  const trash = ['open', 'listed', 'drafts', 'mixed'].includes(record.slug);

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
      ...(record.slug === 'mixed' ? mixedData(random, users, records) : {}),
    },
  });
}
