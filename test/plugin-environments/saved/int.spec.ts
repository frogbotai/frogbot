import { fileURLToPath } from 'node:url';

import {
  getSavedEnvironment,
  type SavedEnvironment,
  type SavedEnvironmentInput,
  trustedHosts,
  workspaceEnvironment,
  type WorkspaceSelection,
} from '@frogbotai/plugin-environments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { fake, ran, usersSlug } from '../shared.js';
import { staff } from './config.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));
const path = '/api/environments';
const revisions = 'vm-environment-revisions';

const draft: SavedEnvironmentInput = {
  name: 'App',
  image: 'node:22-slim',
  cpus: 1,
  memoryMb: 1024,
  diskGb: 10,
  source: 'blank',
  repo: '',
  branch: '',
  setup: '',
  start: '',
  env: { BUILD: 'v1' },
  setupNetwork: 'open',
  network: 'limited',
  hosts: [],
  secrets: [],
};

const binding = { name: 'PACKAGE_TOKEN', hosts: ['registry.example.com'] };
const firstSecret = 'test-credential-before-rotation';
const nextSecret = 'test-credential-after-rotation';

type Result = { environment: SavedEnvironment };

describe('saved environments without any definitions in code', () => {
  let booted: BootedFrogBot;

  async function signIn(email: string, collection = usersSlug) {
    const credentials = { email, password: 'frogbot-test-password' };
    const created = await booted.frogbot.create({
      collection,
      data: credentials,
      overrideAccess: true,
    });

    const login = await booted.restClient.post<{ token: string }>(
      `/api/${collection}/login`,
      credentials,
    );

    expect(login.status).toBe(200);

    const user = { ...created, collection };
    const init = { headers: { Authorization: `JWT ${login.body.token}` } };

    return {
      get: async (key: string) =>
        getSavedEnvironment(await booted.frogbot.createRequest({ user }), key),
      list: () =>
        booted.restClient.get<{ environments: SavedEnvironment[]; trustedHosts: string[] }>(
          path,
          init,
        ),
      chat: (workspace?: WorkspaceSelection) =>
        booted.restClient.post<{
          doc: { id: number; workspace?: WorkspaceSelection };
        }>('/api/chats', { workspace }, init),
      updateChat: (id: number, workspace: WorkspaceSelection) =>
        booted.restClient.patch<{
          doc: { workspace?: WorkspaceSelection };
        }>('/api/chats/' + id, { workspace, title: 'Changed title' }, init),
      async name(chatId: number) {
        const resolve = workspaceEnvironment('scratch');
        if (typeof resolve !== 'function') throw new Error('Expected a resolver.');

        return resolve({ req: await booted.frogbot.createRequest({ user }), chatId });
      },
      raw: () => booted.restClient.get('/api/' + revisions, init),
      post: (input: SavedEnvironmentInput) => booted.restClient.post<Result>(path, input, init),
      async save(input: SavedEnvironmentInput) {
        const response = await this.post(input);

        expect(response.status).toBe(200);
        expect(JSON.stringify(response.body)).not.toContain(firstSecret);
        expect(JSON.stringify(response.body)).not.toContain(nextSecret);

        return response.body.environment;
      },
      archive: (key: string) => booted.restClient.post<Result>(path + '/archive', { key }, init),
      createVM: (environment: string) =>
        booted.frogbot.vm.create({
          environment,
          user,
          overrideAccess: false,
        }),
    };
  }

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'saved-environments');
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ran.length = 0;
  });

  afterEach(async () => {
    const { docs } = await booted.frogbot.vm.find({});

    for (const { id } of docs) await booted.frogbot.vm.delete({ id });
  });

  it('pins the selected version and both repositories on the owned chat across edits and restarts', async () => {
    const owner = await signIn('owner@example.com');
    const other = await signIn('other@example.com');
    const first = await owner.save({
      ...draft,
      setupNetwork: 'custom',
      setupHosts: ['git.acme.test', 'github.com'],
    });

    const selection = {
      environmentKey: first.key,
      repositories: [
        { url: 'https://git.acme.test/group/api.git', branch: 'main' },
        { url: 'https://github.com/team/client.git', directory: 'web' },
      ],
    };

    expect((await other.chat(selection)).status).toBe(404);

    const created = await owner.chat(selection);

    expect(created.status).toBe(201);

    const { id, workspace } = created.body.doc;

    expect(workspace?.repositories.map((r) => r.directory)).toEqual(['api', 'web']);
    await expect(other.name(id)).rejects.toThrow();

    const second = await owner.save({ ...first, env: { BUILD: 'v2' } });

    expect((await owner.chat(selection)).status).toBe(409);

    const update = await owner.updateChat(id, { environmentKey: second.key, repositories: [] });

    expect(update.body.doc.workspace).toEqual(workspace);

    const name = await owner.name(id);

    expect(name).toBe('workspace:' + id);

    const machine = await owner.createVM(String(name));

    expect(machine.machine.env).toEqual({ BUILD: 'v1' });

    const vm = booted.frogbot.vm;
    await vm.start({ id: machine.id });
    const checkouts = () => ran.filter(({ command }) => command.includes(' clone '));

    expect(checkouts()).toHaveLength(1);
    expect(checkouts()[0].command).toContain('git.acme.test/group/api.git');
    expect(checkouts()[0].command).toContain('github.com/team/client.git');

    await vm.stop({ id: machine.id });
    await vm.start({ id: machine.id });

    expect(checkouts()).toHaveLength(1);
  });

  it('allows no selection and an explicit empty checkout list, rejecting invalid choices before starting a VM', async () => {
    const user = await signIn('owner@example.com');
    const fallback = await user.chat();

    expect(await user.name(fallback.body.doc.id)).toBe('scratch');

    const saved = await user.save({
      ...draft,
      source: 'repo',
      repo: 'https://github.com/org/project.git',
    });

    const select = (repositories: WorkspaceSelection['repositories']) =>
      user.chat({ environmentKey: saved.key, repositories });

    expect((await select([{ url: 'https://key@example.org/org/test.git' }])).status).toBe(400);
    expect(
      (await select([{ url: 'https://a.org/test.git' }, { url: 'https://b.org/test.git' }])).status,
    ).toBe(400);
    expect((await select([{ url: 'https://a.org/test.git', directory: '../other' }])).status).toBe(
      400,
    );
    expect((await user.post({ ...draft, setupNetwork: 'custom' })).status).toBe(400);

    const chat = await select([]);
    const machine = await user.createVM(String(await user.name(chat.body.doc.id)));
    await booted.frogbot.vm.start({ id: machine.id });

    expect(ran.some(({ command }) => command.includes(' clone '))).toBe(false);
  });

  it('keeps personal settings and checkouts separate when engineers choose the same default repo', async () => {
    const start = async (project: string, token: string) => {
      const engineer = await signIn(project + '@example.com');
      const saved = await engineer.save({
        ...draft,
        source: 'repo',
        repo: 'https://git.acme.test/platform/tooling.git',
        branch: 'stable',
        env: { PROJECT: project },
        secrets: [{ name: 'TEAM_TOKEN', hosts: ['git.acme.test'], value: token }],
      });

      const work = `https://git.acme.test/apps/${project}.git`;
      const chat = await engineer.chat({
        environmentKey: saved.key,
        repositories: [{ url: saved.repo, branch: saved.branch }, { url: work }],
      });

      const vm = await engineer.createVM(String(await engineer.name(chat.body.doc.id)));
      ran.length = 0;
      await booted.frogbot.vm.start({ id: vm.id });
      const clone = ran.find(({ command }) => command.includes(' clone '))?.command;

      expect(clone).toContain(saved.repo);
      expect(clone).toContain(saved.branch);
      expect(clone).toContain(work);
      expect(vm.machine.env).toEqual({ PROJECT: project });
      expect(fake.simulate.credentials(vm.binding!)).toMatchObject({ TEAM_TOKEN: token });

      return { engineer, saved, clone, work };
    };

    const search = await start('search', firstSecret);
    const billing = await start('billing', nextSecret);

    expect(search.clone).not.toContain(billing.work);
    expect(billing.clone).not.toContain(search.work);
    expect(await search.engineer.get(billing.saved.key)).toBeUndefined();
    expect(await billing.engineer.get(search.saved.key)).toBeUndefined();
  });

  it('requires a sign-in to list, save or archive', async () => {
    const client = booted.restClient;

    expect((await client.get(path)).status).toBe(401);
    expect((await client.post(path, draft)).status).toBe(401);
    expect((await client.post(path + '/archive', { key: 'saved:any:1' })).status).toBe(401);
  });

  it('keeps lists, edits, archives and VM lookup scoped to the owner', async () => {
    const owner = await signIn('owner@example.com');
    const other = await signIn('other@example.com');
    const first = await owner.save(draft);
    const list = await owner.list();

    expect(list.headers.get('cache-control')).toContain('no-store');
    expect(list.body).toEqual({ environments: [first], trustedHosts });
    expect((await other.list()).body.environments).toEqual([]);
    expect((await other.post({ ...first, name: 'Changed' })).status).toBe(404);
    expect((await other.archive(first.key)).status).toBe(404);
    await expect(other.createVM(first.key)).rejects.toMatchObject({ code: 'vm.invalid' });
    expect(fake.simulate.machines()).toBe(0);
    expect((await owner.list()).body.environments).toEqual([first]);
  });

  it('distinguishes accounts across auth collections, including a saved VM owner on restart', async () => {
    const owner = await signIn('same@example.com', staff);
    const other = await signIn('same@example.com');
    const first = await owner.save(draft);
    const { id } = await owner.createVM(first.key);

    expect((await owner.get(first.key))?.name).toBe('App');
    expect(await other.get(first.key)).toBeUndefined();
    expect((await other.list()).body.environments).toEqual([]);
    expect((await booted.frogbot.vm.start({ id })).state).toBe('running');
  });

  it('rejects a stale save or archive', async () => {
    const owner = await signIn('editor@example.com');
    const first = await owner.save(draft);
    const second = await owner.save({ ...first, name: 'New' });

    expect(second.key).not.toBe(first.key);
    expect(second).toMatchObject({ series: first.series, revision: 2 });
    expect((await owner.post({ ...first, name: 'Stale' })).status).toBe(409);
    expect((await owner.archive(first.key)).status).toBe(409);
    expect((await owner.list()).body.environments).toEqual([second]);
  });

  it('commits only one revision when two tabs save the same base concurrently', async () => {
    const owner = await signIn('tabs@example.com');
    const first = await owner.save(draft);
    const responses = await Promise.all([
      owner.post({ ...first, name: 'API' }),
      owner.post({ ...first, name: 'Website' }),
    ]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);

    const saved = responses.find(({ status }) => status === 200)!.body.environment;

    expect(saved.revision).toBe(2);
    expect((await owner.list()).body.environments).toEqual([saved]);
  });

  it('uses a pinned revision before first boot and after archiving, with separate setup network access', async () => {
    const owner = await signIn('engineer@example.com');
    const first = await owner.save({ ...draft, setup: 'pnpm install', network: 'none' });
    const second = await owner.save({ ...first, env: { BUILD: 'v2' }, setup: '' });
    const oldVM = await owner.createVM(first.key);
    const newVM = await owner.createVM(second.key);

    expect(oldVM.machine.env).toEqual({ BUILD: 'v1' });
    expect(newVM.machine.env).toEqual({ BUILD: 'v2' });
    expect(fake.simulate.machine(oldVM.binding!)?.network).toBe('open');

    const archive = await owner.archive(second.key);

    expect(archive.status).toBe(200);
    expect(archive.body.environment.archived).toBe(true);
    expect((await owner.list()).body.environments).toEqual([]);
    expect(await owner.get(first.key)).toEqual(first);

    const vm = booted.frogbot.vm;

    await vm.start({ id: oldVM.id });

    expect(fake.simulate.machine(oldVM.binding!)?.network).toBe('none');

    await vm.stop({ id: oldVM.id });
    await vm.start({ id: oldVM.id });

    expect(ran.map(({ command }) => command)).toEqual(['pnpm install']);
    expect((await vm.start({ id: newVM.id })).state).toBe('running');
  });

  it('maps a saved repo and branch into the existing clone and setup flow', async () => {
    const owner = await signIn('repo@example.com');
    const input = {
      ...draft,
      source: 'repo' as const,
      repo: 'https://github.com/acme/app.git',
      branch: 'feature/new',
      setup: 'pnpm install',
    };

    expect((await owner.post({ ...input, setupNetwork: 'none' })).status).toBe(400);

    const saved = await owner.save({ ...input, setupNetwork: 'limited' });
    const vm = await owner.createVM(saved.key);

    expect(fake.simulate.machine(vm.binding!)?.network).toEqual([...trustedHosts]);

    await booted.frogbot.vm.start({ id: vm.id });

    const clone = ran.find(({ command }) => command.includes(' clone '));

    expect(clone?.command).toContain(input.repo);
    expect(clone?.command).toContain(input.branch);
    expect(ran.filter(({ command }) => command === input.setup)).toHaveLength(1);
  });

  it('rotates the same host binding on resume and prevents a removed credential from coming back', async () => {
    const owner = await signIn('rotation@example.com');
    const first = await owner.save({ ...draft, secrets: [{ ...binding, value: firstSecret }] });

    expect(first.secrets).toEqual([binding]);

    const vm = booted.frogbot.vm;
    const { id, binding: machine } = await owner.createVM(first.key);

    await vm.start({ id });

    expect(fake.simulate.credentials(machine!)).toEqual({ PACKAGE_TOKEN: firstSecret });

    await vm.pause({ id });

    const second = await owner.save({ ...first, secrets: [{ ...binding, value: nextSecret }] });

    await vm.resume({ id });

    expect(fake.simulate.credentials(machine!)).toEqual({ PACKAGE_TOKEN: nextSecret });

    const { docs } = await booted.frogbot.find({
      collection: revisions,
      overrideAccess: true,
      sort: 'revision',
    });

    const stored = JSON.stringify([docs, (await owner.list()).body, await vm.get({ id })]);

    expect([403, 404]).toContain((await owner.raw()).status);
    expect(docs).toHaveLength(2);
    expect(docs[0]?.sealed).toEqual({ PACKAGE_TOKEN: { ref: expect.any(String) } });
    expect(docs[1]?.sealed).toEqual({
      PACKAGE_TOKEN: { ref: expect.any(String), encrypted: expect.any(String) },
    });

    expect(stored).not.toContain(firstSecret);
    expect(stored).not.toContain(nextSecret);

    await vm.stop({ id });

    const removed = await owner.save({ ...second, secrets: [] });

    await owner.save({ ...removed, secrets: [{ ...binding, value: firstSecret }] });

    await expect(vm.start({ id })).rejects.toMatchObject({ code: 'vm.invalid' });
  });

  it('keeps the write-only secret when a new revision edits only the settings', async () => {
    const owner = await signIn('settings@example.com');
    const first = await owner.save({ ...draft, secrets: [{ ...binding, value: firstSecret }] });
    const second = await owner.save({ ...first, name: 'Renamed' });
    const vm = await owner.createVM(second.key);

    await booted.frogbot.vm.start({ id: vm.id });

    expect(fake.simulate.credentials(vm.binding!)).toEqual({ PACKAGE_TOKEN: firstSecret });
  });

  it('requires an explicit new value before a secret can be sent to a different host', async () => {
    const owner = await signIn('hosts@example.com');
    const first = await owner.save({ ...draft, secrets: [{ ...binding, value: firstSecret }] });
    const changed = await owner.post({
      ...first,
      secrets: [{ ...binding, hosts: ['other.example.com'] }],
    });

    expect(changed.status).toBe(400);
    expect((await owner.list()).body.environments).toEqual([first]);
  });
});
