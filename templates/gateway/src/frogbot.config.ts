import { postgresAdapter } from '@frogbotai/db-postgres';
import { createResend } from '@frogbotai/piece-resend';
import { aiPolicyPlugin } from '@frogbotai/plugin-ai-policy';
import { aiUsagePlugin } from '@frogbotai/plugin-ai-usage';
import { apiKeysPlugin } from '@frogbotai/plugin-api-keys';
import { dojo } from '@frogbotai/plugin-dojo';
import { lexicalEditor } from '@frogbotai/richtext-lexical';
import { s3Storage } from '@frogbotai/storage-s3';
import type { FrogBotConfig } from 'frogbot';
import { buildConfig } from 'frogbot';

import { assistant } from './agents/assistant';
import { UsageLogs } from './collections/UsageLogs';
import { Users } from './collections/Users';
import { appEnv } from './env';
import {
  apiKeyAccess,
  canRevokeAnyKey,
  ownerRotatesOwnKeys,
  roles,
  usageAccess,
} from './roles';

const config: FrogBotConfig = {
  secret: appEnv.frogbotSecret,
  serverURL: appEnv.serverUrl,
  db: postgresAdapter({
    pool: { connectionString: appEnv.databaseUrl },
  }),
  editor: lexicalEditor(),
  collections: [Users, UsageLogs],
  // Each provider's `models` list is everything the app may call. Changing a list changes the
  // database schema, so run `npm run migrate:create` afterwards. A provider without a key only
  // fails the calls made to it.
  ai: {
    defaultModel: 'bedrock/zai.glm-5',
    providers: {
      bedrock: {
        region: appEnv.awsRegion,
        models: [
          'us.anthropic.claude-sonnet-5-5',
          'us.anthropic.claude-haiku-5-5',
          'us.amazon.nova-lite-v1:0',
          'openai.gpt-oss-120b-1:0',
          'qwen.qwen3-32b-v1:0',
          'zai.glm-5',
        ],
      },
      openai: {
        apiKey: appEnv.openaiApiKey,
        models: ['gpt-5.5', 'gpt-5.4-mini'],
      },
      anthropic: {
        apiKey: appEnv.anthropicApiKey,
        models: ['claude-sonnet-5-5', 'claude-haiku-5-5'],
      },
    },
  },
  agents: [assistant],
  // Without a bucket, chat attachments are saved on the server's disk. The adapter stays in the
  // config either way, so the database schema doesn't change when you add a bucket.
  storage: [
    s3Storage({
      enabled: Boolean(appEnv.s3Bucket),
      bucket: appEnv.s3Bucket ?? '',
      acl: 'private',
      collections: { 'frogbot-chat-assets': { prefix: 'chat-assets' } },
      config: {
        region: appEnv.s3Region,
        endpoint: appEnv.s3Endpoint,
        forcePathStyle: appEnv.s3ForcePathStyle,
        credentials:
          appEnv.s3AccessKeyId && appEnv.s3SecretAccessKey
            ? {
                accessKeyId: appEnv.s3AccessKeyId,
                secretAccessKey: appEnv.s3SecretAccessKey,
              }
            : undefined,
      },
    }),
  ],
  email: appEnv.resendApiKey
    ? createResend({
        auth: { apiKey: appEnv.resendApiKey },
        from: { address: appEnv.emailFrom ?? '', name: 'AI Gateway' },
      })
    : undefined,
  admin: {
    meta: { titleSuffix: '- AI Gateway' },
    components: {
      navItems: [
        {
          label: 'New Chat',
          path: '/collections/chats/create',
          icon: 'pencil-edit',
        },
        { label: 'Connect a client', path: '/connect', icon: 'key-round' },
      ],
      navSections: [
        '@frogbotai/ui/admin/rsc#CollectionsSection',
        '@frogbotai/ui/admin/rsc#RecentsSection',
      ],
      views: {
        dashboard: { Component: '@frogbotai/ui/admin/rsc#ChatView', path: '/' },
        connect: {
          Component: '/components/ConnectView#ConnectView',
          path: '/connect',
        },
      },
    },
  },
  plugins: [
    aiPolicyPlugin(),
    aiUsagePlugin({ access: usageAccess }),
    apiKeysPlugin({
      // Keys look like `gate_…`, so a secret scanner or a person can tell them apart from other
      // keys. Only keys with this prefix sign in: changing it locks out every key already made.
      tokenPrefix: 'gate',
      canRevokeAnyKey,
      collection: {
        access: apiKeyAccess,
        hooks: { beforeChange: [ownerRotatesOwnKeys] },
      },
    }),
    dojo(),
    roles,
  ],
};

export default buildConfig(config);
