import type { Endpoint } from 'frogbot';

import { hasSampleData, seed } from './index';

let seeding = false;

/**
 * `POST /api/seed`: adds the sample data for the signed-in user to an app that has none yet. It
 * answers 409 once the app has projects, or while another load runs.
 */
export function seedEndpoint(): Endpoint {
  return {
    path: '/seed',
    method: 'post',
    handler: async (req) => {
      if (!req.user) {
        return Response.json(
          { error: 'Sign in to seed the database.' },
          { status: 403 },
        );
      }

      if (seeding) return refused();

      seeding = true;

      try {
        if (await hasSampleData({ req })) return refused();

        await seed({ req });
      } catch (err) {
        req.frogbot.logger.error({ err }, 'Seeding the database failed');

        return Response.json(
          { error: 'Seeding the database failed.' },
          { status: 500 },
        );
      } finally {
        seeding = false;
      }

      return Response.json({ success: true });
    },
  };
}

function refused() {
  return Response.json(
    {
      error: 'This app already has projects, so the sample data was not added.',
    },
    { status: 409 },
  );
}
