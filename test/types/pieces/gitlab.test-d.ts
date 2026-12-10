import { createGitlab, defineGitlab } from '@frogbotai/piece-gitlab';
import { expectTypeOf } from 'vitest';

const gitlab = createGitlab({ auth: { accessToken: 'token' } });

const _mergeRequest = gitlab.getMergeRequest({
  input: { project: 'group/app', mergeRequestIid: 7 },
});

expectTypeOf<Parameters<typeof gitlab.approveMergeRequest>[0]['input']>().toEqualTypeOf<{
  project: string | number;
  mergeRequestIid: unknown;
  sha: string;
}>();

expectTypeOf<Awaited<typeof _mergeRequest>['web_url']>().toEqualTypeOf<string>();

expectTypeOf<Awaited<ReturnType<typeof gitlab.listPipelineJobs>>['nextPage']>().toEqualTypeOf<
  number | null
>();

const _createIssueRejectsGetIssueInput = () =>
  // @ts-expect-error createIssue does not accept getIssue input
  gitlab.createIssue({ input: { project: 'group/app', issueIid: 12 } });

expectTypeOf<keyof typeof gitlab.triggers>().toEqualTypeOf<
  'mergeRequestActivity' | 'commentCreated' | 'pipelineFinished'
>();

expectTypeOf(gitlab.triggers.pipelineFinished.type).toEqualTypeOf<'webhook'>();

const app = { clientId: 'client', clientSecret: 'secret' };

defineGitlab({ baseUrl: 'https://gitlab.example.com', slug: 'gitlab-internal' })({
  oauth: app,
  scopes: ({ defaultScopes }) => [...defaultScopes, 'read_repository'],
});

// @ts-expect-error repo is not a GitLab scope name
createGitlab({ oauth: app, scopes: ['repo'] });
