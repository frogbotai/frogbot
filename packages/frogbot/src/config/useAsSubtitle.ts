import { InvalidConfiguration } from 'payload';

import type { CollectionConfig } from '../collections/config/types.js';
import type { Field, TabAsField } from '../fields/config/types.js';
import { resolveFieldPath } from './fieldPath.js';

const SUBTITLE_FIELD_TYPES: readonly Field['type'][] = ['text', 'textarea', 'email', 'number'];
const SUBTITLE_DOCS = 'https://docs.frogbot.ai/admin/admin-navigation#subtitles-and-images';

function isSubtitleField(field: Field | TabAsField | undefined): boolean {
  if (!field || field.type === 'tab' || !SUBTITLE_FIELD_TYPES.includes(field.type)) return false;

  const virtual: unknown = 'virtual' in field ? field.virtual : undefined;

  return virtual === undefined || virtual === false || typeof virtual === 'string';
}

/** Fails startup unless every `admin.useAsSubtitle` entry names a field Cmd+K can show as text. */
export function validateUseAsSubtitle(collection: CollectionConfig): void {
  const paths: unknown = collection.admin?.useAsSubtitle;
  if (paths === undefined) return;

  const problem = (detail: string) =>
    new InvalidConfiguration(
      `[frogbot] Collection "${collection.slug}" admin.useAsSubtitle ${detail} Each entry must name a text, textarea, email or number field, top level or a dot path into a group; for a related record's value, list a virtual path field such as { name: 'companyName', type: 'text', virtual: 'company.name' }. See ${SUBTITLE_DOCS}`,
    );

  if (!Array.isArray(paths)) throw problem('must be an array of field names.');

  for (const path of paths as unknown[]) {
    if (
      typeof path !== 'string' ||
      !isSubtitleField(resolveFieldPath(collection.fields, path)?.at(-1))
    ) {
      throw problem(`entry "${String(path)}" can't be shown as a subtitle.`);
    }
  }
}
