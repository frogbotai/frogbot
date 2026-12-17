import { definePiece, type PieceOAuthRecipe } from 'frogbot/pieces';
import { z } from 'zod';

import { customApiCall } from './actions/customApiCall.js';
import { exportImageFills, exportNodes, renderPreview } from './actions/export.js';
import { findFrame, inspectNode } from './actions/read.js';
import { createFigmaClient, type FigmaAuth, figmaAuth, type FigmaClient } from './client.js';

export type { FigmaAuth, FigmaClient, FigmaErrorReason } from './client.js';
export { figmaAuth, FigmaError } from './client.js';
export { normalizeNodeId, parseFigmaLink } from './links.js';
export type { InspectedNode } from './nodes.js';

export const figmaActions = [
  'findFrame',
  'inspectNode',
  'renderPreview',
  'exportNodes',
  'exportImageFills',
  'customApiCall',
];

/** Figma's OAuth scopes. The piece's actions need only `file_content:read`. */
export const figmaScopes = {
  'file_content:read': 'file_content:read',
  'file_metadata:read': 'file_metadata:read',
  'file_versions:read': 'file_versions:read',
  'file_comments:read': 'file_comments:read',
  'file_comments:write': 'file_comments:write',
  'file_dev_resources:read': 'file_dev_resources:read',
  'file_dev_resources:write': 'file_dev_resources:write',
  'library_assets:read': 'library_assets:read',
  'library_content:read': 'library_content:read',
  'team_library_content:read': 'team_library_content:read',
  'projects:read': 'projects:read',
  'current_user:read': 'current_user:read',
  'webhooks:read': 'webhooks:read',
  'webhooks:write': 'webhooks:write',
} as const;

const refreshed = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().optional(),
  refresh_token: z.string().optional(),
});

/** Where Figma renews an OAuth token. Core's default `refresh_token` grant to `tokenUrl` fails. */
export const FIGMA_REFRESH_URL = 'https://api.figma.com/v1/oauth/refresh';

export const figmaOAuth = {
  authorizationUrl: 'https://www.figma.com/oauth',
  tokenUrl: 'https://api.figma.com/v1/oauth/token',
  tokenEndpointAuthMethod: 'client_secret_basic',
  pkce: true,
  scopes: { catalog: figmaScopes, defaults: ['file_content:read'] },
  toAuth: ({ tokens }) => ({
    accessToken: tokens.access_token ?? '',
    refreshToken: tokens.refresh_token,
    tokenType: 'oauth' as const,
  }),
  async refresh({ tokens, req, app }) {
    if (!tokens.refresh_token) throw new Error('[frogbot] Figma has no refresh token stored.');
    if (!app) throw new Error('[frogbot] Figma refresh needs the OAuth app.');

    const response = await fetch(FIGMA_REFRESH_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        authorization: `Basic ${Buffer.from(
          `${encodeURIComponent(app.clientId)}:${encodeURIComponent(app.clientSecret)}`,
        ).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ refresh_token: tokens.refresh_token }),
      redirect: 'error',
      signal: req.signal ?? undefined,
    });

    if (!response.ok) {
      throw new Error(`[frogbot] Figma token refresh failed (${response.status}).`);
    }

    return refreshed.parse(await response.json());
  },
} satisfies PieceOAuthRecipe<FigmaAuth, FigmaClient, never, keyof typeof figmaScopes>;

export const createFigma = definePiece({
  slug: 'figma',
  label: 'Figma',
  icon: 'brand-figma',
  admin: {
    description: 'Find frames, read designs, render previews and export images from Figma',
    group: 'Content and Files',
  },
  auth: figmaAuth,
  client: createFigmaClient,
  oauth: figmaOAuth,
  actions: [findFrame, inspectNode, renderPreview, exportNodes, exportImageFills, customApiCall],
});
