export type Copy = { body: ArrayBuffer; headers: Headers };

type MakeCopy = () => Promise<Copy | undefined>;

/**
 * Keeps the image copies used last in memory, up to `maxBytes`, and makes each one once however
 * many requests ask for it at the same time.
 */
export function createCopies(maxBytes: number) {
  const copies = new Map<string, Copy>();
  const making = new Map<string, Promise<Copy | undefined>>();
  let bytes = 0;

  const remove = (key: string) => {
    bytes -= copies.get(key)?.body.byteLength ?? 0;
    copies.delete(key);
  };

  const keep = (key: string, copy: Copy) => {
    remove(key);
    copies.set(key, copy);
    bytes += copy.body.byteLength;

    for (const oldest of copies.keys()) {
      if (bytes <= maxBytes) break;

      remove(oldest);
    }
  };

  const start = async (key: string, make: MakeCopy) => {
    const copy = make();

    making.set(key, copy);

    try {
      return await copy;
    } finally {
      making.delete(key);
    }
  };

  return async (key: string, make: MakeCopy): Promise<Copy | undefined> => {
    const shared = making.get(key);
    const copy = copies.get(key) ?? (shared && (await shared)) ?? (await start(key, make));

    if (copy) keep(key, copy);

    return copy;
  };
}
