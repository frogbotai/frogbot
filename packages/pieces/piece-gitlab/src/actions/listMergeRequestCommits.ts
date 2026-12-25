import { z } from 'zod';

import { defineAction } from '../define.js';
import {
  mergeRequestIid,
  mergeRequestLine,
  pageFields,
  pageOutput,
  pageQuery,
  project,
  projectPath,
} from '../fields.js';
import { commit } from '../resources.js';

const output = pageOutput(commit);

export const listMergeRequestCommits = defineAction({
  slug: 'listMergeRequestCommits',
  label: { en: 'List merge request commits' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `listed the commits of GitLab merge request ${ref}`,
          'listed GitLab merge request commits',
        )
      : `listed commits of ${calls.length} GitLab merge requests`,
  description: 'List the commits in a merge request.',
  input: z.object({ project, mergeRequestIid, ...pageFields }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/commits`,
      commit,
      { query: pageQuery(input), signal },
    ),
});
