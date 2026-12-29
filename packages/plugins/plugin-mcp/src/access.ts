import { apiKeyChallenge, apiKeyRefusal } from '@frogbotai/plugin-api-keys';
import type { AuthorizedMCP, SanitizedMCPPluginConfig } from '@payloadcms/plugin-mcp';
import { filterMCPItems } from '@payloadcms/plugin-mcp/internal';
import { APIError, type AuthStrategy, type AuthStrategyResult, type FrogBotRequest } from 'frogbot';
import {
  attachRegisteredFrogBot,
  executeAuthStrategy,
  isInternalCollection,
} from 'frogbot/internal';
import type { PayloadRequest } from 'payload';
import { UnauthorizedError } from 'payload';

import { withSlugInput } from './slugInput.js';
import { writeLikeChat } from './writes.js';

/** The API key plugin's strategy and the auth collection it signs people in to. */
export type ApiKeySignIn = { collection: string; strategy: AuthStrategy };

type AuthorizeMcpOptions = {
  apiKeys?: ApiKeySignIn;
  pluginConfig: SanitizedMCPPluginConfig;
  req: PayloadRequest;
  resourceMetadataURL?: string;
};

type User = AuthStrategyResult['user'];

async function signInWithKey(apiKeys: ApiKeySignIn, req: FrogBotRequest): Promise<User> {
  const { collection, strategy } = apiKeys;

  try {
    const { user } = await executeAuthStrategy({
      collection,
      strategy,
      frogbot: req.frogbot,
      headers: req.headers,
      req,
      strategyName: strategy.name,
    });

    return user && { ...user, collection: user.collection ?? collection };
  } catch {
    return null;
  }
}

async function signInWithApp(req: FrogBotRequest): Promise<User> {
  const headers = new Headers(req.headers);

  headers.set('DisableAutologin', 'true');

  return (await req.frogbot.auth({ headers, req })).user;
}

/**
 * Signs the request in with a FrogBot API key where the app has them, then with the app's own
 * strategies, and returns the MCP items the user can reach, without FrogBot's own collections.
 * Access is always enforced, whatever the request asks.
 */
export async function authorizeMcp({
  apiKeys,
  pluginConfig,
  req,
  resourceMetadataURL,
}: AuthorizeMcpOptions): Promise<AuthorizedMCP> {
  const frogbotReq = attachRegisteredFrogBot(req);

  const user =
    (apiKeys && (await signInWithKey(apiKeys, frogbotReq))) ?? (await signInWithApp(frogbotReq));

  if (!user) {
    const refusal = apiKeyRefusal(frogbotReq);
    const challenge = [
      resourceMetadataURL && `resource_metadata="${resourceMetadataURL}"`,
      refusal && apiKeyChallenge(refusal),
    ].filter(Boolean);

    if (challenge.length) {
      req.responseHeaders = new Headers(req.responseHeaders);

      req.responseHeaders.set('WWW-Authenticate', `Bearer ${challenge.join(', ')}`);
    }

    throw refusal ? new APIError(refusal, 401, null, true) : new UnauthorizedError();
  }

  req.user = user as PayloadRequest['user'];

  const internal = new Set(
    Object.values(frogbotReq.frogbot.collections)
      .filter(({ config }) => isInternalCollection(config))
      .map(({ slug }) => slug),
  );

  const items = await filterMCPItems({
    items: pluginConfig.items.filter(
      (item) => item.type !== 'collectionTool' || !internal.has(item.collectionSlug),
    ),
    overrideAccess: false,
    req,
  });

  return {
    items: items.map((item) => writeLikeChat(withSlugInput(item), frogbotReq)),
    overrideAccess: false,
  };
}
