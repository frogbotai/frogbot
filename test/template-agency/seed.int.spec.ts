import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { CollectionSlug } from 'frogbot';
import { ensureAutonumbers } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { SAMPLE_COLLECTIONS, seed } from '../../templates/agency/src/seed/index.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import {
  brokenSeedError,
  brokenSeedPath,
  filesDir,
  importsDir,
  mediaDir,
  ownerCredentials,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const today = new Date('2026-06-15T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const COUNTED = [
  ...SAMPLE_COLLECTIONS,
  'users',
  'media',
  'files',
  'folders',
  'notifications',
  'comments',
] as const satisfies CollectionSlug[];

const FULL = {
  projects: 10,
  tasks: 90,
  meetings: 30,
  clients: 8,
  contacts: 16,
  deals: 14,
  'time-entries': 150,
  invoices: 12,
  updates: 8,
  playbooks: 6,
  users: 6,
  media: 17,
  files: 10,
  folders: 4,
  notifications: 3,
  comments: 2,
};

const EMPTY = { ...Object.fromEntries(Object.keys(FULL).map((key) => [key, 0])), users: 1 };

describe('agency template sample records', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'template-agency-seed');
  });

  afterAll(async () => {
    await booted.shutdown();

    for (const dir of [filesDir, importsDir, mediaDir]) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    await ensureAutonumbers(booted.frogbot);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function signUp() {
    const user = await booted.frogbot.create({
      collection: 'users',
      data: { ...ownerCredentials, name: 'Owner' },
      overrideAccess: true,
    });

    const { body } = await booted.restClient.post<{ token?: string }>(
      '/api/users/login',
      ownerCredentials,
    );

    return {
      headers: { Authorization: `JWT ${body.token}` },
      user: { ...user, collection: 'users' as const },
    };
  }

  async function post(headers?: Record<string, string>, route = '/seed') {
    return booted.restClient.post<{ error?: string; success?: boolean }>(
      `/api${route}`,
      undefined,
      { headers },
    );
  }

  async function counts() {
    const entries = await Promise.all(
      COUNTED.map(async (collection) => {
        const { totalDocs } = await booted.frogbot.count({
          collection,
          overrideAccess: true,
          trash: true,
        });

        return [collection, totalDocs] as const;
      }),
    );

    return Object.fromEntries(entries);
  }

  it('fills every collection for the person loading them, with five teammates', async () => {
    const { user } = await signUp();

    await seed({ req: await booted.frogbot.createRequest({ user }), today });

    expect(await counts()).toEqual(FULL);

    const { docs: notifications } = await booted.frogbot.find({
      collection: 'notifications',
      depth: 0,
      overrideAccess: true,
    });

    for (const notification of notifications) {
      expect(notification.user).toBe(user.id);
      expect(notification.link).toMatch(/^\/collections\/(tasks|updates|invoices)\/\w+$/);
    }

    const { docs: invoices } = await booted.frogbot.find({
      collection: 'invoices',
      depth: 0,
      limit: 0,
      overrideAccess: true,
    });

    for (const invoice of invoices) {
      expect(invoice.reference).toMatch(/^INV-\d{4}$/);
      expect(invoice.total).toBeGreaterThan(0);
    }
  });

  it('shares the sample Drive folders with a plain member', async () => {
    const { user } = await signUp();

    const member = await booted.frogbot.create({
      collection: 'users',
      data: { email: 'member@example.com', name: 'Member', password: 'frogbot-test' },
      overrideAccess: true,
    });

    await seed({ req: await booted.frogbot.createRequest({ user }), today });

    const { totalDocs } = await booted.frogbot.count({
      collection: 'folders',
      user: { ...member, collection: 'users' },
      overrideAccess: false,
    });

    expect(totalDocs).toBe(4);
  });

  it('saves the three studio-wide facts as pinned team memories', async () => {
    const { user } = await signUp();

    await seed({ req: await booted.frogbot.createRequest({ user }), today });

    const { docs } = await booted.frogbot.memory.list({ scope: 'team' });

    expect(docs).toHaveLength(3);
    expect(docs.every((memory) => memory.pinned)).toBe(true);
  });

  it('dates every record from today, so two runs a day apart shift by exactly a day', async () => {
    const { user } = await signUp();

    await seed({ req: await booted.frogbot.createRequest({ user }), today });

    const find = () =>
      booted.frogbot.find({
        collection: 'tasks',
        where: { dueDate: { exists: true } },
        sort: 'title',
        depth: 0,
        limit: 0,
        overrideAccess: true,
      });

    const first = await find();

    await clearAndSeed(booted.frogbot, 'empty');
    await ensureAutonumbers(booted.frogbot);

    const { user: nextDayUser } = await signUp();

    await seed({
      req: await booted.frogbot.createRequest({ user: nextDayUser }),
      today: new Date(today.getTime() + DAY),
    });

    const second = await find();

    expect(second.docs.map(({ title }) => title)).toEqual(first.docs.map(({ title }) => title));

    second.docs.forEach((task, index) => {
      expect(Date.parse(task.dueDate!) - Date.parse(first.docs[index].dueDate!)).toBe(DAY);
    });
  });

  it.each([
    ['a Monday', '2026-06-15T12:00:00Z', '2026-06-16'],
    ['a Friday', '2026-06-19T12:00:00Z', '2026-06-22'],
    ['a Sunday', '2026-06-21T12:00:00Z', '2026-06-22'],
  ])(
    'puts three meetings on today and the overlap on the next working day, from %s',
    async (_, iso, nextWorkingDay) => {
      const { user } = await signUp();

      const day = new Date(iso);

      await seed({ req: await booted.frogbot.createRequest({ user }), today: day });

      const meetingsOn = async (date: Date) => {
        const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const { docs } = await booted.frogbot.find({
          collection: 'meetings',
          where: {
            and: [
              { start: { greater_than_equal: start.toISOString() } },
              { start: { less_than: new Date(start.getTime() + DAY).toISOString() } },
            ],
          },
          depth: 0,
          limit: 0,
          overrideAccess: true,
        });

        return docs;
      };

      expect(await meetingsOn(day)).toHaveLength(3);

      const next = await meetingsOn(new Date(`${nextWorkingDay}T12:00:00`));

      expect(next.length).toBeGreaterThanOrEqual(4);
      expect(next.filter(({ title }) => title === 'Studio stand-up')).toHaveLength(1);

      const { totalDocs: dueToday } = await booted.frogbot.count({
        collection: 'invoices',
        where: {
          dueDate: {
            equals: new Date(
              Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12),
            ).toISOString(),
          },
        },
        overrideAccess: true,
      });

      expect(dueToday).toBe(1);
    },
  );

  it('gives the teammates passwords nobody knows', async () => {
    const { user } = await signUp();

    await seed({ req: await booted.frogbot.createRequest({ user }), today });

    const { docs } = await booted.frogbot.find({
      collection: 'users',
      where: { email: { like: '@example.com' } },
      depth: 0,
      overrideAccess: true,
    });

    expect(docs).toHaveLength(5);

    for (const { email } of docs) {
      const { status } = await booted.restClient.post('/api/users/login', {
        email,
        password: 'password',
      });

      expect(status).toBe(401);
    }
  });

  it('refuses a signed-out request and changes nothing', async () => {
    const response = await post();

    expect(response.status).toBe(403);
    expect((await counts()).projects).toBe(0);
  });

  it('loads once for a signed-in user, then answers 409 and adds nothing', async () => {
    const { headers } = await signUp();

    expect((await post(headers)).body).toEqual({ success: true });

    const again = await post(headers);

    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already has records/);
    expect(await counts()).toEqual(FULL);
  });

  it('tells a member who loads them about an overdue task, not an invoice they can’t open', async () => {
    await signUp();

    const credentials = { email: 'member@example.com', password: 'frogbot-test' };
    const member = await booted.frogbot.create({
      collection: 'users',
      data: { ...credentials, name: 'Member', roles: ['member'] },
      overrideAccess: true,
    });

    const { body } = await booted.restClient.post<{ token?: string }>(
      '/api/users/login',
      credentials,
    );

    expect((await post({ Authorization: `JWT ${body.token}` })).status).toBe(200);

    const { docs } = await booted.frogbot.find({
      collection: 'notifications',
      where: { user: { equals: member.id } },
      depth: 0,
      overrideAccess: true,
    });

    expect(docs).toHaveLength(3);
    expect(docs.map((doc) => `${doc.link} ${doc.title}`).join('\n')).not.toMatch(/invoice/i);
    expect(docs.map((doc) => doc.link)).toContainEqual(
      expect.stringMatching(/^\/collections\/tasks\//),
    );
  });

  it('answers a second, concurrent request with 409 and loads once', async () => {
    const { headers } = await signUp();

    const responses = await Promise.all([post(headers), post(headers)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await counts()).toEqual(FULL);
  });

  it('refuses when one sample collection has a record in the trash', async () => {
    const { headers } = await signUp();
    const playbook = await booted.frogbot.create({
      collection: 'playbooks',
      data: { title: 'Our own way', _status: 'published' },
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection: 'playbooks',
      id: playbook.id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
    });

    expect((await post(headers)).status).toBe(409);
    expect((await counts()).projects).toBe(0);
  });

  it('removes what a failed load added, so the next press loads everything', async () => {
    const { headers } = await signUp();
    const create = booted.frogbot.create.bind(booted.frogbot);

    vi.spyOn(booted.frogbot, 'create').mockImplementation((args) =>
      args.collection === 'invoices' ? Promise.reject(new Error('disk full')) : create(args),
    );

    expect((await post(headers)).status).toBe(500);
    expect(await counts()).toEqual(EMPTY);

    vi.restoreAllMocks();

    const retry = await post(headers);

    expect(retry.status, retry.body.error).toBe(200);
    expect(await counts()).toEqual(FULL);
  });

  it('logs a failing load and answers 500', async () => {
    const { headers } = await signUp();
    const errors = vi.spyOn(booted.frogbot.logger, 'error');

    const response = await post(headers, brokenSeedPath);

    expect(response.status).toBe(500);
    expect(errors).toHaveBeenCalledWith(
      { err: expect.objectContaining({ message: brokenSeedError }) },
      'Loading the sample records failed',
    );
  });
});
