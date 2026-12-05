const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** An artifact as a pointer, `artifact:<id>`, the format files use for `asset:<id>`. */
export function artifactPointer(id: string | number): string | undefined {
  const value = String(id);

  return ID.test(value) ? `artifact:${value}` : undefined;
}

/**
 * The artifact id in `artifact:<id>` or a bare id. Any other pointer, such as `asset:12`, is
 * refused, so a file is never read as an artifact.
 */
export function artifactIdOf(value: string | number): string | number {
  if (typeof value === 'number') return value;

  const [role, id] = value.includes(':') ? value.split(/:(.*)/s) : [undefined, value];

  if ((role !== undefined && role !== 'artifact') || !id || !ID.test(id)) {
    throw new Error(`'${value.slice(0, 80)}' is not an artifact id. Use artifact:<id>.`);
  }

  return id;
}
