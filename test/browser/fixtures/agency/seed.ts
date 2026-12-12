import { rmSync } from 'node:fs';
import path from 'node:path';

import config from '@frogbot-config';
import { getFrogBot } from 'frogbot';

import { seed } from '../../../../templates/agency/src/seed/index';
import { user } from '../../__helpers/signIn';
import { timezoneId, today } from '../crm/shared';

process.env.TZ = timezoneId;

for (const dir of ['files', 'media']) rmSync(path.resolve(dir), { recursive: true, force: true });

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
