type AssertNoTypescriptSchemaArgs = {
  field: object;
  owner: string;
  path: string;
};

/**
 * Refuses Payload 3's `typescriptSchema` option on a field or tab. Payload 4 renamed it to `jsonSchema` and
 * copies the unknown key into the admin client, where its function fails every page with a 500.
 */
export function assertNoTypescriptSchema({
  field,
  owner,
  path,
}: AssertNoTypescriptSchemaArgs): void {
  if (!('typescriptSchema' in field)) return;

  throw new Error(
    `[frogbot] Field '${path}' in ${owner}: 'typescriptSchema' is now 'jsonSchema'. Rename it.`,
  );
}
