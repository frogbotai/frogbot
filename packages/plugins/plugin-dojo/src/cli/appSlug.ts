import type { DojoErrorBody } from './error.js';
import { dojoError, dojoStop, ShareError } from './error.js';

/**
 * A Dojo slug from an app name: lowercase letters, digits and dashes, at most 63. Refuses a slug of
 * digits alone, which Dojo reads as an app id.
 */
export function toSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '');

  if (/^\d+$/.test(slug)) {
    throw new ShareError(
      `"${name}" would make the slug "${slug}", which reads as an app id. Add a letter.`,
      2,
    );
  }

  return slug || 'app';
}

/** The stop for a new app Dojo refused: that `slug` is taken, with `advice`, or Dojo's own words. */
export async function createRefusal(
  response: Response,
  slug: string,
  advice: string,
): Promise<ShareError> {
  const { body } = await dojoError(response.clone());

  if (!nameTaken(response.status, body)) {
    return dojoStop(response, "Dojo couldn't create the app");
  }

  return new ShareError(`The name "${slug}" is taken on Dojo. ${advice}`, 1, {
    code: 'name_taken',
    status: response.status,
  });
}

function nameTaken(status: number, body: DojoErrorBody | undefined): boolean {
  if (status === 409 && body?.error === 'name_taken') return true;

  return (
    body?.errors?.some(
      (error) =>
        error.data?.code === 'name_taken' ||
        error.data?.errors?.some(
          (field) => field.path === 'slug' && field.message === 'Value must be unique',
        ),
    ) ?? false
  );
}
