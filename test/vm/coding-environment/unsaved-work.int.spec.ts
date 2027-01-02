import { fileURLToPath } from 'node:url';

import type { FrogBot } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { broken, usersSlug, workspace } from './shared.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));
const password = 'frogbot-test-password';

type Person = { id: number | string; headers: Record<string, string> };

describe("the unsaved work in a chat's VM", () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBot;
  let ada: Person;
  let ben: Person;

  async function signUp(email: string): Promise<Person> {
    const { id } = await frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const { body } = await booted.restClient.post<{ token: string }>(`/api/${usersSlug}/login`, {
      email,
      password,
    });

    return { id, headers: { Authorization: `JWT ${body.token}` } };
  }

  async function createChat(person: Person, title: string, parentChat?: number) {
    const chat = await frogbot.create({
      collection: 'chats',
      data: { title, user: person.id, ...(parentChat ? { parentChat, kind: 'consult' } : {}) },
      overrideAccess: true,
    });

    return Number(chat.id);
  }

  async function createVM(...chats: number[]) {
    const vm = await frogbot.vm.create({
      environment: 'node-web',
      contextRefs: chats.map((id) => ({ collection: 'chats', id })),
    });

    return frogbot.vm.start({ id: vm.id });
  }

  async function check(person: Person, query: string) {
    const { body, status } = await booted.restClient.get(
      `/api/frogbot/chat/unsaved-work?${query}`,
      { headers: person.headers },
    );

    return { status, body };
  }

  async function trash(id: number, deletedAt: string | null = new Date().toISOString()) {
    return booted.restClient.patch<{ errors?: unknown[] }>(
      `/api/chats/${id}?trash=true`,
      { deletedAt },
      { headers: ada.headers },
    );
  }

  const only = (id: number) => `where[id][equals]=${id}&trash=true`;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    broken.offline = false;
    broken.silent = false;
    workspace.stdout = '0 0\n';

    await clearAndSeed(frogbot, 'empty');

    ada = await signUp('ada@example.com');
    ben = await signUp('ben@example.com');
  });

  it('counts the work in a running VM, and names its chat and environment', async () => {
    const chat = await createChat(ada, 'Fix the build');
    const vm = await createVM(chat);

    workspace.stdout = '2 1\n';

    expect(await check(ada, only(chat))).toEqual({
      status: 200,
      body: {
        vms: [
          {
            chat: { id: chat, title: 'Fix the build' },
            vm: { id: vm.id, environment: 'node-web' },
            work: { files: 2, commits: 1 },
          },
        ],
      },
    });
  });

  it('remembers the work once the chat is trashed, until the VM runs again', async () => {
    const chat = await createChat(ada, 'Fix the build');
    const { id } = await createVM(chat);
    const work = async () =>
      ((await check(ada, only(chat))).body as { vms: { work: unknown }[] }).vms.map(
        (each) => each.work,
      );

    workspace.stdout = '2 1\n';

    expect((await trash(chat)).status).toBe(200);
    expect((await frogbot.vm.get({ id })).state).toBe('stopped');

    workspace.stdout = '0 0\n';

    expect(await work()).toEqual([{ files: 2, commits: 1 }]);

    await trash(chat, null);
    await frogbot.vm.start({ id });
    await frogbot.vm.stop({ id });

    expect(await work()).toEqual([null]);
  });

  it("says a VM couldn't be checked when it was off, unreadable or offline", async () => {
    const chat = await createChat(ada, 'Fix the build');
    const { id } = await createVM(chat);
    const work = [{ work: null }];

    workspace.stdout = 'sh: git: not found\n';

    expect((await check(ada, only(chat))).body).toMatchObject({ vms: work });

    broken.offline = true;

    expect((await check(ada, only(chat))).body).toMatchObject({ vms: work });

    broken.offline = false;
    await frogbot.vm.stop({ id });

    expect((await check(ada, only(chat))).body).toMatchObject({ vms: work });
  });

  it('counts the VMs a delete takes with it, and no others', async () => {
    const parent = await createChat(ada, 'Ship it');
    const consult = await createChat(ada, 'Research', parent);
    const other = await createChat(ada, 'Other');
    const theirs = await createChat(ben, 'Private');
    const own = await createVM(consult);

    await createVM(parent, other);
    await createVM(theirs);

    const query = `where[id][in]=${parent},${theirs}`;

    expect((await check(ada, query)).body).toEqual({
      vms: [
        {
          chat: { id: parent, title: 'Ship it' },
          vm: { id: own.id, environment: 'node-web' },
          work: { files: 0, commits: 0 },
        },
      ],
    });
  });

  it('names readable threads without exposing titles hidden by chat access', async () => {
    const parent = await createChat(ada, 'Ship it');

    async function thread(person: Person, title: string) {
      const { id } = await frogbot.create({
        collection: 'chats',
        overrideAccess: true,
        data: { title, kind: 'thread', parentChat: parent, user: person.id },
      });

      const vm = await createVM(Number(id));

      return { id, vm };
    }

    const visible = await thread(ada, 'Fix rounding');
    const hidden = await thread(ben, 'Private review');
    const { body } = await check(ada, only(parent));

    expect(body).toMatchObject({
      vms: expect.arrayContaining([
        expect.objectContaining({
          chat: { id: visible.id, title: 'Fix rounding' },
          vm: expect.objectContaining({ id: visible.vm.id }),
        }),
        expect.objectContaining({
          chat: { id: parent, title: 'Ship it' },
          vm: expect.objectContaining({ id: hidden.vm.id }),
        }),
      ]),
    });
  });

  it('refuses a request that names no chats or nobody sent', async () => {
    expect((await check(ada, 'trash=true')).status).toBe(400);
    expect((await check({ id: 0, headers: {} }, only(1))).status).toBe(401);
  });

  it("changes nothing when the VM's server can't be reached, so a trash or delete can be sent again", async () => {
    const chat = await createChat(ada, 'Fix the build');
    const consult = await createChat(ada, 'Research', chat);

    await createVM(consult);

    await frogbot.create({
      collection: 'messages',
      data: { id: 'msg-1', chat, role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      overrideAccess: true,
    });

    const messages = async () =>
      (await frogbot.count({ collection: 'messages', trash: true, overrideAccess: true }))
        .totalDocs;

    const remove = () =>
      booted.restClient.delete(`/api/chats/${chat}?trash=true`, { headers: ada.headers });

    broken.offline = true;

    for (const response of [await trash(chat), await remove()]) {
      expect(response.status).toBe(503);
      expect(JSON.stringify(response.body)).toContain('so nothing changed');
    }

    const kept = await frogbot.findByID({ collection: 'chats', id: chat, overrideAccess: true });

    expect(kept.deletedAt ?? null).toBeNull();
    expect(await messages()).toBe(1);

    broken.offline = false;

    expect((await trash(chat)).status).toBe(200);
    expect((await remove()).status).toBe(200);
    expect(await messages()).toBe(0);
    expect((await frogbot.vm.find({})).docs).toHaveLength(0);
  });

  it('changes nothing offline either when the VM was never made', async () => {
    const chat = await createChat(ada, 'Fix the build');
    const consult = await createChat(ada, 'Research', chat);

    broken.offline = true;

    await expect(
      frogbot.vm.create({ contextRefs: [{ collection: 'chats', id: consult }] }),
    ).rejects.toMatchObject({ code: 'vm.unreachable' });

    await frogbot.create({
      collection: 'messages',
      data: { id: 'msg-1', chat, role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      overrideAccess: true,
    });

    const remove = () =>
      booted.restClient.delete(`/api/chats/${chat}?trash=true`, { headers: ada.headers });

    const count = async (collection: 'chats' | 'messages') =>
      (await frogbot.count({ collection, trash: true, overrideAccess: true })).totalDocs;

    expect((await remove()).status).toBe(503);
    expect(await count('chats')).toBe(2);
    expect(await count('messages')).toBe(1);

    broken.offline = false;

    expect((await remove()).status).toBe(200);
    expect(await count('chats')).toBe(0);
    expect((await frogbot.vm.find({})).docs).toHaveLength(0);
  });

  it("says a VM couldn't be checked when its server never answers", async () => {
    const chat = await createChat(ada, 'Fix the build');

    await createVM(chat);

    broken.silent = true;
    vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.timeout(50));

    expect((await check(ada, only(chat))).body).toMatchObject({ vms: [{ work: null }] });
  });

  it("tells a list's bulk delete which chats it kept while their VM's server is offline", async () => {
    const withVM = await createChat(ada, 'Fix the build');
    const without = await createChat(ada, 'Lunch');

    await createVM(withVM);
    broken.offline = true;

    const { body } = await booted.restClient.delete<{
      docs: { id: number }[];
      errors: { id: number; message: string }[];
    }>(`/api/chats?trash=true&where[id][in][0]=${withVM}&where[id][in][1]=${without}`, {
      headers: ada.headers,
    });

    expect(body.docs.map(({ id }) => id)).toEqual([without]);
    expect(body.errors).toEqual([
      expect.objectContaining({
        id: withVM,
        message: expect.stringContaining('so nothing changed'),
      }),
    ]);
  });
});
