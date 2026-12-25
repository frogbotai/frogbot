import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CollectionSlug, FrogBotInstance } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { filesDir, importsDir, mediaDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Doc = { id: number | string; [key: string]: unknown };

type User = Doc & { collection: 'users'; roles: string[] };

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

describe('agency template roles', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-roles');
    frogbot = booted.frogbot;
  });

  afterAll(async () => {
    await booted.shutdown();
    await rm(filesDir, { recursive: true, force: true });
    await rm(importsDir, { recursive: true, force: true });
    await rm(mediaDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearAndSeed(frogbot, 'empty');
  });

  async function team() {
    const { body } = await booted.restClient.post<{ user?: User }>('/api/users/first-register', {
      email: 'admin@example.com',
      name: 'Admin',
      password: 'frogbot-test',
    });

    const admin = { ...body.user!, collection: 'users' as const };
    const add = async (email: string, roles?: string[]) =>
      ({
        ...(await frogbot.create({
          collection: 'users',
          data: {
            email,
            name: email.split('@')[0],
            password: 'frogbot-test',
            ...(roles && { roles }),
          },
          user: admin,
          overrideAccess: false,
        } as never)),
        collection: 'users',
      }) as unknown as User;

    return {
      admin,
      manager: await add('manager@example.com', ['manager']),
      member: await add('member@example.com'),
      other: await add('other@example.com'),
    };
  }

  function as(user: User) {
    const options = { user, overrideAccess: false, depth: 0 };

    return {
      create: (collection: CollectionSlug, data: Record<string, unknown>) =>
        (frogbot.create as (args: object) => Promise<Doc>)({ collection, data, ...options }),
      update: (collection: CollectionSlug, id: Doc['id'], data: Record<string, unknown>) =>
        (frogbot.update as (args: object) => Promise<Doc>)({ collection, id, data, ...options }),
      delete: (collection: CollectionSlug, id: Doc['id']) =>
        (frogbot.delete as (args: object) => Promise<Doc>)({ collection, id, ...options }),
      upload: (name: string, data: Record<string, unknown> = {}) =>
        (frogbot.create as (args: object) => Promise<Doc>)({
          collection: 'files',
          data,
          file: { data: PNG, mimetype: 'image/png', name, size: PNG.length },
          ...options,
        }),
      read: (collection: CollectionSlug, id: Doc['id']) =>
        (frogbot.findByID as (args: object) => Promise<Doc>)({ collection, id, ...options }),
      count: async (collection: CollectionSlug) =>
        (await frogbot.count({ collection, ...options })).totalDocs,
    };
  }

  async function workspace(admin: User) {
    const client = await as(admin).create('clients', { name: 'Lumen Labs' });
    const project = await as(admin).create('projects', {
      name: 'Website relaunch',
      key: 'WEB',
      client: client.id,
    });

    return { client, project };
  }

  it('makes the first person to sign up an admin and everyone after a member', async () => {
    const { admin, member } = await team();

    expect(admin.roles).toEqual(['admin']);
    expect(member.roles).toEqual(['member']);
  });

  it('keeps deals and invoices from members, and lets managers run them', async () => {
    const { admin, manager, member } = await team();
    const { client } = await workspace(admin);

    const deal = await as(manager).create('deals', { name: 'Phase two', client: client.id });
    const invoice = await as(manager).create('invoices', { client: client.id });

    await expect(as(member).count('deals')).rejects.toThrow(/not allowed/);
    await expect(as(member).count('invoices')).rejects.toThrow(/not allowed/);
    await expect(as(member).create('deals', { name: 'Mine', client: client.id })).rejects.toThrow();
    await expect(as(member).update('invoices', invoice.id, { notes: 'Paid?' })).rejects.toThrow();
    expect(await as(manager).count('deals')).toBe(1);

    await as(manager).delete('deals', deal.id);

    expect(await as(admin).count('deals')).toBe(0);
  });

  it('lets members edit the work but not delete it', async () => {
    const { admin, member } = await team();
    const { project } = await workspace(admin);

    const task = await as(member).create('tasks', {
      title: 'Draft the sitemap',
      project: project.id,
    });

    const renamed = await as(member).update('projects', project.id, { name: 'Site relaunch' });

    expect(renamed.name).toBe('Site relaunch');
    await expect(as(member).delete('tasks', task.id)).rejects.toThrow();
    await expect(as(member).delete('projects', project.id)).rejects.toThrow();
  });

  it('stamps a member as the person on their own time, and keeps them off anyone else’s', async () => {
    const { admin, manager, member, other } = await team();
    const { project } = await workspace(admin);
    const entry = { description: 'Wireframes', project: project.id, duration: 5400 };

    const mine = await as(member).create('time-entries', { ...entry, person: other.id });
    const theirs = await as(manager).create('time-entries', { ...entry, person: other.id });

    expect(mine.person).toBe(member.id);
    expect(theirs.person).toBe(other.id);
    expect(await as(member).count('time-entries')).toBe(2);

    expect((await as(member).update('time-entries', mine.id, { duration: 7200 })).duration).toBe(
      7200,
    );
    await expect(as(member).update('time-entries', theirs.id, { duration: 60 })).rejects.toThrow();
    await expect(as(member).delete('time-entries', theirs.id)).rejects.toThrow();

    await as(member).delete('time-entries', mine.id);
  });

  it('lets only managers move a time entry to another person or onto an invoice', async () => {
    const { admin, manager, member, other } = await team();
    const { client, project } = await workspace(admin);
    const invoice = await as(manager).create('invoices', { client: client.id });
    const entry = await as(member).create('time-entries', {
      description: 'Review',
      project: project.id,
      duration: 3600,
    });

    const edited = await as(member).update('time-entries', entry.id, {
      person: other.id,
      invoice: invoice.id,
    });

    expect(edited.person).toBe(member.id);
    expect(edited.invoice ?? null).toBeNull();

    const created = await as(member).create('time-entries', {
      description: 'Sneaky',
      project: project.id,
      duration: 600,
      invoice: invoice.id,
    });

    expect(created.invoice ?? null).toBeNull();
    expect(created.person).toBe(member.id);

    const billed = await as(manager).update('time-entries', entry.id, { invoice: invoice.id });

    expect(billed.invoice).toBe(invoice.id);
  });

  it('lets a member open a file another member uploaded', async () => {
    const { member, other } = await team();
    const file = await as(member).upload('wireframe.png');

    await expect(as(other).read('files', file.id)).resolves.toMatchObject({
      filename: 'wireframe.png',
    });
  });

  it('keeps a file uploaded into a private folder from teammates', async () => {
    const { manager, member } = await team();
    const folder = await as(manager).create('folders', { name: 'Contracts' });
    const file = await as(manager).upload('contract.png', { _h_folders: folder.id });

    await expect(as(member).read('files', file.id)).rejects.toThrow();

    await as(manager).update('folders', folder.id, { everyone: 'view' });

    await expect(as(member).read('files', file.id)).resolves.toMatchObject({ id: file.id });
  });

  it('shows a member’s profile photo to their teammates', async () => {
    const { member, other } = await team();
    const photo = await as(member).upload('photo.png');

    await as(member).update('users', member.id, { avatar: photo.id });

    expect((await as(other).read('users', member.id)).avatarURL).toBe(photo.url);
  });

  async function login(email: string) {
    const { body } = await booted.restClient.post<{ token?: string }>('/api/users/login', {
      email,
      password: 'frogbot-test',
    });

    return { Authorization: `JWT ${body.token}` };
  }

  async function secretInvoice(admin: User, manager: User) {
    const { client } = await workspace(admin);

    await as(manager).create('invoices', { client: client.id, notes: 'Secret retainer 98765' });

    return client;
  }

  async function leaks(slug: 'exports' | 'imports', run: Doc, member: User, manager: User) {
    const managerHeaders = await login(manager.email as string);
    const { body: saved } = await booted.restClient.get<Doc>(`/api/${slug}/${run.id}`, {
      headers: managerHeaders,
    });

    const url = String(saved.url ?? '');

    expect(String((await booted.restClient.get(url, { headers: managerHeaders })).body)).toContain(
      '98765',
    );

    const headers = await login(member.email as string);
    const list = await booted.restClient.get<{ docs?: Doc[] }>(`/api/${slug}?depth=0`, { headers });
    const file = await booted.restClient.get(url, { headers });

    return {
      listed: list.body.docs?.length ?? 0,
      fileLeaks: file.status < 400 && String(file.body).includes('98765'),
    };
  }

  it('keeps a manager’s saved export of invoices from members', async () => {
    const { admin, manager, member } = await team();

    await secretInvoice(admin, manager);

    const run = await as(manager).create('exports', { collectionSlug: 'invoices', format: 'csv' });

    expect(await leaks('exports', run, member, manager)).toEqual({ listed: 0, fileLeaks: false });
  });

  it('keeps a manager’s import of invoices from members', async () => {
    const { admin, manager, member } = await team();
    const client = await secretInvoice(admin, manager);
    const csv = `client,notes\n${client.id},Secret retainer 98765\n`;
    const run = await (frogbot.create as (args: object) => Promise<Doc>)({
      collection: 'imports',
      data: { collectionSlug: 'invoices', importMode: 'create' },
      file: {
        data: Buffer.from(csv),
        mimetype: 'text/csv',
        name: 'invoices.csv',
        size: csv.length,
      },
      user: manager,
      overrideAccess: false,
      depth: 0,
    });

    expect(await leaks('imports', run, member, manager)).toEqual({ listed: 0, fileLeaks: false });
  });

  it('shows members their own runs of collections they can read', async () => {
    const { admin, manager, member, other } = await team();

    await workspace(admin);

    const mine = await as(member).create('exports', { collectionSlug: 'clients', format: 'csv' });

    await as(other).create('exports', { collectionSlug: 'clients', format: 'csv' });

    const headers = await login(member.email as string);
    const { body } = await booted.restClient.get<{ docs?: Doc[] }>('/api/exports?depth=0', {
      headers,
    });

    expect(body.docs?.map((doc) => doc.id)).toEqual([mine.id]);
    expect(await as(manager).count('exports')).toBe(2);
  });

  it('hides which invoice billed a time entry from members', async () => {
    const { admin, manager, member } = await team();
    const { client, project } = await workspace(admin);
    const invoice = await as(manager).create('invoices', { client: client.id });

    await as(manager).create('time-entries', {
      description: 'Review',
      project: project.id,
      person: member.id,
      duration: 3600,
      invoice: invoice.id,
    });

    const { docs } = await (frogbot.find as (args: object) => Promise<{ docs: Doc[] }>)({
      collection: 'time-entries',
      depth: 0,
      user: member,
      overrideAccess: false,
    });

    expect(docs[0]?.invoice ?? null).toBeNull();
  });

  it('lets only admins add people, and only admins and managers read the audit log', async () => {
    const { manager, member } = await team();

    await expect(
      as(manager).create('users', { email: 'x@example.com', password: 'frogbot-test' }),
    ).rejects.toThrow();
    expect(await as(manager).count('audit-logs')).toBeGreaterThan(0);
    await expect(as(member).count('audit-logs')).rejects.toThrow(/not allowed/);
  });
});
