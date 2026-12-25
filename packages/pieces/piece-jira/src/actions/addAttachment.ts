import { pieceFileInput } from 'frogbot/pieces';
import { z } from 'zod';

import { aboutIssue, issueKey } from '../config.js';
import { defineAction } from '../define.js';
import { loadFile } from '../files.js';
import { attachment, issuePath } from '../records.js';
import { issueOptions } from './options.js';

export const addAttachment = defineAction({
  slug: 'addAttachment',
  label: { en: 'Add attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? aboutIssue(calls[0].input.issueKey, 'attached a file to')
      : `attached ${calls.length} files in Jira`,
  description: 'Attach a FrogBot file to a Jira issue.',
  input: z.object({ issueKey, file: pieceFileInput }),
  output: z.array(attachment),
  idempotent: false,
  options: { issueKey: issueOptions },
  async run({ client, input, req, signal, overrideAccess }) {
    const file = await loadFile(req, input.file, overrideAccess);
    const form = new FormData();

    form.append('file', new Blob([file.data], { type: file.mimeType }), file.name);

    return client.request(z.array(attachment), {
      method: 'POST',
      path: issuePath(input.issueKey, '/attachments'),
      headers: { 'X-Atlassian-Token': 'no-check' },
      body: form,
      signal,
    });
  },
});
