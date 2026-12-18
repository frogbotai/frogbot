import { sqliteAdapter } from '@frogbotai/db-sqlite';
import { drivePlugin } from '@frogbotai/plugin-drive';
import type { ArtifactKind, CollectionConfig } from 'frogbot';
import { documentArtifact, pageArtifact } from 'frogbot/agents';
import { z } from 'zod';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';
import { getCurrentDatabaseAdapter } from '../../__helpers/shared/db/dbAdapters.js';
import { staticDir } from '../shared.js';

const Users: CollectionConfig = {
  slug: 'users',
  admin: { useAsTitle: 'email' },
  auth: true,
  access: openAccess,
  fields: [],
};

const Files: CollectionConfig = {
  slug: 'files',
  file: true,
  upload: { staticDir },
  fields: [],
};

const slidesSchema = z.object({
  v: z.literal(5).default(5),
  size: z.enum(['16:9', '4:3']).default('16:9'),
  slides: z.array(
    z.object({
      id: z.string(),
      html: z.string(),
    }),
  ),
});

const testSlidesArtifact: ArtifactKind<typeof slidesSchema> = {
  slug: 'slides',
  label: 'Slides',
  icon: 'dashboard',
  component: '@frogbotai/ui/chat/artifacts#DocumentArtifact',
  content: slidesSchema,
  instructions: 'Slide deck.',
};

export default await buildTestConfig({
  ...(getCurrentDatabaseAdapter() === 'sqlite'
    ? {
        db: sqliteAdapter({
          client: {
            url: process.env.SQLITE_URL || process.env.DATABASE_URL || 'file:./test-payload.db',
          },
          transactionOptions: {},
        }),
      }
    : {}),
  admin: { user: 'users' },
  ai: { defaultModel: 'openai/gpt-5.4-mini', providers: { openai: { apiKey: 'test-key' } } },
  agents: [
    {
      slug: 'general',
      model: 'openai/gpt-5.4-mini',
      instructions: 'Help.',
      artifacts: [documentArtifact, pageArtifact, testSlidesArtifact],
      access: () => true,
    },
  ],
  collections: [Users, Files],
  plugins: [drivePlugin()],
});
