import { createGraphClient, microsoftCloud } from '@frogbotai/piece-microsoft';
import { z } from 'zod';

import { microsoftOutlookAuth } from './config.js';

type AppToken = { accessToken: string; expiresAt: number };

/** App-only tokens by cloud, tenant and client id, shared by every client one factory builds. */
export type AppTokenCache = Map<string, Promise<AppToken>>;

export type MicrosoftOutlookClient = ReturnType<typeof createMicrosoftOutlookClient>;

const longestRetryWait = 6 * 60 * 1000;
const refreshMargin = longestRetryWait + 60 * 1000;
const sharedTenants = new Set(['common', 'organizations', 'consumers']);

const tokenError = z.object({ error_description: z.string() });

const tokenResponse = z.object({ access_token: z.string().min(1), expires_in: z.coerce.number() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createMicrosoftOutlookClient(auth: unknown, tokens: AppTokenCache) {
  const credential = microsoftOutlookAuth.parse(auth);
  const cloud = microsoftCloud(credential.cloud);
  const baseUrl = cloud.graphUrl;
  const appOnly = !credential.accessToken;

  if (appOnly && (!credential.clientId || !credential.clientSecret || !credential.mailbox)) {
    throw new Error(
      'Microsoft Outlook needs a linked account, or clientId, clientSecret and mailbox for app-only access.',
    );
  }

  if (appOnly && sharedTenants.has(credential.tenantId.toLowerCase())) {
    throw new Error('Microsoft Outlook app-only access needs your directory tenant ID.');
  }

  const mailbox = appOnly ? `/users/${encodeURIComponent(credential.mailbox!)}` : '/me';
  const tokenKey = `${credential.cloud}|${credential.tenantId}|${credential.clientId}`;

  async function fetchAppToken(signal?: AbortSignal): Promise<AppToken> {
    const response = await fetch(
      `https://${cloud.loginHost}/${encodeURIComponent(credential.tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: credential.clientId!,
          client_secret: credential.clientSecret!,
          scope: `${baseUrl}/.default`,
        }),
        redirect: 'error',
        signal,
      },
    );

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      const parsed = tokenError.safeParse(parseJson(detail));
      const description = parsed.success ? parsed.data.error_description : detail;

      throw new Error(
        `Microsoft app-only sign-in failed (${response.status})${description ? `: ${description}` : ''}`,
      );
    }

    const token = tokenResponse.parse(await response.json());

    return { accessToken: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
  }

  async function accessToken(signal?: AbortSignal) {
    if (credential.accessToken) return credential.accessToken;

    const cached = await tokens.get(tokenKey)?.catch(() => undefined);

    if (cached && cached.expiresAt - refreshMargin > Date.now()) return cached.accessToken;

    const pending = fetchAppToken(signal);

    tokens.set(tokenKey, pending);

    pending.catch(() => {
      if (tokens.get(tokenKey) === pending) tokens.delete(tokenKey);
    });

    return (await pending).accessToken;
  }

  return { ...createGraphClient({ graphUrl: baseUrl, accessToken }), mailbox };
}
