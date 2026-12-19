const destinations = new WeakMap<object, { collection: string } | undefined>();

/** Marks a tool as this plugin's, with where it saves, so `aiMediaPlugin` can check it. */
export function remember(tool: object, destination: { collection: string } | undefined): void {
  destinations.set(tool, destination);
}

/** Whether a tool is one of this plugin's, and where it saves. */
export function mediaTool(tool: object): { destination?: { collection: string } } | undefined {
  if (!destinations.has(tool)) return undefined;

  const destination = destinations.get(tool);

  return destination ? { destination } : {};
}
