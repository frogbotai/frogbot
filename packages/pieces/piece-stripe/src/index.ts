import { definePiece, type PieceDefinition } from 'frogbot/pieces';
import type { z } from 'zod';

import { stripeActionDefinitions } from './actions/index.js';
import { createStripeClient } from './client.js';
import { stripeAuth } from './config.js';
import { stripeTriggerDefinitions } from './triggers.js';

type StripeTypes = {
  auth: z.output<typeof stripeAuth>;
  options: Record<string, never>;
  actions: {
    [TDefinition in (typeof stripeActionDefinitions)[number] as TDefinition['slug']]: {
      input: z.output<TDefinition['input']>;
      output: Awaited<ReturnType<TDefinition['run']>>;
    };
  };
  triggers: {
    [TDefinition in (typeof stripeTriggerDefinitions)[number] as TDefinition['slug']]: {
      input: z.output<TDefinition['input']>;
      output: Awaited<ReturnType<TDefinition['run']>>[number]['data'];
      state: Awaited<ReturnType<TDefinition['onEnable']>>;
    };
  };
};

export const createStripe = definePiece({
  slug: 'stripe',
  label: 'Stripe',
  icon: 'brand-stripe',
  admin: {
    description: 'Process payments and manage Stripe billing resources',
    group: 'Payments',
  },
  auth: stripeAuth,
  client: ({ auth }: { auth: unknown }) => createStripeClient({ auth: stripeAuth.parse(auth) }),
  actions: [...stripeActionDefinitions],
  triggers: [...stripeTriggerDefinitions],
} satisfies PieceDefinition<StripeTypes, ReturnType<typeof createStripeClient>>);
