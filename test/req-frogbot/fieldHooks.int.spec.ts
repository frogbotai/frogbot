import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPayloadRequest, type PayloadRequest } from 'payload';
import { applyUserReadAccess, initAdminContext } from 'payload/internal';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { fieldHookNames, nestedPaths } from './config.js';
import { clearProbeLog, probeLog, seen } from './probe.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

let booted: BootedFrogBot;
let member: { id: number | string; email: string };

const email = 'probe@frogbot.local';
const password = 'probe-password';

async function bareRequest(): Promise<PayloadRequest> {
  const user = await booted.payload.findByID({ collection: 'members', id: member.id });

  clearProbeLog();

  return createPayloadRequest({
    payload: booted.payload,
    user: { ...user, collection: 'members' },
  });
}

beforeAll(async () => {
  booted = await bootFrogBot(dirname);
});

afterAll(async () => {
  await booted?.shutdown();
});

beforeEach(async () => {
  await clearAndSeed(booted.frogbot, 'empty');

  member = (await booted.frogbot.create({
    collection: 'members',
    data: { email, password },
    overrideAccess: true,
  })) as typeof member;

  clearProbeLog();
});

describe('field hooks get req.frogbot where no operation attached it', () => {
  for (const overrideAccess of [false, true]) {
    describe(`overrideAccess: ${overrideAccess}`, () => {
      it('admin sign-in (applyUserReadAccess)', async () => {
        const req = await bareRequest();

        await applyUserReadAccess({
          collection: booted.payload.collections.members.config,
          depth: 0,
          overrideAccess,
          req,
          showHiddenFields: false,
          user: { ...req.user!, collection: 'members' },
        });

        expect(seen('probe.afterRead')).toEqual([true]);
      });

      it('validate', async () => {
        await booted.payload.validate({
          collection: 'members',
          id: member.id,
          data: { email },
          overrideAccess,
          req: await bareRequest(),
        });

        expect(seen('probe.afterRead').length).toBeGreaterThan(0);
        expect(seen('probe.afterRead').every(Boolean)).toBe(true);
      });

      it('resetPassword', async () => {
        const token = await booted.payload.forgotPassword({
          collection: 'members',
          data: { email },
          disableEmail: true,
        });

        clearProbeLog();

        await booted.payload.resetPassword({
          collection: 'members',
          data: { password, token: String(token) },
          overrideAccess,
        });

        expect(seen('probe.afterRead').length).toBeGreaterThan(0);
        expect(seen('probe.afterRead').every(Boolean)).toBe(true);
      });
    });
  }
});

describe('admin server components', () => {
  it('get a req with req.frogbot from the admin context', async () => {
    const login = await booted.payload.login({
      collection: 'members',
      data: { email, password },
    });

    clearProbeLog();

    const stop = (): never => {
      throw new Error('navigation');
    };

    const context = await initAdminContext({
      configPromise: booted.payload.config,
      importMap: {},
      serverAdapter: {
        forbidden: stop,
        getCookies: () => new Map(),
        getHeaders: () => new Headers({ Authorization: `JWT ${login.token}` }),
        notFound: stop,
        permanentRedirect: stop,
        redirect: stop,
        setCookie: () => undefined,
        unauthorized: stop,
      },
    });

    expect(typeof Reflect.get(context.req, 'frogbot')?.find).toBe('function');
    expect(seen('probe.afterRead').length).toBeGreaterThan(0);
    expect(seen('probe.afterRead').every(Boolean)).toBe(true);
  });
});

const fullData = {
  top: 'a',
  list: [{ inArray: 'a' }],
  layout: [
    { blockType: 'inline', inBlock: 'a' },
    { blockType: 'nest', group: { rows: [{ deep: 'a' }] } },
  ],
  refs: [{ blockType: 'shared', sharedBlock: 'a' }],
  box: { inGroup: 'a' },
  named: { inNamedTab: 'a' },
  inUnnamedTab: 'a',
  inRow: 'a',
  inCollapsible: 'a',
};

