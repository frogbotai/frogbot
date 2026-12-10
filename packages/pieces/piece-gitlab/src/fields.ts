import { bare } from 'frogbot/pieces';
import { z } from 'zod';

export const project = z
  .union([z.number().int().positive(), z.string().min(1)])
  .meta({ label: 'Project', description: 'Project ID or full path, such as group/subgroup/app.' });

export const iid = z.coerce.number().int().positive();

export const mergeRequestIid = iid.meta({ label: 'Merge request', description: 'The !number.' });

export const issueIid = iid.meta({ label: 'Issue', description: 'The #number.' });

export const discussionId = z
  .string()
  .regex(/^[\da-f]{8,64}$/i)
  .meta({ label: 'Discussion', description: 'The discussion ID, a hex string.' });

export const pipelineId = z.coerce.number().int().positive().meta({ label: 'Pipeline ID' });

export const jobId = z.coerce.number().int().positive().meta({ label: 'Job ID' });

export const filePath = z
  .string()
  .min(1)
  .meta({ label: 'File path', description: 'Path in the repository, such as src/index.ts.' });

export const pageFields = {
  page: z.number().int().positive().optional().meta({ label: 'Page' }),
  perPage: z.number().int().min(1).max(100).optional().meta({ label: 'Per page' }),
};

export function pageQuery(input: { page?: number; perPage?: number }) {
  return { page: input.page, per_page: input.perPage ?? 20 };
}

export function pageOutput<TItem extends z.ZodType>(item: TItem) {
  return z.object({ items: z.array(item), nextPage: z.number().int().nullable() });
}

/** The `/projects/:id` path, with a full path URL-encoded as GitLab requires. */
export function projectPath(value: number | string) {
  return `/projects/${encodeURIComponent(String(value))}`;
}

function reference(value: unknown, marker: '!' | '#', number: unknown) {
  const name = typeof value === 'string' ? value : '';

  return `${name}${marker}${String(number)}`;
}

/** A summary line naming `group/app!12`, or `!12` when the project is a numeric ID. */
export function mergeRequestLine(
  input: { project?: unknown; mergeRequestIid?: unknown },
  named: (subject: string) => string,
  generic: string,
) {
  return bare(reference(input.project, '!', input.mergeRequestIid), named, generic);
}

/** A summary line naming `group/app#12`, or `#12` when the project is a numeric ID. */
export function issueLine(
  input: { project?: unknown; issueIid?: unknown },
  named: (subject: string) => string,
  generic: string,
) {
  return bare(reference(input.project, '#', input.issueIid), named, generic);
}

/** A summary line naming the project by its path; a numeric ID is never shown. */
export function projectLine(value: unknown, named: (subject: string) => string, generic: string) {
  return bare(typeof value === 'string' ? value : undefined, named, generic);
}

export const noteableFields = {
  project,
  on: z
    .enum(['mergeRequest', 'issue'])
    .default('mergeRequest')
    .meta({ label: 'On', description: 'Whether iid is a merge request or an issue.' }),
  iid: iid.meta({ label: 'Number', description: 'The merge request !number or issue #number.' }),
};

/** The merge request or issue path a discussion lives under. */
export function noteablePath(input: {
  project: number | string;
  on: 'mergeRequest' | 'issue';
  iid: number;
}) {
  return `${projectPath(input.project)}/${input.on === 'issue' ? 'issues' : 'merge_requests'}/${input.iid}`;
}

/** A summary line naming `group/app!12` or `group/app#12` for a discussion's merge request or issue. */
export function noteableLine(
  input: { project?: unknown; on?: unknown; iid?: unknown },
  named: (subject: string) => string,
  generic: string,
) {
  return bare(
    reference(input.project, input.on === 'issue' ? '#' : '!', input.iid),
    named,
    generic,
  );
}
