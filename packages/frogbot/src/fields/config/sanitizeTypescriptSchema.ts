import type { Field } from './types.js';

const DOCS = 'https://docs.frogbot.ai/typescript/generating-types#custom-generated-types';

type AssertNoTypescriptSchemaArgs = (
  { block?: undefined; collection: string } | { block: string; collection?: undefined }
) & {
  field: Field;
  path: string;
};

/**
 * Refuses Payload 3's `typescriptSchema` field option. Payload 4 renamed it to `jsonSchema` and
 * copies the unknown key into the admin client, where its function fails every page with a 500.
 */
export function assertNoTypescriptSchema({
  block,
  collection,
  field,
  path,
}: AssertNoTypescriptSchemaArgs): void {
  if (!('typescriptSchema' in field)) return;

  const owner = collection ? `collection '${collection}'` : `block '${block}'`;

  throw new Error(
    `[frogbot] Field '${path}' in ${owner}: 'typescriptSchema' is now 'jsonSchema'. Rename it. See ${DOCS}`,
  );
}
