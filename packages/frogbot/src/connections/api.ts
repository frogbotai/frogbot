import { createHmac, randomBytes } from 'node:crypto';

import { getPayloadConfig } from '../config/getPayloadConfig.js';
import { frogbotError, type FrogBotErrorCode } from '../errors/catalog.js';
import type { FrogBotError } from '../errors/FrogBotError.js';
import { isFrogBotError } from '../errors/isFrogBotError.js';
import type { FrogBot } from '../frogbot.js';
import { pieceInstanceRuntime } from '../pieces/definePiece.js';
import type { PieceInstance, PieceJSON } from '../pieces/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { isId } from '../utilities/isId.js';
import { refreshOAuthConnection } from './oauth/refresh.js';
import { revokeOAuthConnection } from './oauth/revoke.js';
import { oauthScopes } from './oauth/scopes.js';
import { oauthAuth, parseOAuthTokens } from './oauth/tokens.js';
import {
  connectionEntry,
  connectionHolderKey,
  type ConnectionID,
  type ConnectionMetadata,
  type ConnectionOwner,
  ConnectionStore,
  type ConnectionStoredValue,
  defaultRow,
} from './store.js';
import type {
  ConnectionHolder,
  SanitizedConnectionEntry,
  SanitizedConnectionsConfig,
} from './types.js';

export type AuthorizationRequirement = {
  piece: string;
  oauth: boolean;
  secret: boolean;
  scopes: string[];
  authorizeUrl?: string;
};

export type ConnectionResolveArgs = {
  piece: PieceInstance;
  req: FrogBotRequest;
  scopes?: readonly string[];
  /** Pins one of the holder's linked accounts by row id; omitted, the default account is used. */
  connection?: ConnectionID;
  /**
   * The app slot to read, by its `app` name in `connections`. The request's user is not used, and
   * an unlinked slot throws `connection.not-linked`.
   */
  as?: string;
};

/** Whether `error` is a failure to resolve a linked account: a `connection.*` code. */
export function isConnectionError(error: unknown): error is FrogBotError {
  return isFrogBotError(error) && error.code.startsWith('connection.');
}

function canonicalJSON(value: PieceJSON): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

type ConnectionsState = {
  config: SanitizedConnectionsConfig;
  credentialKeys: Map<string, { fingerprint: string; key: object }>;
  frogbot: FrogBot;
  identitySecret: Buffer;
  storePromise?: Promise<ConnectionStore>;
};

const states = new WeakMap<Connections, ConnectionsState>();

export function connectionsState(connections: Connections): ConnectionsState {
  const state = states.get(connections);

  if (!state) throw new Error('Connections is not initialized');

  return state;
}

const RECONNECT = 'Reconnect it in Settings → Linked accounts.';

const rowKey = (holder: ConnectionHolder, id: ConnectionID) =>
  JSON.stringify([...connectionHolderKey(holder), String(id)]);

function rowProblem(
  row: ConnectionStoredValue,
  entry: SanitizedConnectionEntry,
): { code: FrogBotErrorCode; message: string; next: string } | undefined {
  if (row.status === 'revoked') {
    return { code: 'connection.revoked', message: 'is revoked', next: RECONNECT };
  }

  if (row.status !== 'active') {
    return { code: 'connection.unreadable', message: 'is in an error state', next: RECONNECT };
  }

  if (row.expiresAt) {
    const expiresAt = Date.parse(row.expiresAt);

    if (!Number.isFinite(expiresAt)) {
      return { code: 'connection.unreadable', message: 'has an invalid expiry', next: RECONNECT };
    }

    if (expiresAt <= Date.now()) {
      return { code: 'connection.expired', message: 'is expired', next: RECONNECT };
    }
  }

  const known = row.method === 'secret' || row.method === 'oauth';

  if (!known || !entry[row.method]) {
    return {
      code: 'connection.unreadable',
      message: 'uses an unavailable method',
      next: known
        ? `Enable \`${row.method}\` on its \`connections\` entry, or reconnect it in Settings → Linked accounts.`
        : RECONNECT,
    };
  }

  return undefined;
}

function credentialKey(
  { credentialKeys, identitySecret }: ConnectionsState,
  id: string,
  row: ConnectionStoredValue,
): object {
  const fingerprint = createHmac('sha256', identitySecret)
    .update(row.method)
    .update(canonicalJSON(row.credential))
    .digest('hex');

  let identity = credentialKeys.get(id);
  if (!identity || identity.fingerprint !== fingerprint) identity = { fingerprint, key: {} };

  credentialKeys.delete(id);
  credentialKeys.set(id, identity);

  if (credentialKeys.size > 512) {
    credentialKeys.delete(credentialKeys.keys().next().value!);
  }

  return identity.key;
}

async function requestOwner(
  frogbot: FrogBot,
  req: FrogBotRequest,
): Promise<ConnectionOwner | undefined> {
  const { admin } = await getPayloadConfig(frogbot.config);
  const user = req.user;

  if (user?.collection === admin.user && isId(user.id)) {
    return { id: user.id, collection: user.collection };
  }

  return undefined;
}

