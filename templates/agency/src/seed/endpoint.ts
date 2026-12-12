import type { Endpoint } from 'frogbot';

import { hasSampleData, seed } from './index';

let loading = false;

/**
 * `POST /api/seed`: loads the sample records for a signed-in user while the app is empty. It
 * answers 403 when signed out and 409 once the app has records, or while another load runs.
 */
export function seedEndpoint(run: typeof seed = seed): Endpoint {
  return {
    path: '/seed',
    method: 'post',
    handler: async (req) => {
      if (!req.user) {
        return Response.json(
          { error: 'Sign in to load the sample records.' },
          { status: 403 },
        );
      }

      if (loading) return refused();

      loading = true;

      try {
        if (await hasSampleData({ req })) return refused();

        await run({ req, today: new Date() });
      } catch (err) {
        req.frogbot.logger.error({ err }, 'Loading the sample records failed');

        return Response.json(
          { error: 'Loading the sample records failed.' },
          { status: 500 },
        );
      } finally {
        loading = false;
      }

      return Response.json({ success: true });
    },
  };
}

function refused() {
  return Response.json(
    {
      error:
        'This app already has records, so the sample records were not added. They only load into an empty app.',
    },
    { status: 409 },
  );
}
