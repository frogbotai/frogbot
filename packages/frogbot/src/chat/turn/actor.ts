import { signInStrategyName } from '../../auth/signIn/strategy.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { ChatDocument } from '../findChat.js';
import type { TurnJobInput } from './hostTurn.js';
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

/** The user a turn runs as, loaded again by id; `undefined` when that user no longer exists. */
export async function findActorUser({
  frogbot,
  user,
}: {
  frogbot: FrogBot;
  user: TurnActor['user'];
}): Promise<FrogBotRequest['user'] | undefined> {
  if (!user) return null;

  const collection = user.collection || (await frogbot.config._internal.payloadConfig).admin.user;

  const found = await frogbot.findByID({
    collection,
    id: user.id,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
  });

  return found ? { ...found, collection } : undefined;
}

/** The request a job turn runs with, or `undefined` when the user it runs as no longer exists. */
export async function requestForTurnJob({
  frogbot,
  input,
}: {
  frogbot: FrogBot;
  input: TurnJobInput;
}): Promise<FrogBotRequest | undefined> {
  const user = await findActorUser({ frogbot, user: input.user });

  if (user === undefined) return undefined;

  return frogbot.createRequest({
    user,
    context: input.context,
    ...(input.locale ? { locale: input.locale } : {}),
  });
}

export async function requestForActor({
  frogbot,
  chat,
  actor,
}: {
  frogbot: FrogBot;
  chat: ChatDocument;
  actor?: TurnActor | null;
}): Promise<FrogBotRequest> {
  const user = (await findActorUser({ frogbot, user: actor?.user ?? null })) ?? null;
  const channel = actor?.channel;
  const threadId = chat.channelThread?.thread.id;

  return frogbot.createRequest({
    user,
    ...(channel && threadId
      ? {
          context: {
            channel: {
              piece: channel.piece,
              threadId,
              author: {
                id: channel.id,
                ...(channel.username ? { username: channel.username } : {}),
                ...(channel.name ? { name: channel.name } : {}),
              },
            },
          },
        }
      : {}),
  });
}
