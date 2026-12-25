import { rmSync } from 'node:fs';
import path from 'node:path';

import config from '@frogbot-config';
import { getFrogBot, type TypedUser } from 'frogbot';

import { seed } from '../../../../templates/crm/src/seed/index';
import { user } from '../../__helpers/signIn';
import { seedActivities } from './edge/activities';
import { seedCompanies } from './edge/companies';
import { seedContacts } from './edge/contacts';
import { seedDeals } from './edge/deals';
import { seedTasks } from './edge/tasks';
import { today } from './shared';

type ID = TypedUser['id'];

export type Seeded = {
  frogbot: Awaited<ReturnType<typeof getFrogBot>>;
  owner: ID;
  companies: Map<string, ID>;
  contacts: Map<string, ID>;
  deals: Map<string, ID>;
  logos: ID[];
};

rmSync(path.resolve('media'), { recursive: true, force: true });

const frogbot = await getFrogBot({ config });

const owner = await frogbot.create({
  collection: 'users',
  data: { email: user.email, name: 'Browser Tester', password: user.password },
  overrideAccess: true,
});

await seed({
  req: await frogbot.createRequest({ user: { ...owner, collection: 'users' } }),
  today,
});

const all = { depth: 0, overrideAccess: true, pagination: false, sort: 'id' } as const;

async function idsByName(collection: 'companies' | 'contacts' | 'deals') {
  const { docs } = await frogbot.find({ collection, ...all });

  return new Map(docs.map(({ id, name }) => [String(name), id]));
}

const media = await frogbot.find({ collection: 'media', ...all });

const seeded: Seeded = {
  frogbot,
  owner: owner.id,
  companies: await idsByName('companies'),
  contacts: await idsByName('contacts'),
  deals: await idsByName('deals'),
  logos: media.docs.map(({ id }) => id),
};

await seedCompanies(seeded);
await seedContacts(seeded);
await seedDeals(seeded);
await seedActivities(seeded);
await seedTasks(seeded);
