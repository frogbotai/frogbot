import { getCachedFrogBot } from 'frogbot';

import { hasRecords } from '../seed';
import { SeedButton } from './SeedButton';

/** Shows Load sample data on the dashboard while the CRM is empty. */
export async function SeedPanel() {
  const frogbot = getCachedFrogBot();

  if (frogbot && (await hasRecords({ req: await frogbot.createRequest() }))) {
    return null;
  }

  return <SeedButton />;
}
