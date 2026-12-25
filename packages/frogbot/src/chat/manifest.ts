import { listAgents } from '../agents/service.js';
import { enforceAIAccess } from '../ai/access.js';
import { canStreamTranscription } from '../ai/catalog.js';
import { resolveModel } from '../ai/resolve.js';
import type { AIMethod, ModelId } from '../ai/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { savedChatDetail } from './detail.js';
import type { ManifestResponse } from './types.js';

async function allowedModel({
  req,
  method,
  model,
}: {
  req: FrogBotRequest;
  method: AIMethod;
  model?: ModelId;
}): Promise<string | undefined> {
  const { ai } = req.frogbot.config;

  if (!ai || !model || !req.user) return undefined;

  const resolved = resolveModel(model, ai);

  try {
    await enforceAIAccess({ req, method, model: resolved, config: ai });
  } catch {
    return undefined;
  }

  return resolved;
}

export function buildManifestEndpoint() {
  return {
    path: '/frogbot',
    method: 'get' as const,
    handler: async (req: FrogBotRequest) => {
      const { ai } = req.frogbot.config;

      const [agents, dictation, speech, detail] = await Promise.all([
        listAgents({ req }),
        allowedModel({ req, method: 'transcribe', model: ai?.transcriptionModel }),
        allowedModel({ req, method: 'generateSpeech', model: ai?.speechModel }),
        savedChatDetail({ req }),
      ]);

      const body: ManifestResponse = {
        ai: {
          transcribe: dictation
            ? {
                model: dictation,
                stream: canStreamTranscription(dictation),
                ...(ai?.transcriptionLanguage && { language: ai.transcriptionLanguage }),
              }
            : false,
          speak: speech
            ? { model: speech, ...(ai?.speechVoice && { voice: ai.speechVoice }) }
            : false,
        },
        chat: req.frogbot.config.chat,
        files: req.frogbot.config.files,
        agents,
        ...(detail ? { detail } : {}),
      };

      return Response.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
    },
  };
}
