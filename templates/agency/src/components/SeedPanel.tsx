import { getCachedFrogBot } from 'frogbot';

import { hasSampleData } from '../seed';
import { SeedButton } from './SeedButton';

/** Shows Load sample records on Home while the app is empty. */
export async function SeedPanel() {
  const frogbot = getCachedFrogBot();

  if (
    frogbot &&
    (await hasSampleData({ req: await frogbot.createRequest() }))
  ) {
    return null;
  }

  return <SeedButton />;
}
