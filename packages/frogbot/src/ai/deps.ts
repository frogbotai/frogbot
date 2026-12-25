import type { Gateway } from '@frogbotai/gateway';

import type { FrogBot } from '../frogbot.js';

export function assertAIConfigured(frogbot: FrogBot): Gateway {
  if (!frogbot.gateway || !frogbot.config.ai) {
    throw new Error('AI is not configured. Add an `ai` block to your FrogBot config.');
  }

  return frogbot.gateway;
}

export function aiDeps(frogbot: FrogBot) {
  const gateway = assertAIConfigured(frogbot);

  return {
    gateway,
    config: frogbot.config.ai!,
    frogbot,
    logger: frogbot.logger,
  };
}
