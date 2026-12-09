import type { FrogBotRequest } from '../../types/request.js';
import { hasAgentAccess } from '../service.js';
import type { AgentProfile } from '../types.js';
import type { AskTarget } from './tool.js';

export function toAskTarget({
  slug,
  profile,
}: {
  slug: string;
  profile?: AgentProfile;
}): AskTarget {
  return { slug, name: profile?.name, description: profile?.description };
}

/** The agents in `asks` this run may consult: all of them on a trusted run, else those the person can use. */
export async function usableAskTargets({
  req,
  slugs,
  overrideAccess,
}: {
  req: FrogBotRequest;
  slugs: readonly string[];
  overrideAccess: boolean;
}): Promise<AskTarget[]> {
  const agents = slugs.flatMap((slug) => {
    const agent = req.frogbot.agents[slug];

    return agent ? [agent] : [];
  });

  const usable = overrideAccess
    ? agents.map(() => true)
    : await Promise.all(agents.map((agent) => hasAgentAccess({ req, agent })));

  return agents
    .filter((_, index) => usable[index])
    .map(({ slug, config }) => toAskTarget({ slug, profile: config.profile }));
}
