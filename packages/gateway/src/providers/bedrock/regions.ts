const REGIONS = ['us', 'eu', 'global', 'jp', 'apac', 'au', 'ca', 'in', 'us-gov'];

const REGION_PREFIX = new RegExp(`^(?:${REGIONS.join('|')})\\.`);

/** A Bedrock model ID without the region of its inference profile. */
export function baseModelId(modelId: string): string {
  return modelId.replace(REGION_PREFIX, '');
}

/** The catalog IDs a Bedrock model may be listed under, its own first. */
export function catalogIds(model: string): string[] {
  const id = model.replace(/^bedrock\//, '');
  const base = baseModelId(id);

  return [id, base, ...REGIONS.map((region) => `${region}.${base}`)].map(
    (candidate) => `bedrock/${candidate}`,
  );
}