async function requireOwner(frogbot: FrogBot, req: FrogBotRequest): Promise<ConnectionOwner> {
  const owner = await requestOwner(frogbot, req);
  if (!owner) throw new Error('Connections require an owner from the admin user collection.');

  return owner;
}

export class Connections {
  constructor(frogbot: FrogBot, config: SanitizedConnectionsConfig) {
    states.set(this, {
      config,
      credentialKeys: new Map(),
      frogbot,
      identitySecret: randomBytes(32),
    });
  }

  get store(): Promise<ConnectionStore> {
    const state = connectionsState(this);

    return (state.storePromise ??= getPayloadConfig(state.frogbot.config).then(
      ({ admin }) =>
        new ConnectionStore({ frogbot: state.frogbot, config: state.config, userSlug: admin.user }),
    ));
  }

  async resolve(args: ConnectionResolveArgs): Promise<unknown> {
    return (await this.resolvePieceCredential(args)).auth;
  }

  async resolvePieceCredential({
    piece,
    req,
    scopes,
    connection,
    as,
  }: ConnectionResolveArgs): Promise<{ auth: unknown; key: object }> {
    const state = connectionsState(this);
    const { config, credentialKeys, frogbot } = state;
    const runtime = pieceInstanceRuntime(piece);
    const slug = piece.piece;
    if (
      as !== undefined &&
      (typeof as !== 'string' || !connectionEntry(config, { app: as, piece: slug }))
    ) {
      throw new Error(
        `[frogbot] No connection entry declares piece '${slug}' with app '${String(as)}'.`,
      );
    }

    if (!runtime.definition.auth) return { auth: undefined, key: piece };

    let holder: ConnectionHolder | undefined;
    if (as !== undefined) holder = { app: as };
    else {
      const owner = await requestOwner(frogbot, req);
      holder = owner && { owner };
    }

    let id: string | undefined;
    const fail = (
      code: FrogBotErrorCode,
      message: string,
      { next, cause }: { next?: string; cause?: unknown } = {},
    ): never => {
      if (id) credentialKeys.delete(id);
      const text = `Connection for '${slug}' ${message}`;
      if (cause !== undefined) {
        frogbot.logger.warn({ err: cause, piece: slug }, `[frogbot] ${text}`);
      }

      throw frogbotError(code, {
        detail: `${text}.`,
        ...(next ? { hint: next } : {}),
        data: { piece: slug },
        cause,
      });
    };

    const configured = connectionEntry(config, { app: as, piece: slug });
    const entry =
      configured &&
      (as !== undefined || configured.piece.slug === piece.slug || runtime.auth === undefined)
        ? configured
        : undefined;

    if (!entry && connection === undefined) {
      if (runtime.auth !== undefined) return { auth: runtime.auth, key: piece };

      throw frogbotError('connection.not-configured', {
        detail: `No \`connections\` entry declares '${slug}'.`,
        data: { piece: slug },
      });
    }

    const notLinked = as === undefined ? 'is not linked' : `app '${as}' is not linked`;
    let row;
    try {
      const store = await this.store;
      const rows = holder && entry ? await store.rows({ ...holder, piece: slug }) : [];
      const picked =
        connection === undefined
          ? defaultRow(rows)
          : rows.find((row) => String(row.id) === String(connection));

      if (connection !== undefined && !picked) {
        throw frogbotError('connection.forbidden', {
          detail: `Connection ${JSON.stringify(String(connection))} is not one of your '${slug}' accounts.`,
          data: { piece: slug },
        });
      }

      if (!picked && rows.length) {
        throw frogbotError('connection.ambiguous', {
          detail: `Connection for '${slug}' has several accounts and no default.`,
          data: { piece: slug },
        });
      }

      if (picked) id = rowKey(holder!, picked.id);
      row = picked && (await store.get({ ...holder!, piece: slug, id: picked.id }));
    } catch (error) {
      if (isConnectionError(error)) throw error;

      return fail('connection.unreadable', 'could not be read', {
        cause: error,
        next: 'Check the server log; if the credential key changed, reconnect it in Settings → Linked accounts.',
      });
    }

    if (!row || !entry) return fail('connection.not-linked', notLinked);

    if (
      row.status === 'active' &&
      row.method === 'oauth' &&
      entry.oauth &&
      row.expiresAt &&
      Date.parse(row.expiresAt) <= Date.now()
    ) {
      try {
        row = await refreshOAuthConnection({
          store: await this.store,
          holder: holder!,
          piece: entry.piece,
          id: row.id,
          req,
        });
      } catch (error) {
        return fail('connection.unreadable', 'could not be refreshed', {
          cause: error,
          next: RECONNECT,
        });
      }

      if (!row) return fail('connection.not-linked', notLinked);
    }

    const problem = rowProblem(row, entry);
    if (problem) return fail(problem.code, problem.message, { next: problem.next });

    const requiredScopes = scopes ?? (row.method === 'oauth' ? oauthScopes(entry.piece) : []);

    const missingScopes = [...new Set(requiredScopes)].filter(
      (scope) => !row.scopes.includes(scope),
    );

    if (missingScopes.length) {
      throw frogbotError('connection.missing-scopes', {
        detail: `Connection for '${slug}' is missing required scopes.`,
        data: { piece: slug, missingScopes },
      });
    }

    let auth: unknown;
    try {
      auth =
        row.method === 'oauth'
          ? oauthAuth({ piece, tokens: parseOAuthTokens(row.credential) })
          : runtime.definition.auth.parse(row.credential);
    } catch {
      return fail('connection.unreadable', 'has invalid credentials', { next: RECONNECT });
    }

    return { auth, key: credentialKey(state, id!, row) };
  }

