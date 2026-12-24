import type { CollectionConfig, FrogBot } from 'frogbot';

export const SETUPS_SLUG = 'vm-environment-setups';

/** What the plugin knows of one VM's setup. It is kept outside the VM, so nothing running in it can change it. */
export type Setup = { ready: boolean; failure: string | null };

/** The hidden collection behind `Setup`. Only the plugin's adapter reads and writes it. */
export function setupsCollection(): CollectionConfig {
  return {
    slug: SETUPS_SLUG,
    admin: { hidden: true },
    access: {
      create: () => false,
      read: () => false,
      update: () => false,
      delete: () => false,
    },
    custom: { frogbot: { internal: true } },
    graphQL: false,
    fields: [
      { name: 'vm', type: 'text', required: true, unique: true, index: true },
      { name: 'ready', type: 'checkbox', defaultValue: false },
      { name: 'failure', type: 'text' },
    ],
  };
}

/** Reads and writes each VM's `Setup`. */
export function setupStore(frogbot: () => FrogBot) {
  async function row(vm: string): Promise<Record<string, unknown> | undefined> {
    const { docs } = await frogbot().find({
      collection: SETUPS_SLUG,
      where: { vm: { equals: vm } },
      limit: 1,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    });

    return docs[0];
  }

  return {
    async get(vm: string): Promise<Setup> {
      const doc = await row(vm);

      return {
        ready: doc?.ready === true,
        failure: typeof doc?.failure === 'string' ? doc.failure : null,
      };
    },
    async set(vm: string, data: Partial<Setup>): Promise<void> {
      const doc = await row(vm);

      if (doc) {
        await frogbot().update({
          collection: SETUPS_SLUG,
          id: doc.id as string,
          data,
          depth: 0,
          overrideAccess: true,
        });

        return;
      }

      await frogbot().create({
        collection: SETUPS_SLUG,
        data: { vm, ...data },
        depth: 0,
        overrideAccess: true,
      });
    },
    async forget(vm: string): Promise<void> {
      await frogbot().delete({
        collection: SETUPS_SLUG,
        where: { vm: { equals: vm } },
        depth: 0,
        overrideAccess: true,
      });
    },
  };
}
