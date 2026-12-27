import { z } from 'zod';

import { type GithubClient, repoPath } from './client.js';
import { branchOutput, githubObject, issueOutput, repositoryInput, userOutput } from './schemas.js';

type OptionArgs = { client: GithubClient; input: Record<string, unknown>; signal?: AbortSignal };

export async function repositories({ client, signal }: OptionArgs) {
  const values = await client.listAll('/user/repos', githubObject, { signal });

  return values.flatMap((value) => {
    const parsed = z.looseObject({ name: z.string(), owner: userOutput }).safeParse(value);

    return parsed.success
      ? [
          {
            label: `${parsed.data.owner.login}/${parsed.data.name}`,
            value: `${parsed.data.owner.login}/${parsed.data.name}`,
          },
        ]
      : [];
  });
}

function repoOptions<TSchema extends z.ZodType>(
  resource: string,
  schema: TSchema,
  toOption: (value: z.output<TSchema>) => { label: string; value: string },
) {
  return async ({ client, input, signal }: OptionArgs) => {
    const repository = repositoryInput.safeParse(input.repository);
    if (!repository.success) return [];

    const path = `${repoPath(repository.data)}/${resource}`;
    const values = await client.listAll(path, schema, { signal });

    return values.map(toOption);
  };
}

const byName = ({ name }: { name: string }) => ({ label: name, value: name });

export const branches = repoOptions('branches', branchOutput, byName);

export const issues = repoOptions('issues', issueOutput, ({ number, title }) => ({
  label: `#${number} - ${title}`,
  value: String(number),
}));

export const labels = repoOptions('labels', z.looseObject({ name: z.string() }), byName);

export const assignees = repoOptions('assignees', userOutput, ({ login }) => ({
  label: login,
  value: login,
}));

export const milestones = repoOptions(
  'milestones',
  z.looseObject({ number: z.number().int(), title: z.string() }),
  ({ number, title }) => ({ label: title, value: String(number) }),
);

export const repositoryOptions = { repository: repositories };
