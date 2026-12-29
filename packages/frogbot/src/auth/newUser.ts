import { randomBytes } from 'node:crypto';

import type { CreateArgs } from '../collections/config/types.js';
import type { CollectionSlug } from '../types/generated.js';

export type NewUserArgs = {
  /** An auth collection, authored or as Payload sanitized it. */
  collection: { slug: string; auth?: boolean | { verify?: unknown } };
  email: string;
  data?: Record<string, unknown>;
};

export type NewUser = {
  password: string;
  create: CreateArgs<CollectionSlug>;
};

/**
 * The Local API create call for a user nobody picked a password for: a random password, already verified when the
 * collection verifies email, no verification email, and access overridden. The collection's hooks, required fields and
 * two-factor rules still apply. `frogbot users create`, Dojo's first user and sign-in's new users go through it.
 */
export function newUser({ collection, email, data }: NewUserArgs): NewUser {
  const password = randomBytes(32).toString('base64url');
  const verify = typeof collection.auth === 'object' && Boolean(collection.auth.verify);

  return {
    password,
    create: {
      collection: collection.slug,
      data: { ...data, email, password, ...(verify && { _verified: true }) },
      disableVerificationEmail: true,
      overrideAccess: true,
      depth: 0,
    },
  };
}
