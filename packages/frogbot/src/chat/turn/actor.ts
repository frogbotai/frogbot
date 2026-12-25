import { signInStrategyName } from '../../auth/signIn/strategy.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { TurnActor } from './types.js';

/**
 * Whether a message this request sends can run later. A waiting message keeps only its author and
 * runs as that user's record, so FrogBot's own sign-ins can wait. A custom auth strategy can add
 * limits the record doesn't hold, such as an API key's, and they would be lost.
 */
export function canRunLater(req: FrogBotRequest): boolean {
  const user = req.user as { _strategy?: string; collection?: string } | null;

  return (
    !user?._strategy ||
    user._strategy === 'local-jwt' ||
    user._strategy === signInStrategyName(user.collection ?? '')
  );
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
