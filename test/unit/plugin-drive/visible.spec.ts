import type { DocID, FrogBotRequest } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';

import type { DriveRuntime } from '../../../packages/plugins/plugin-drive/src/runtime.js';
import {
  forgetVisible,
  hasAccessToAll,
  visibleFolders,
} from '../../../packages/plugins/plugin-drive/src/visible.js';

type FolderRow = { id: number; owner?: number; everyone?: 'view' | 'edit'; parent?: number };

type FindArgs = { where: Record<string, unknown>; req: FrogBotRequest };

type AfterRead = (req: FrogBotRequest) => Promise<unknown>;

const RULES = 18;

const runtime = {
  foldersSlug: 'folders',
  folderField: 'folder',
  usersSlug: 'users',
} as DriveRuntime;

function drive(rows: FolderRow[], afterRead?: AfterRead) {
  const find = vi.fn(async ({ where, req }: FindArgs) => {
    req.context = { ...req.context };

    const parents = (where.folder as { in: DocID[] } | undefined)?.in;
    const me = req.user?.id;

    const docs = rows
      .filter(({ owner, everyone, parent }) =>
        parents
          ? parent !== undefined && parents.includes(parent)
          : owner === me || everyone !== undefined,
      )
      .map((row) => ({ ...row }));

    await Promise.resolve();
    await afterRead?.(req);

    return { docs };
  });

  const request = (user: number | null, context = {}) =>
    ({
      user: user === null ? null : { id: user, collection: 'users' },
      context,
      frogbot: { find },
    }) as unknown as FrogBotRequest;

  return { find, request };
}

const ask = (req: FrogBotRequest, times = RULES) =>
  Promise.all(Array.from({ length: times }, () => visibleFolders(runtime, req)));

async function unlessChecking<T>(req: FrogBotRequest, check: () => Promise<T>) {
  if (req.context.checking) return undefined;

  req.context.checking = true;

  try {
    return await check();
  } finally {
    delete req.context.checking;
  }
}

describe('visibleFolders', () => {
  const rows = (): FolderRow[] => [
    { id: 1, owner: 1 },
    { id: 2, parent: 1 },
    { id: 3, owner: 2 },
    { id: 4, everyone: 'view' },
  ];

  it('walks the folder tree once for all the access rules a request checks at the same time', async () => {
    const { find, request } = drive(rows());
    const req = request(1);

    await visibleFolders(runtime, request(1));

    const oneWalk = find.mock.calls.length;

    find.mockClear();

    const answers = await ask(req);

    expect(find).toHaveBeenCalledTimes(oneWalk);
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toEqual({ read: [1, 4, 2], edit: [1, 2] });

    await ask(req);

    expect(find).toHaveBeenCalledTimes(oneWalk);
  });

  it('walks again after a folder changes, even when it changed while a walk was running', async () => {
    const folders = rows();
    const { request } = drive(folders);
    const req = request(1);
    const running = visibleFolders(runtime, req);

    folders.push({ id: 5, owner: 1 });
    forgetVisible(req);

    expect((await running).read).not.toContain(5);
    expect((await visibleFolders(runtime, req)).read).toContain(5);

    folders.push({ id: 6, parent: 5 });
    forgetVisible(req);

    const [first, second] = await ask(req, 2);

    expect(first.read).toContain(6);
    expect(second).toBe(first);
  });

  it.each(['request', 'copy'] as const)(
    'walks again on the request and on a copy of its context after a folder changes on the %s',
    async (changed) => {
      const folders = rows();
      const { request } = drive(folders);
      const req = request(1);
      const running = visibleFolders(runtime, req);
      const copy = request(1, { ...req.context });

      folders.push({ id: 5, owner: 1 });
      forgetVisible(changed === 'request' ? req : copy);

      await running;

      expect((await visibleFolders(runtime, req)).read).toContain(5);
      expect((await visibleFolders(runtime, copy)).read).toContain(5);
    },
  );

  it('answers a folder hook that asks for the folders while the walk is running', async () => {
    const nested: unknown[] = [];

    const { request } = drive(rows(), (req) =>
      unlessChecking(req, async () => nested.push(await visibleFolders(runtime, req))),
    );

    const answers = await ask(request(1));

    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toEqual({ read: [1, 4, 2], edit: [1, 2] });
    expect(nested).toContainEqual(answers[0]);
  });

  it('tries again after a failed walk, also on a copy of the context', async () => {
    const { find, request } = drive(rows());
    const req = request(1);

    find.mockRejectedValueOnce(new Error('database is locked'));

    const failing = ask(req);
    const copy = request(1, { ...req.context });

    await expect(failing).rejects.toThrow('database is locked');
    expect((await visibleFolders(runtime, req)).read).toEqual([1, 4, 2]);
    expect((await visibleFolders(runtime, copy)).read).toEqual([1, 4, 2]);
  });

  it("never gives one person another person's folders on the same context", async () => {
    const { find, request } = drive(rows());
    const ana = request(1);
    const sam = request(2, ana.context);

    const [anaFirst, samFirst, anaAgain] = await Promise.all([
      visibleFolders(runtime, ana),
      visibleFolders(runtime, sam),
      visibleFolders(runtime, ana),
    ]);

    expect(anaFirst.read).toEqual([1, 4, 2]);
    expect(samFirst.read).toEqual([3, 4]);
    expect(anaAgain.read).toEqual([1, 4, 2]);

    find.mockClear();

    expect(await visibleFolders(runtime, request(null, ana.context))).toEqual({
      read: [],
      edit: [],
    });
    expect(find).not.toHaveBeenCalled();
  });
});

