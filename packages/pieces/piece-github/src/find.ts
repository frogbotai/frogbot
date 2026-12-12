import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction } from './define.js';
import { repositoryOptions } from './options.js';
import {
  branchOutput,
  findBranchOutput,
  findIssueOutput,
  findUserOutput,
  issueOutput,
  repositoryInput,
} from './schemas.js';

const repository = { repository: repositoryInput };

export const findBranch = defineAction({
  slug: 'findBranch',
  label: { en: 'Find branch' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.branch,
          (branch) => `looked up GitHub branch ${branch}`,
          'looked up a GitHub branch',
        )
      : `looked up ${calls.length} GitHub branches`,
  description: 'Find a branch by its exact name.',
  input: z.object({ ...repository, branch: z.string().min(1) }),
  output: findBranchOutput,
  idempotent: true,
  options: repositoryOptions,
  async run({ client, input }) {
    try {
      const result = await client.request(
        `/repos/${input.repository.owner}/${input.repository.repo}/branches/${input.branch}`,
        branchOutput,
      );

      return { found: true, result };
    } catch (error) {
      if (error instanceof Error && error.message.includes('(404)')) {
        return { found: false, result: {} };
      }

      throw error;
    }
  },
});

export const findIssue = defineAction({
  slug: 'findIssue',
  label: { en: 'Find issue' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `searched GitHub issues for ${title}`,
          'searched GitHub issues',
        )
      : `searched GitHub issues ${calls.length} times`,
  description: 'Find an issue by title.',
  input: z.object({
    ...repository,
    title: z.string().min(1),
    state: z.enum(['open', 'closed', 'all']),
  }),
  output: findIssueOutput,
  idempotent: true,
  options: repositoryOptions,
  async run({ client, input }) {
    const state = input.state === 'all' ? '' : ` state:${input.state}`;
    const result = await client.request(
      '/search/issues',
      z.looseObject({ total_count: z.number().int(), items: z.array(issueOutput) }),
      {
        query: {
          q: `repo:${input.repository.owner}/${input.repository.repo} is:issue in:title "${input.title}"${state}`,
          per_page: 1,
        },
      },
    );

    return { found: result.total_count > 0, result: result.items };
  },
});

export const findUser = defineAction({
  slug: 'findUser',
  label: { en: 'Find user' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.username,
          (username) => `looked up GitHub user ${username}`,
          'looked up a GitHub user',
        )
      : `looked up ${calls.length} GitHub users`,
  description: 'Find a GitHub user by login.',
  input: z.object({ username: z.string().min(1) }),
  output: findUserOutput,
  idempotent: true,
  async run({ client, input }) {
    try {
      const result = await client.request(
        `/users/${input.username}`,
        z.looseObject({ id: z.number().int(), login: z.string() }),
      );

      return { found: true, result };
    } catch (error) {
      if (error instanceof Error && error.message.includes('(404)')) {
        return { found: false, result: {} };
      }

      throw error;
    }
  },
});
