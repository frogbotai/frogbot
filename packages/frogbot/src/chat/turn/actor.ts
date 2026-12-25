import type { DocID } from '../../collections/config/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { TurnActor } from './types.js';

/**
 * Whether the request signed in with an API key. A queued message keeps only its author and runs
 * later as that person, so a key can neither queue a message nor change a queued one: its limits
 * would be lost.
 */
export function isApiKeyRequest(req: FrogBotRequest): boolean {
  return (req.user as { _strategy?: string } | null)?._strategy === 'api-key';
}

export function actorFromRequest(
  req: FrogBotRequest,
  { via }: { via?: TurnActor['via'] } = {},
): TurnActor {
  const channel = req.context.channel;
  const user: { collection?: string; id: DocID } | null = req.user;

  return {
    user: user ? { collection: user.collection ?? '', id: user.id } : null,
    ...(via && !channel ? { via } : {}),
    ...(channel
      ? {
          channel: {
            piece: channel.piece,
            id: channel.author.id,
            ...(channel.author.username ? { username: channel.author.username } : {}),
            ...(channel.author.name ? { name: channel.author.name } : {}),
          },
        }
      : {}),
  };
}
