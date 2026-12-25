import type { CollectionConfig } from 'frogbot';

import { buildTestConfig, openAccess } from '../../__helpers/shared/buildTestConfig.js';

export const usersSlug = 'users';
export const usageSlug = 'usage-logs';
export const model = 'openai/gpt-realtime-whisper';

/** What the fake OpenAI realtime socket does: answer, fail with a vendor message, hear nothing, or never finish. */
export const realtime = {
  mode: 'answer' as 'answer' | 'fail' | 'silent' | 'stuck',
  audioBytes: 0,
  sessions: [] as unknown[],
  closed: 0,
};

export let transcribeAllowed = true;

export function setTranscribeAllowed(value: boolean) {
  transcribeAllowed = value;
}

export let blockedModel: string | undefined;

export function setBlockedModel(value: string | undefined) {
  blockedModel = value;
}

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [],
};

export default await buildTestConfig({
  collections: [Users],
  ai: {
    providers: {
      openai: { apiKey: 'test-openai-key' },
    },
    transcriptionModel: model,
    transcriptionLanguage: 'en',
    routers: { dictation: { model } },
    access: {
      transcribe: ({ req, model: target }) =>
        Boolean(req.user) && transcribeAllowed && target !== blockedModel,
    },
  },
});