describe('hasAccessToAll', () => {
  const asking = (answer: () => Promise<boolean>) => {
    const userHasAccessToAll = vi.fn(answer);

    return { userHasAccessToAll, app: { ...runtime, userHasAccessToAll } };
  };

  it('asks the app once and remembers the answer', async () => {
    const { userHasAccessToAll, app } = asking(() => Promise.resolve(true));
    const req = drive([]).request(1);

    expect(await hasAccessToAll(app, req)).toBe(true);
    expect(await hasAccessToAll(app, req)).toBe(true);
    expect(userHasAccessToAll).toHaveBeenCalledTimes(1);
  });

  it('never makes one check wait for the answer of another that is still running', async () => {
    let answerFirst = (_: boolean) => {};

    const { userHasAccessToAll, app } = asking(() => Promise.resolve(true));

    userHasAccessToAll.mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve;
      }),
    );

    const req = drive([]).request(1);
    const first = hasAccessToAll(app, req);

    expect(await hasAccessToAll(app, req)).toBe(true);

    answerFirst(true);

    expect(await first).toBe(true);
  });

  it('answers an app check that itself reads Drive with access checks on', async () => {
    const app: DriveRuntime = {
      ...runtime,
      userHasAccessToAll: async ({ req }) => {
        await Promise.resolve();

        return (await unlessChecking(req, () => hasAccessToAll(app, req))) === false;
      },
    };

    expect(await hasAccessToAll(app, drive([]).request(1))).toBe(true);
  });

  it('asks again after a failure, for another person, and never for a signed-out request', async () => {
    const { userHasAccessToAll, app } = asking(() => Promise.resolve(true));
    const req = drive([]).request(1);

    userHasAccessToAll.mockRejectedValueOnce(new Error('directory is down'));

    await expect(hasAccessToAll(app, req)).rejects.toThrow('directory is down');
    expect(await hasAccessToAll(app, req)).toBe(true);

    userHasAccessToAll.mockResolvedValueOnce(false);

    expect(await hasAccessToAll(app, drive([]).request(2, req.context))).toBe(false);
    expect(await hasAccessToAll(app, drive([]).request(null, req.context))).toBe(false);
    expect(userHasAccessToAll).toHaveBeenCalledTimes(3);
  });
});
