import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { ChatDocument } from '../findChat.js';
import type { TurnActor } from './types.js';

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
