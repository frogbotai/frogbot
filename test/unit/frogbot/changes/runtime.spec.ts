import type { Payload } from 'payload';
import { describe, expect, it, vi } from 'vitest';

const load = () => import('../../../../packages/frogbot/src/changes/runtime.js');

describe('changes runtime', () => {
  it('is still there when a dev server loads its module again', async () => {
    const payload = {} as Payload;
    const db = { commitTransaction: vi.fn(), rollbackTransaction: vi.fn() };
    const { installChangesRuntime } = await load();
    const runtime = installChangesRuntime({ db: db as never, payload });

    vi.resetModules();

    const reloaded = await load();

    expect(reloaded.getChangesRuntime(payload)).toBe(runtime);
  });
});
