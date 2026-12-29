import type { CollectionConfig, FrogBotConfig } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { drivePlugin } from '../../../packages/plugins/plugin-drive/src/index.js';

describe('drivePlugin', () => {
  it("points sharing at the app's only auth collection, whatever its slug", async () => {
    const members: CollectionConfig = { slug: 'members', auth: true, fields: [] };

    const { collections } = await drivePlugin()({
      secret: 'test',
      db: {} as FrogBotConfig['db'],
      collections: [members],
    });

    const people = collections
      .filter(({ slug }) => slug === 'files' || slug === 'folders')
      .flatMap(({ fields }) =>
        fields.flatMap((field) =>
          field.type === 'relationship' && ['owner', 'viewers', 'editors'].includes(field.name)
            ? [field.relationTo]
            : [],
        ),
      );

    expect(people).toEqual(Array(6).fill('members'));
  });

  describe('stored text in REST responses', () => {
    const collectionsOf = async (files: object[] = []) => {
      const { collections } = await drivePlugin()({
        secret: 'test',
        db: {} as FrogBotConfig['db'],
        collections: [{ slug: 'users', auth: true, fields: [] }, ...files] as never,
      });

      return collections;
    };

    const upload = { name: 'file', type: 'upload', relationTo: 'files' };
    const block = { slug: 'gallery', flattenedFields: [upload] };

    const shapes = {
      files: { flattenedFields: [{ name: 'text', type: 'textarea' }] },
      users: {
        flattenedFields: [
          upload,
          { ...upload, name: 'files', hasMany: true },
          { ...upload, name: 'photo', localized: true },
          { ...upload, name: 'mixed', relationTo: ['files', 'users'], hasMany: true },
          { name: 'manager', type: 'relationship', relationTo: 'users' },
          { name: 'reports', type: 'join', collection: 'users', on: 'manager' },
          { name: 'anything', type: 'join', collection: ['files', 'users'], on: 'manager' },
          { name: 'group', type: 'group', flattenedFields: [upload] },
          {
            name: 'translated',
            type: 'group',
            localized: true,
            flattenedFields: [{ ...upload, localized: true }],
          },
          { name: 'tab', type: 'tab', flattenedFields: [upload] },
          { name: 'rows', type: 'array', localized: true, flattenedFields: [upload] },
          { name: 'blocks', type: 'blocks', blocks: [block, 'shared'] },
          { name: 'body', type: 'richText' },
          { name: 'data', type: 'json' },
          { name: 'text', type: 'text' },
        ],
      },
    };

    const respond = async (
      { slug, hooks }: { slug: string; hooks?: { afterOperation?: unknown[] } },
      result: unknown,
      {
        args = {},
        locale = 'en',
        operation = 'findByID',
        payloadAPI = 'REST',
      }: { args?: object; locale?: string; operation?: string; payloadAPI?: string } = {},
    ) => {
      const req = {
        frogbot: {
          collections: Object.fromEntries(
            Object.entries(shapes).map(([name, config]) => [name, { config }]),
          ),
          config: { blocks: [{ ...block, slug: 'shared' }] },
        },
        locale,
        payloadAPI,
      };

      let answer = result;

      for (const hook of (hooks?.afterOperation ?? []) as ((input: object) => unknown)[]) {
        answer =
          (await hook({ args, collection: { slug }, operation, req, result: answer })) ?? answer;
      }

      return answer;
    };

    const file = { id: 1, text: 'pineapple', filename: 'a.txt' };
    const bare = { id: 1, filename: 'a.txt' };

    it('is left out of files at every depth, in every kind of field, and nowhere else', async () => {
      const users = (await collectionsOf()).find(({ slug }) => slug === 'users')!;

      const record = (value: object) => ({
        id: 7,
        text: 'kept',
        file: value,
        files: [value, 3],
        photo: value,
        mixed: [
          { relationTo: 'files', value },
          { relationTo: 'files', value: 3 },
          { relationTo: 'users', value: { id: 8, text: 'kept', file: value } },
        ],
        manager: { id: 9, text: 'kept', manager: { id: 10, files: [value] } },
        reports: { docs: [{ id: 11, file: value }, 12], hasNextPage: false },
        anything: { docs: [{ relationTo: 'files', value }] },
        group: { file: value },
        tab: { file: value },
        rows: [{ id: 'a', file: value }],
        blocks: [
          { blockType: 'gallery', file: value },
          { blockType: 'shared', file: value },
        ],
        body: {
          root: { children: [{ text: 'kept' }, { type: 'upload', relationTo: 'files', value }] },
        },
        data: { file },
        addedByAHook: file,
      });

      const whole = record(file);
      const before = structuredClone(whole);

      expect(await respond(users, whole)).toEqual(record(bare));
      expect(whole).toEqual(before);

      expect(
        await respond(
          users,
          { photo: { en: file, de: null }, rows: { en: [{ file }], de: [] } },
          { locale: 'all' },
        ),
      ).toEqual({ photo: { en: bare, de: null }, rows: { en: [{ file: bare }], de: [] } });

      for (const operation of ['find', 'update', 'delete']) {
        expect(await respond(users, { docs: [{ file }], totalDocs: 1 }, { operation })).toEqual({
          docs: [{ file: bare }],
          totalDocs: 1,
        });
      }

      const version = { id: 1, version: { file } };

      expect(await respond(users, version, { operation: 'findVersionByID' })).toEqual({
        id: 1,
        version: { file: bare },
      });
      expect(await respond(users, { docs: [version] }, { operation: 'findVersions' })).toEqual({
        docs: [{ id: 1, version: { file: bare } }],
      });
    });

    it('is left out below a localized group, and leaves dates in rich text alone', async () => {
      const users = (await collectionsOf()).find(({ slug }) => slug === 'users')!;
      const seenAt = new Date(0);

      const record = (value: object) => ({
        id: 7,
        translated: { en: { file: value }, es: { file: value } },
        body: { root: { seenAt, link: { relationTo: 'files', value } } },
      });

      expect(await respond(users, record(file), { locale: 'all' })).toEqual(record(bare));
    });

    it('stays for server code, GraphQL, a file read directly and a request that asks', async () => {
      const collections = await collectionsOf();
      const users = collections.find(({ slug }) => slug === 'users')!;
      const files = collections.find(({ slug }) => slug === 'files')!;
      const record = { id: 7, file };

      expect(await respond(files, file)).toEqual(file);
      expect(await respond(users, { totalDocs: 3 }, { operation: 'count' })).toEqual({
        totalDocs: 3,
      });

      for (const options of [
        { payloadAPI: 'GraphQL' },
        { payloadAPI: 'local' },
        { args: { overrideAccess: false } },
        { args: { overrideAccess: true } },
        { args: { populate: { files: { text: true } } } },
      ]) {
        expect(await respond(users, record, options)).toEqual(record);
      }

      for (const own of [{ select: () => ({}) }, { defaultPopulate: { filename: true } }]) {
        const custom = await collectionsOf([
          { slug: 'files', file: true, upload: true, fields: [], ...own },
        ]);

        expect(
          await respond(
            custom.find(({ slug }) => slug === 'users')!,
            record,
          ),
        ).toEqual(record);
      }
    });
  });
});