function missingFrogBot(hooks: readonly string[]): string[] {
  return nestedPaths.flatMap((field) =>
    hooks.flatMap((hook) => {
      const calls = seen(`${field}.${hook}`);

      if (calls.length === 0) return [`${field}.${hook} not called`];

      return calls.every(Boolean) ? [] : [`${field}.${hook} without req.frogbot`];
    }),
  );
}

describe('field hooks get req.frogbot at every nesting level', () => {
  it('local API create, update, read and duplicate', async () => {
    const created = await booted.frogbot.create({ collection: 'items', data: fullData });

    await booted.frogbot.update({ collection: 'items', id: created.id, data: { top: 'b' } });
    await booted.frogbot.findByID({ collection: 'items', id: created.id });
    await booted.frogbot.duplicate({ collection: 'items', id: created.id });

    expect(missingFrogBot(fieldHookNames)).toEqual([]);
  });

  it('REST create and read', async () => {
    const created = await booted.restClient.post('/api/items', fullData);

    expect(created.status).toBe(201);

    const id = (created.body as { doc: { id: string } }).doc.id;

    await booted.restClient.get(`/api/items/${id}`);

    expect(missingFrogBot(['beforeValidate', 'beforeChange', 'afterChange', 'afterRead'])).toEqual(
      [],
    );
  });

  it('a populated relationship', async () => {
    const item = await booted.frogbot.create({ collection: 'items', data: fullData });
    const holder = await booted.frogbot.create({ collection: 'holders', data: { item: item.id } });

    clearProbeLog();

    await booted.frogbot.findByID({ collection: 'holders', id: holder.id, depth: 1 });

    expect(missingFrogBot(['afterRead'])).toEqual([]);
  });

  it('a bare Payload request on a nested read', async () => {
    const item = await booted.frogbot.create({ collection: 'items', data: fullData });

    clearProbeLog();

    await booted.payload.findByID({
      collection: 'items',
      id: item.id,
      overrideAccess: true,
      req: await bareRequest(),
    });

    expect(probeLog.length).toBeGreaterThan(0);
    expect(missingFrogBot(['afterRead'])).toEqual([]);
  });
});

function bioMentioning(id: number | string) {
  const text = (value: string) => ({
    type: 'text',
    text: value,
    detail: 0,
    format: 0,
    mode: 'normal',
    style: '',
    version: 1,
  });

  return {
    root: {
      type: 'root',
      direction: null,
      format: '',
      indent: 0,
      version: 1,
      children: [
        {
          type: 'paragraph',
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          textStyle: '',
          version: 1,
          children: [
            text('Hi '),
            { type: 'mention', label: 'Old name', relationTo: 'writers', value: id, version: 1 },
          ],
        },
      ],
    },
  };
}

function mentionLabel(doc: { bio?: unknown }): unknown {
  const root = (doc.bio as ReturnType<typeof bioMentioning>).root;

  const nodes: { type: string; label?: string }[] = root.children[0].children;

  return nodes.find((node) => node.type === 'mention')?.label;
}

describe('rich text editor hooks get req.frogbot where no operation attached it', () => {
  for (const overrideAccess of [false, true]) {
    it(`admin sign-in refreshes a mention label (overrideAccess: ${overrideAccess})`, async () => {
      const sam = await booted.frogbot.create({
        collection: 'writers',
        data: { email: 'sam@frogbot.local', password, name: 'Sam Current' },
        overrideAccess: true,
      });

      const ana = await booted.frogbot.create({
        collection: 'writers',
        data: { email: 'ana@frogbot.local', password, name: 'Ana', bio: bioMentioning(sam.id) },
        overrideAccess: true,
      });

      const req = await createPayloadRequest({
        payload: booted.payload,
        user: { ...(ana as object), collection: 'writers' } as never,
      });

      const user = await applyUserReadAccess({
        collection: booted.payload.collections.writers.config,
        depth: 1,
        overrideAccess,
        req,
        showHiddenFields: false,
        user: { ...req.user!, collection: 'writers' },
      });

      expect(mentionLabel(user as { bio?: unknown })).toBe('Sam Current');
    });
  }
});
