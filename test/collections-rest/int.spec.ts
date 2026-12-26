import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import { projectsSlug, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('collections-rest', () => {
  let booted: BootedFrogBot;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  describe('lifecycle', () => {
    it('GET / returns { ok: true, name: "frogbot" }', async () => {
      const res = await booted.restClient.get('/');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, name: 'frogbot' });
    });

    it('GET /api/users returns an empty paginated result on `empty` scenario', async () => {
      const res = await booted.restClient.get(`/api/${usersSlug}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ docs: [], totalDocs: 0 });
    });
  });

  describe('CRUD', () => {
    it('Local API select includes nested fields and retains the document ID', async () => {
      const created = await booted.frogbot.create({
        collection: projectsSlug,
        data: {
          title: 'Selected Project',
          description: 'Not selected',
          details: { owner: 'FrogBot', budget: 100 },
        },
        overrideAccess: true,
      });

      const found = await booted.frogbot.findByID({
        collection: projectsSlug,
        id: created.id,
        select: { title: true, details: { owner: true } },
        overrideAccess: true,
      });

      expect(found).toMatchObject({
        id: created.id,
        title: 'Selected Project',
        details: { owner: 'FrogBot' },
      });
      expect(found.description).toBeUndefined();
      expect(found.details?.budget).toBeUndefined();
    });

    it('Local API select excludes fields without changing persisted data', async () => {
      const created = await booted.frogbot.create({
        collection: projectsSlug,
        data: { title: 'Persistent Project', description: 'Keep me' },
        select: { description: false },
        overrideAccess: true,
      });

      expect(created.description).toBeUndefined();

      const persisted = await booted.frogbot.findByID({
        collection: projectsSlug,
        id: created.id,
        overrideAccess: true,
      });

      expect(persisted.description).toBe('Keep me');
    });

    it('POST /api/projects creates a new document with 201', async () => {
      const res = await booted.restClient.post(`/api/${projectsSlug}`, {
        title: 'Test Project',
      });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ doc: expect.objectContaining({ title: 'Test Project' }) });
    });

    it('GET /api/projects/:id returns the created document', async () => {
      const created = await booted.restClient.post(`/api/${projectsSlug}`, {
        title: 'Fetch Me',
      });

      const id = (created.body as any).doc.id;
      const res = await booted.restClient.get(`/api/${projectsSlug}/${id}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ title: 'Fetch Me' });
    });

    it('PATCH /api/projects/:id updates the document', async () => {
      const created = await booted.restClient.post(`/api/${projectsSlug}`, {
        title: 'Original',
      });

      const id = (created.body as any).doc.id;
      const res = await booted.restClient.patch(`/api/${projectsSlug}/${id}`, {
        title: 'Updated',
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ doc: expect.objectContaining({ title: 'Updated' }) });
    });

    it('PATCH /api/projects updates every match, past one page', async () => {
      const create = (title: string) =>
        booted.frogbot.create({
          collection: projectsSlug,
          data: { title },
          overrideAccess: true,
        });

      for (let index = 0; index < 30; index++) await create('Old');

      const other = await create('Other');

      const res = await booted.restClient.patch(
        `/api/${projectsSlug}?where[title][equals]=Old&depth=0`,
        { description: 'Edited together' },
      );

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        errors: [],
        message: 'Updated 30 Projects successfully.',
      });
      expect((res.body as { docs: unknown[] }).docs).toHaveLength(30);

      const untouched = await booted.restClient.get(`/api/${projectsSlug}/${other.id}`);

      expect(untouched.body).toMatchObject({ description: null });
    });

    it('PATCH /api/projects reports refused records and needs a where', async () => {
      await booted.frogbot.create({
        collection: projectsSlug,
        data: { title: 'Named' },
        overrideAccess: true,
      });

      const refused = await booted.restClient.patch(
        `/api/${projectsSlug}?where[title][equals]=Named`,
        { title: '' },
      );

      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({
        docs: [],
        errors: [{ message: expect.stringContaining('Title') }],
      });

      const unfiltered = await booted.restClient.patch(`/api/${projectsSlug}`, { title: 'All' });

      expect(unfiltered.status).toBe(400);
    });

    it('DELETE /api/projects/:id removes the document', async () => {
      const created = await booted.restClient.post(`/api/${projectsSlug}`, {
        title: 'Delete Me',
      });

      const id = (created.body as any).doc.id;
      const del = await booted.restClient.delete(`/api/${projectsSlug}/${id}`);

      expect(del.status).toBe(200);

      const res = await booted.restClient.get(`/api/${projectsSlug}/${id}`);

      expect(res.status).toBe(404);
    });

    it('GET /api/projects supports `limit` and `page` pagination', async () => {
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'A' });
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'B' });
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'C' });

      const res = await booted.restClient.get(`/api/${projectsSlug}?limit=2&page=1`);

      expect(res.status).toBe(200);
      expect((res.body as any).docs).toHaveLength(2);
      expect((res.body as any).totalDocs).toBe(3);
    });

    it('GET /api/projects supports `where` filtering', async () => {
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'Alpha' });
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'Beta' });

      const res = await booted.restClient.get(`/api/${projectsSlug}?where[title][equals]=Alpha`);

      expect(res.status).toBe(200);
      expect((res.body as any).docs).toHaveLength(1);
      expect((res.body as any).docs[0].title).toBe('Alpha');
    });

    it('POST /api/projects with X-HTTP-Method-Override: GET runs a find', async () => {
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'Alpha' });
      await booted.restClient.post(`/api/${projectsSlug}`, { title: 'Beta' });

      const res = await fetch(`${booted.baseUrl}/api/${projectsSlug}`, {
        body: 'where[title][equals]=Alpha',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-HTTP-Method-Override': 'GET',
        },
        method: 'POST',
      });

      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body).toMatchObject({ docs: [{ title: 'Alpha' }], totalDocs: 1 });
    });

    it('POST with X-HTTP-Method-Override: GET splits a comma-separated id list', async () => {
      const created = await Promise.all(
        ['Alpha', 'Beta', 'Gamma'].map(async (title) => {
          const res = await booted.restClient.post(`/api/${projectsSlug}`, { title });

          return (res.body as { doc: { id: number | string } }).doc.id;
        }),
      );

      const res = await fetch(`${booted.baseUrl}/api/${projectsSlug}`, {
        body: new URLSearchParams({
          sort: 'title',
          'where[id][in]': `${created[0]},${created[2]}`,
        }).toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-HTTP-Method-Override': 'GET',
        },
        method: 'POST',
      });

      expect(res.status).toBe(200);
      expect(((await res.json()) as { docs: { title: string }[] }).docs).toMatchObject([
        { title: 'Alpha' },
        { title: 'Gamma' },
      ]);
    });
  });

  describe('joins', () => {
    const createParent = async () => {
      const parent = await booted.frogbot.create({
        collection: projectsSlug,
        data: { title: 'Parent' },
        overrideAccess: true,
      });

      await booted.frogbot.create({
        collection: projectsSlug,
        data: { title: 'Child', parent: parent.id },
        overrideAccess: true,
      });

      return parent;
    };

    it('Local API find with joins false leaves out every join field', async () => {
      const parent = await createParent();

      const joined = await booted.frogbot.find({
        collection: projectsSlug,
        where: { id: { equals: parent.id } },
        overrideAccess: true,
      });

      const withoutJoins = await booted.frogbot.find({
        collection: projectsSlug,
        joins: false,
        where: { id: { equals: parent.id } },
        overrideAccess: true,
      });

      expect(joined.docs[0]?.subprojects?.docs).toHaveLength(1);
      expect(withoutJoins.docs[0]?.subprojects).toBeUndefined();
    });

    it('Local API findByID with joins false leaves out every join field', async () => {
      const parent = await createParent();

      const withoutJoins = await booted.frogbot.findByID({
        collection: projectsSlug,
        id: parent.id,
        joins: false,
        overrideAccess: true,
      });

      expect(withoutJoins.subprojects).toBeUndefined();
    });

    it('GET /api/projects/:id with joins[subprojects]=false leaves out that join field', async () => {
      const parent = await createParent();

      const res = await booted.restClient.get(
        `/api/${projectsSlug}/${parent.id}?joins[subprojects]=false`,
      );

      expect(res.status).toBe(200);
      expect(res.body).not.toHaveProperty('subprojects');
    });

    it('GET /api/projects/:id ignores joins=false and returns join fields', async () => {
      const parent = await createParent();

      const res = await booted.restClient.get(`/api/${projectsSlug}/${parent.id}?joins=false`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ subprojects: { docs: [expect.anything()] } });
    });
  });

  describe('errors + 404s', () => {
    it('GET /unknown returns 404', async () => {
      const res = await booted.restClient.get('/unknown');

      expect(res.status).toBe(404);
    });

    it('GET /api/nonexistent-collection returns 404', async () => {
      const res = await booted.restClient.get('/api/nonexistent-collection');

      expect(res.status).toBe(404);
    });
  });
});
