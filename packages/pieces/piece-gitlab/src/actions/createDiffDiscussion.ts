import { z } from 'zod';

import { defineAction } from '../define.js';
import { mergeRequestIid, mergeRequestLine, project, projectPath } from '../fields.js';
import { diffRefs, discussion } from '../resources.js';

const sha = z.string().regex(/^[\da-f]{7,64}$/i);

export const createDiffDiscussion = defineAction({
  slug: 'createDiffDiscussion',
  label: { en: 'Comment on a diff line' },
  summary: ({ calls }) =>
    calls.length === 1
      ? mergeRequestLine(
          calls[0].input,
          (ref) => `commented on a line of GitLab merge request ${ref}`,
          'commented on a GitLab merge request line',
        )
      : `added ${calls.length} GitLab line comments`,
  description:
    'Start a discussion on a line of a merge request’s diff. Give newLine for an added or unchanged line, oldLine for a removed one, or both for an unchanged line. The diff SHAs default to the merge request’s latest version.',
  input: z
    .object({
      project,
      mergeRequestIid,
      body: z.string().min(1),
      newPath: z.string().min(1),
      oldPath: z.string().min(1).optional(),
      newLine: z.number().int().positive().optional(),
      oldLine: z.number().int().positive().optional(),
      baseSha: sha.optional(),
      startSha: sha.optional(),
      headSha: sha.optional(),
    })
    .refine((input) => input.newLine !== undefined || input.oldLine !== undefined, {
      message: 'Give newLine, oldLine, or both.',
      path: ['newLine'],
    }),
  output: discussion,
  idempotent: false,
  async run({ client, input, signal }) {
    const path = `${projectPath(input.project)}/merge_requests/${input.mergeRequestIid}`;
    const refs =
      input.baseSha && input.startSha && input.headSha
        ? { base_sha: input.baseSha, start_sha: input.startSha, head_sha: input.headSha }
        : (await client.request(path, z.looseObject({ diff_refs: diffRefs.nullish() }), { signal }))
            .diff_refs;

    if (!refs) throw new Error('GitLab merge request has no diff yet.');

    return client.request(`${path}/discussions`, discussion, {
      method: 'POST',
      body: {
        body: input.body,
        position: {
          position_type: 'text',
          base_sha: refs.base_sha,
          start_sha: refs.start_sha,
          head_sha: refs.head_sha,
          new_path: input.newPath,
          old_path: input.oldPath ?? input.newPath,
          new_line: input.newLine,
          old_line: input.oldLine,
        },
      },
      signal,
    });
  },
});
