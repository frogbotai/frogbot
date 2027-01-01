import { frogbotError } from 'frogbot';
import { z } from 'zod';

const variable = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]*$/,
    'Use letters, numbers and underscores. Start with a letter or underscore.',
  )
  .refine((key) => !Object.hasOwn(Object.prototype, key), 'Choose another variable name.');

const host = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/:443$/, ''))
  .pipe(
    z
      .string()
      .regex(
        /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
        'Enter a host such as api.github.com, without a path or protocol.',
      ),
  );

const hosts = z.array(host).transform((items) => [...new Set(items)].sort());

const secret = z.strictObject({
  name: variable,
  hosts: hosts.refine((items) => items.length > 0, 'Add at least one host for this secret.'),
  value: z.string().min(1, 'Enter a value or remove the secret.').optional(),
});

export const keySchema = z
  .string()
  .regex(/^saved:[a-zA-Z0-9_-]+:[1-9]\d*$/, 'Select a saved environment.');

export const inputSchema = z
  .strictObject({
    key: keySchema.optional(),
    series: z.string().min(1).optional(),
    revision: z.int().positive().optional(),
    archived: z.literal(false).optional(),
    name: z.string().trim().min(1, 'Name this environment.'),
    image: z
      .string()
      .trim()
      .regex(
        /^(?:[a-z0-9][a-z0-9.-]*:\d{1,5}\/)?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*(?::\w[\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/i,
        'Enter an image such as node:22 or ghcr.io/team/app:latest, without credentials.',
      ),
    cpus: z.int().positive(),
    memoryMb: z.int().positive(),
    diskGb: z.int().positive(),
    source: z.enum(['blank', 'repo']),
    setupNetwork: z.enum(['open', 'limited', 'none', 'custom']),
    setupHosts: hosts.optional(),
    repo: z.string().trim(),
    branch: z.string().trim(),
    setup: z.string(),
    start: z.string(),
    env: z.record(
      variable,
      z.string().refine((value) => !value.includes('\0'), 'Remove the null character.'),
    ),
    network: z.enum(['limited', 'open', 'custom', 'none']),
    hosts,
    secrets: z.array(secret),
  })
  .superRefine((data, ctx) => {
    const issue = (field: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [field], message });

    if (!data.key && (data.series !== undefined || data.revision !== undefined)) {
      issue('key', 'Select the environment version to edit.');
    }

    if (data.setupNetwork === 'custom' && !data.setupHosts?.length) {
      issue('setupHosts', 'Add a host for setup or choose another network.');
    }

    if (data.source === 'repo') {
      if (data.setupNetwork === 'none') {
        issue('setupNetwork', 'Cloning a repository requires network access during setup.');
      }

      const url = URL.parse(data.repo);

      if (
        !url ||
        url.protocol !== 'https:' ||
        !/^https:\/\//i.test(data.repo) ||
        url.username ||
        url.password ||
        url.pathname === '/' ||
        url.search ||
        url.hash
      ) {
        issue('repo', 'Enter an HTTPS repository URL without credentials, a query or a fragment.');
      }

      if (
        data.branch &&
        (!/^[\w./-]+$/.test(data.branch) ||
          /^[-./]|\.\.|\/\/|\/\.|\.lock(?:\/|$)|[./]$/.test(data.branch))
      ) {
        issue('branch', 'Enter a branch such as main or feature/design.');
      }
    }

    if (data.network === 'custom' && !data.hosts.length) {
      issue('hosts', 'Add a host or select no network access.');
    }

    if (data.network === 'none' && data.secrets.length) {
      issue(
        'network',
        'Network secrets need access to their hosts. Choose limited or custom access.',
      );
    }

    const names = new Set(Object.keys(data.env));

    for (const { name } of data.secrets) {
      if (names.has(name)) {
        issue('secrets', 'Use each variable or secret name only once.');
      }

      names.add(name);
    }
  });

/** Stored revisions include only the names and hosts of secrets. */
export const settingsSchema = z.strictObject({
  ...inputSchema.shape,
  key: keySchema,
  series: z.string().min(1),
  revision: z.int().positive(),
  archived: z.boolean(),
  secrets: z.array(secret.omit({ value: true })),
});

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const first = result.error.issues[0];
  const field = String(first.path[0] ?? '');
  const message =
    first.code === 'unrecognized_keys' ? 'Remove unrecognized fields.' : first.message;

  throw frogbotError('request.invalid', {
    detail: field ? `${field} — ${message}` : message,
    fields: [{ path: field, message }],
  });
}
