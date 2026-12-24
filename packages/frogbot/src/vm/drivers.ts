import type { FrogBot } from '../frogbot.js';
import type { VMAdapter, VMDriver, VMRef } from './types.js';

const caches = new WeakMap<FrogBot, Map<string, Promise<VMDriver>>>();

function cacheOf(frogbot: FrogBot): Map<string, Promise<VMDriver>> {
  let cache = caches.get(frogbot);

  if (!cache) {
    cache = new Map();
    caches.set(frogbot, cache);
  }

  return cache;
}

/** The VM's driver, connected once and shared by every call until the VM is deleted or FrogBot shuts down. */
export function connectVM({
  adapter,
  frogbot,
  ref,
  workdir,
}: {
  adapter: VMAdapter;
  frogbot: FrogBot;
  ref: VMRef;
  workdir?: string;
}): Promise<VMDriver> {
  const cache = cacheOf(frogbot);
  const cached = cache.get(ref.vmId);

  if (cached) return cached;

  const driver = adapter.connect({ ...ref, ...(workdir ? { workdir } : {}) });

  cache.set(ref.vmId, driver);

  driver.catch(() => {
    if (cache.get(ref.vmId) === driver) cache.delete(ref.vmId);
  });

  return driver;
}

/** Closes and forgets one VM's driver. */
export async function closeVMDriver(frogbot: FrogBot, vmId: string): Promise<void> {
  const cache = cacheOf(frogbot);
  const driver = cache.get(vmId);

  if (!driver) return;

  cache.delete(vmId);

  await driver.then(
    (connected) => connected.close(),
    () => undefined,
  );
}

/** Closes every cached driver, at shutdown or when the config reloads. */
export async function closeVMDrivers(frogbot: FrogBot): Promise<void> {
  const ids = [...cacheOf(frogbot).keys()];

  await Promise.allSettled(ids.map((id) => closeVMDriver(frogbot, id)));
}
