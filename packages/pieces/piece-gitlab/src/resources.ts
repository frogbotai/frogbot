import { z } from 'zod';

export const user = z.looseObject({
  id: z.number().int(),
  username: z.string(),
  name: z.string().nullish(),
});

export const project = z.looseObject({
  id: z.number().int(),
  name: z.string(),
  path_with_namespace: z.string(),
  web_url: z.string(),
  default_branch: z.string().nullish(),
  visibility: z.string().optional(),
});

export const diffRefs = z.looseObject({
  base_sha: z.string(),
  head_sha: z.string(),
  start_sha: z.string(),
});

export const mergeRequest = z.looseObject({
  id: z.number().int(),
  iid: z.number().int(),
  project_id: z.number().int(),
  title: z.string(),
  description: z.string().nullish(),
  state: z.string(),
  source_branch: z.string(),
  target_branch: z.string(),
  web_url: z.string(),
  author: user.nullish(),
  draft: z.boolean().optional(),
  sha: z.string().nullish(),
  detailed_merge_status: z.string().optional(),
  diff_refs: diffRefs.nullish(),
});

export const issue = z.looseObject({
  id: z.number().int(),
  iid: z.number().int(),
  project_id: z.number().int(),
  title: z.string(),
  description: z.string().nullish(),
  state: z.string(),
  web_url: z.string(),
  labels: z.array(z.string()).optional(),
  author: user.nullish(),
});

export const note = z.looseObject({
  id: z.number().int(),
  body: z.string(),
  author: user.nullish(),
  created_at: z.string(),
  system: z.boolean().optional(),
  resolvable: z.boolean().optional(),
  resolved: z.boolean().optional(),
});

export const discussion = z.looseObject({
  id: z.string(),
  individual_note: z.boolean(),
  notes: z.array(note),
});

export const pipeline = z.looseObject({
  id: z.number().int(),
  project_id: z.number().int(),
  status: z.string(),
  ref: z.string().nullish(),
  sha: z.string(),
  web_url: z.string(),
  source: z.string().optional(),
  created_at: z.string().nullish(),
});

export const job = z.looseObject({
  id: z.number().int(),
  name: z.string(),
  stage: z.string(),
  status: z.string(),
  ref: z.string().nullish(),
  web_url: z.string(),
  allow_failure: z.boolean().optional(),
  started_at: z.string().nullish(),
  finished_at: z.string().nullish(),
  duration: z.number().nullish(),
});

export const commit = z.looseObject({
  id: z.string(),
  short_id: z.string(),
  title: z.string(),
  message: z.string().optional(),
  author_name: z.string().optional(),
  created_at: z.string().optional(),
  web_url: z.string().optional(),
});

export const branch = z.looseObject({
  name: z.string(),
  merged: z.boolean().optional(),
  protected: z.boolean().optional(),
  default: z.boolean().optional(),
  web_url: z.string().optional(),
  commit: commit.nullish(),
});

export const diff = z.looseObject({
  old_path: z.string(),
  new_path: z.string(),
  diff: z.string(),
  new_file: z.boolean(),
  renamed_file: z.boolean(),
  deleted_file: z.boolean(),
});

export const treeItem = z.looseObject({
  id: z.string(),
  name: z.string(),
  type: z.enum(['tree', 'blob', 'commit']),
  path: z.string(),
  mode: z.string(),
});

export const commitStatus = z.looseObject({
  id: z.number().int(),
  sha: z.string(),
  ref: z.string().nullish(),
  status: z.string(),
  name: z.string(),
  target_url: z.string().nullish(),
  description: z.string().nullish(),
});

export const approvals = z.looseObject({
  id: z.number().int().optional(),
  iid: z.number().int().optional(),
  approved: z.boolean().optional(),
  approved_by: z.array(z.looseObject({ user })).optional(),
});
