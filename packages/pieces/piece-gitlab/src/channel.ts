import { GitLabAdapter, type GitLabRawMessage } from '@chat-adapter/gitlab';
import { findUserByEmail, type PieceChannel } from 'frogbot/pieces';
import { z } from 'zod';

import { createGitlabClient, type GitlabClient } from './client.js';
import type { GitlabAuth, GitlabOptions } from './config.js';
import { gitlabQuestions } from './questions/index.js';
import { sameSecret, validSignature } from './webhook.js';

type AdapterRequestOptions = Parameters<GitLabAdapter['request']>[2];

type AdapterPostable = Parameters<GitLabAdapter['postMessage']>[1];

const QUICK_ACTION = /^(\s*)\//gm;

/**
 * Escapes every line that starts with `/`, such as `/approve` or `/merge`, because GitLab runs a
 * comment's quick actions as its author. Lines inside code are escaped too: a parser that
 * disagrees with GitLab about where code ends would let a quick action through.
 */
export function escapeQuickActions(body: string): string {
  return body.replace(QUICK_ACTION, '$1\\/');
}

/**
 * The Chat SDK GitLab adapter, with every API call sent through the piece's pinned client
 * (redirects refused), the webhook checked by the piece's own rule, and quick actions escaped in
 * everything it posts.
 */
export class FrogBotGitLabAdapter extends GitLabAdapter {
  private readonly client: GitlabClient;

  constructor({ auth, options, root }: { auth: GitlabAuth; options: GitlabOptions; root: URL }) {
    const client = createGitlabClient({ auth, root });
    const { botUserId, botUsername, webhookSecret, webhookSigningToken } = options;

    super({
      token: auth.accessToken,
      apiUrl: client.api,
      userName: botUsername ?? '',
      botUserId,
      webhookVerifier: (request, body) =>
        Boolean(
          (webhookSecret && sameSecret(request.headers.get('x-gitlab-token'), webhookSecret)) ||
          (webhookSigningToken &&
            validSignature({ body, headers: request.headers, signingToken: webhookSigningToken })),
        ),
    });

    this.client = client;
    this._botUserId = botUserId ?? null;
  }

  protected override async rawRequest(
    method: string,
    path: string,
    options: AdapterRequestOptions = {},
  ): Promise<Response> {
    const response = await this.client.raw(path, { ...options, method });

    if (!response.ok) await this.throwApiError(response, method, path);

    return response;
  }

  protected override buildMessage(raw: GitLabRawMessage, id: string) {
    const message = super.buildMessage(raw, id);

    if (!this.userName) message.isMention = false;

    return message;
  }

  protected override renderBody(message: AdapterPostable): string {
    return escapeQuickActions(super.renderBody(message));
  }
}

/** The GitLab chat channel: mentions in merge request and issue comments start a chat. */
export function gitlabChannel({
  root,
  slug,
}: {
  root: URL;
  slug: string;
}): PieceChannel<GitlabAuth, GitlabOptions, GitlabClient> {
  return {
    adapter({ auth, options }) {
      if (!options.webhookSecret && !options.webhookSigningToken) {
        throw new Error('GitLab channels require a webhookSecret or webhookSigningToken option.');
      }

      return new FrogBotGitLabAdapter({ auth, options, root });
    },
    async identity({ author, client, req }) {
      if (!/^\d+$/.test(author.userId)) return null;

      const user = await client.request(
        `/users/${author.userId}`,
        z.looseObject({ email: z.string().nullish(), public_email: z.string().nullish() }),
      );

      const email = z
        .email()
        .safeParse((user.email || user.public_email || '').trim().toLowerCase());

      if (!email.success) return null;

      return findUserByEmail(req, email.data);
    },
    questions: gitlabQuestions(slug),
  };
}