  async list({ req }: { req: FrogBotRequest }) {
    const { credentialKeys, frogbot } = connectionsState(this);
    const owner = await requireOwner(frogbot, req);
    const rows = await (await this.store).list({ owner });
    const prefix = `${JSON.stringify(connectionHolderKey({ owner })).slice(0, -1)},`;
    const current = new Set(rows.map((row) => rowKey({ owner }, row.id)));

    for (const id of credentialKeys.keys()) {
      if (id.startsWith(prefix) && !current.has(id)) credentialKeys.delete(id);
    }

    return rows;
  }

  /**
   * Every linked app slot, without credentials. Only users of the admin collection may read them.
   */
  async slots({ req }: { req: FrogBotRequest }): Promise<ConnectionMetadata[]> {
    const { frogbot } = connectionsState(this);
    await requireOwner(frogbot, req);

    return (await this.store).slots();
  }

  /**
   * Disconnects the app slot `app` for `piece`: ends an OAuth session at the provider when the
   * recipe can, then deletes the row. Only users of the admin collection may do this.
   */
  async deleteSlot({
    req,
    app,
    piece,
  }: {
    req: FrogBotRequest;
    app: string;
    piece: string;
  }): Promise<boolean> {
    const { config, credentialKeys, frogbot } = connectionsState(this);
    await requireOwner(frogbot, req);

    const entry = connectionEntry(config, { app, piece });
    if (!entry) return false;
    const store = await this.store;
    const holder = { app };
    const row = defaultRow(await store.rows({ ...holder, piece }));
    if (!row) return false;
    if (entry.oauth) {
      await revokeOAuthConnection({ store, holder, piece: entry.piece, id: row.id, req });
    }

    const deleted = await store.delete({ ...holder, piece, id: row.id });
    credentialKeys.delete(rowKey(holder, row.id));

    return deleted;
  }

  async delete({ req, id }: { req: FrogBotRequest; id: ConnectionID }): Promise<boolean> {
    const { config, credentialKeys, frogbot } = connectionsState(this);
    const owner = await requireOwner(frogbot, req);
    const store = await this.store;
    const row = (await this.list({ req })).find((row) => String(row.id) === String(id));
    if (!row) return false;

    if (row.method === 'oauth') {
      const entry = connectionEntry(config, { piece: row.piece });

      if (entry) {
        await revokeOAuthConnection({
          store,
          holder: { owner },
          piece: entry.piece,
          id: row.id,
          req,
        });
      }
    }

    const deleted = await store.delete({ owner, piece: row.piece, id: row.id });
    if (deleted) credentialKeys.delete(rowKey({ owner }, row.id));

    return deleted;
  }

  /** Makes the caller's row `id` the default account of its piece; `undefined` if it isn't theirs. */
  async setDefault({ req, id }: { req: FrogBotRequest; id: ConnectionID }) {
    const { config, frogbot } = connectionsState(this);
    const owner = await requireOwner(frogbot, req);
    const store = await this.store;
    const row = (await store.list({ owner })).find((row) => String(row.id) === String(id));
    if (!row || !connectionEntry(config, { piece: row.piece })) return;

    return store.setDefault({ owner, piece: row.piece, id: row.id });
  }

  async authorizations({
    pieces,
    req,
  }: {
    pieces: readonly PieceInstance[];
    req: FrogBotRequest;
  }): Promise<AuthorizationRequirement[]> {
    const { config, frogbot } = connectionsState(this);
    const requirements = new Map<string, AuthorizationRequirement>();
    const { routes } = await getPayloadConfig(frogbot.config);

    for (const piece of new Set(pieces)) {
      const entry = connectionEntry(config, { piece: piece.piece });
      if (!entry) continue;
      try {
        await this.resolve({ piece, req });
      } catch (error) {
        if (
          !isConnectionError(error) ||
          error.code === 'connection.ambiguous' ||
          error.code === 'connection.forbidden'
        ) {
          throw error;
        }

        requirements.set(piece.piece, {
          piece: piece.piece,
          oauth: entry.oauth,
          secret: entry.secret,
          scopes: entry.oauth ? oauthScopes(entry.piece) : [],
          ...(entry.oauth
            ? {
                authorizeUrl: `${routes.api}/connections/${encodeURIComponent(piece.piece)}/authorize`,
              }
            : {}),
        });
      }
    }

    return [...requirements.values()];
  }
}
