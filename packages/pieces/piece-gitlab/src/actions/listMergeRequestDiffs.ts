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
import { diff } from '../resources.js';

const output = pageOutput(diff);

export const listMergeRequestDiffs = defineAction({
  slug: 'listMergeRequestDiffs',
  label: { en: 'List merge request diffs' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `read the diff of GitLab merge request ${ref}`,
          'read a GitLab merge request diff',
        )
      : `read ${calls.length} GitLab merge request diff pages`,
  description:
    'List the changed files of a merge request with their diffs, one page at a time. Follow nextPage until it is null.',
  input: z.object({ project, mergeRequestIid, ...pageFields }),
  output,
  idempotent: true,
  run: ({ client, input, signal }) =>
    client.page(
      `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}/diffs`,
      diff,
      { query: pageQuery(input), signal },
    ),
});
