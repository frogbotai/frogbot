import { z } from 'zod';

export const gitlabAuth = z.object({
  accessToken: z.string().min(1).meta({
    label: 'Access token',
    description: 'A personal, project or group access token with the api scope.',
    secret: true,
  }),
});

export type GitlabAuth = z.output<typeof gitlabAuth>;

export const gitlabOptions = z.object({
  webhookSecret: z.string().min(1).optional().meta({
    label: 'Webhook secret token',
    description: 'The secret token set on a GitLab webhook, sent as X-Gitlab-Token.',
    secret: true,
  }),
  webhookSigningToken: z
    .string()
    .regex(/^(?:whsec_)?[A-Za-z\d+/]{43}=$/, 'Use the whsec_ signing token GitLab shows.')
    .optional()
    .meta({
      label: 'Webhook signing token',
      description: 'The whsec_ signing token generated on a GitLab webhook.',
      secret: true,
    }),
  botUsername: z.string().min(1).optional().meta({
    label: 'Bot username',
    description:
      'The GitLab username people mention to talk to the agent. Read from the token when unset.',
  }),
  botUserId: z.coerce.number().int().positive().optional().meta({
    label: 'Bot user ID',
    description:
      "The bot user's numeric ID, so the channel ignores its own comments. Read from the token when unset.",
  }),
});

export type GitlabOptions = z.output<typeof gitlabOptions>;

export const gitlabScopes = {
  api: 'api',
  read_api: 'read_api',
  read_user: 'read_user',
  read_repository: 'read_repository',
  write_repository: 'write_repository',
  openid: 'openid',
  profile: 'profile',
  email: 'email',
} as const;

/** Where a GitLab piece points: gitlab.com (the default) or a self-managed install. */
export type GitlabSettings = {
  /** The GitLab address, such as `https://gitlab.example.com` or `https://example.com/gitlab`. */
  baseUrl?: string;
  /** The piece slug. Give each GitLab install its own, such as `gitlab-internal`. */
  slug?: string;
};

/** Parses a GitLab address into its root, without a trailing slash: plain `https:` only. */
export function gitlabRoot(baseUrl = 'https://gitlab.com'): URL {
  const path = /^https:\/\/[^/?#@]+(?<path>(?:\/[^?#]*)?)$/i.exec(baseUrl)?.groups?.path;

  if (
    path === undefined ||
    /[\s\\%\p{Cc}]/u.test(baseUrl) ||
    path.split('/').some((part) => part === '.' || part === '..') ||
    !URL.canParse(baseUrl)
  ) {
    throw new Error(
      `GitLab baseUrl must be a plain https URL, with no username or password, such as https://gitlab.example.com.`,
    );
  }

  const url = new URL(baseUrl);

  url.pathname = url.pathname.replace(/\/+$/, '');

  return url;
}
