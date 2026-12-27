import { frogbotError } from '../../errors/catalog.js';
import { pieceInstanceRuntime } from '../../pieces/definePiece.js';
import type { PieceInstance } from '../../pieces/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import type { ConnectionID, ConnectionStore, ConnectionStoredValue } from '../store.js';
import type { ConnectionHolder } from '../types.js';
import { oauthAuth, oauthTokenMetadata, parseOAuthTokens, refreshOAuthTokens } from './tokens.js';

export async function refreshOAuthConnection({
  store,
  holder,
  piece,
  id,
  req,
}: {
  store: ConnectionStore;
  holder: ConnectionHolder;
  piece: PieceInstance;
  id: ConnectionID;
  req: FrogBotRequest;
}): Promise<ConnectionStoredValue | undefined> {
  return store.withLock({
    ...holder,
    piece: piece.piece,
    wait: 30_000,
    fn: async (locked) => {
      const row = await locked.get(id);
      if (
        !row ||
        row.status !== 'active' ||
        row.method !== 'oauth' ||
        !row.expiresAt ||
        !Number.isFinite(Date.parse(row.expiresAt)) ||
        Date.parse(row.expiresAt) > Date.now()
      ) {
        return row;
      }

      const unchanged = async () => {
        const current = await locked.get(id);

        return { current, same: JSON.stringify(current) === JSON.stringify(row) };
      };

      let credential;
      let metadata;
      try {
        credential = await refreshOAuthTokens({
          piece,
          tokens: parseOAuthTokens(row.credential),
          req,
          signal: locked.signal,
        });

        oauthAuth({ piece, tokens: credential });

        metadata = oauthTokenMetadata({
          tokens: credential,
          scopes: row.scopes,
          lifetime: pieceInstanceRuntime(piece).definition.oauth?.tokenLifetime,
        });

        if (metadata.expiresAt && Date.parse(metadata.expiresAt) <= Date.now()) {
          throw frogbotError('oauth.refresh');
        }
      } catch (cause) {
        const { current, same } = await unchanged();
        if (!same) return current;
        await locked.upsert({ ...row, status: 'error', reconnect: row.id });
        throw frogbotError('oauth.refresh', { cause });
      }

      const { current, same } = await unchanged();
      if (!same) return current;
      const saved = await locked.upsert({
        ...row,
        ...metadata,
        credential,
        status: 'active',
        reconnect: row.id,
      });

      return { ...saved, credential };
    },
  });
}
