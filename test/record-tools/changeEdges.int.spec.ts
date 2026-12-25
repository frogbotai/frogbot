import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { sqliteAdapter } from '@frogbotai/db-sqlite';
import type { Access, CollectionConfig, FrogBotInstance, Tool, ToolCtx } from 'frogbot';
import { FrogBot } from 'frogbot/test';
import { recordTools } from 'frogbot/tools';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { viewableParts } from '../../packages/frogbot/dist/chat/turn/changeAccess.js';
import { toolChangeData } from '../../packages/frogbot/dist/chat/turn/changes.js';
import { toPayloadRequest } from '../../packages/frogbot/dist/seams/request.js';
import { buildTestConfig, openAccess } from '../__helpers/shared/buildTestConfig.js';

const databasePath = fileURLToPath(new URL('./changeEdges.db', import.meta.url));

const usersSlug = 'edge-users';
const companiesSlug = 'edge-companies';
const dealsSlug = 'edge-deals';

type User = { id: number; email: string; team: string };

function teamOf(req: { user?: unknown }): string | undefined {
  const user = req.user as Partial<User> | null | undefined;

  return user?.team;
}

const sameTeam: Access = ({ req }) => {
  const team = teamOf(req);

  return team ? { team: { equals: team } } : false;
};

const Users: CollectionConfig = {
  slug: usersSlug,
  auth: true,
  access: openAccess,
  fields: [{ name: 'team', type: 'text', required: true }],
};

const Companies: CollectionConfig = {
  slug: companiesSlug,
  admin: { useAsTitle: 'name' },
  access: { ...openAccess, read: sameTeam },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'team', type: 'text', required: true },
  ],
};

const Deals: CollectionConfig = {
  slug: dealsSlug,
  admin: { useAsTitle: 'title' },
  access: { read: sameTeam, create: sameTeam, update: sameTeam, delete: sameTeam },
  hooks: {
    afterChange: [
      async ({ doc, req }) => {
        if (doc.note !== 'touch' || req.context.edgeTouched) return doc;

        req.context.edgeTouched = true;

        return req.frogbot.update({
          collection: dealsSlug,
          id: doc.id as number,
          data: { touched: 'by hook' },
          depth: 0,
          req,
          overrideAccess: true,
        });
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'team', type: 'text', required: true },
    { name: 'note', type: 'text' },
    { name: 'touched', type: 'text' },
    { name: 'company', type: 'relationship', relationTo: companiesSlug },
  ],
};

const updateDeals = recordTools({ collections: [dealsSlug] })[7];
const updateUsers = recordTools({ collections: [usersSlug] })[7];

describe('update_records changes at the edges', () => {
  let frogbot: FrogBotInstance;
  let editor: User;
  let count = 0;

  beforeAll(async () => {
    await rm(databasePath, { force: true });

    frogbot = await new FrogBot().init({
      config: await buildTestConfig({
        collections: [Users, Companies, Deals],
        db: sqliteAdapter({ client: { url: `file:${databasePath}` }, transactionOptions: {} }),
      }),
    });
  });

  afterAll(async () => {
    await frogbot?.destroy();
    await rm(databasePath, { force: true });
  });

  beforeEach(async () => {
    editor = await createUser('frogs');
  });

  function createUser(team: string): Promise<User> {
    count += 1;

    return frogbot.create({
      collection: usersSlug,
      data: { email: `edge-${count}@frogbot.test`, password: 'frogbot-test', team },
      overrideAccess: true,
    }) as Promise<User>;
  }

  function createDeal(data: Record<string, unknown>): Promise<{ id: number }> {
    return frogbot.create({
      collection: dealsSlug,
      data: { title: 'Harbor renewal', team: 'frogs', ...data },
      overrideAccess: true,
    }) as Promise<{ id: number }>;
  }

  async function ctx(user: Record<string, unknown>): Promise<ToolCtx> {
    const req = await frogbot.createRequest({ user: { ...user, collection: usersSlug } });

    return { req, agent: { slug: 'assistant', runId: 'run-1' }, overrideAccess: false };
  }

  async function update<TTool extends Tool>(
    tool: TTool,
    input: Parameters<TTool['execute']>[0],
    user: Record<string, unknown> = editor,
  ) {
    const callCtx = await ctx(user);
    const result: unknown = await tool.execute(input, callCtx);
    const changes = await tool.changes!(result, callCtx, input);
    const parts = await Promise.all(
      changes.map((change) => toolChangeData({ ctx: callCtx, toolCallId: 'call-1', change })),
    );

    return { result, parts };
  }

  it('reports the before of the call and the after of an app hook that writes the same record', async () => {
    const deal = await createDeal({ note: 'old' });
    const { result, parts } = await update(updateDeals, {
      collection: dealsSlug,
      id: deal.id,
      data: { note: 'touch' },
    });

    expect(result).toMatchObject({
      docs: [{ id: deal.id, status: 'saved', changed: { note: 'touch', touched: 'by hook' } }],
    });
    expect(parts[0]).toMatchObject({
      status: 'saved',
      fields: [
        { path: 'note', before: 'old', after: 'touch' },
        { path: 'touched', before: null, after: 'by hook' },
      ],
    });
  });

  it("keeps a user's session ids out of the result and the part when they change their password", async () => {
    const self = await createUser('frogs');

    for (const _ of [1, 2]) {
      await frogbot.login({
        collection: usersSlug,
        data: { email: self.email, password: 'frogbot-test' },
      });
    }

    const stored = (await frogbot.findByID({
      collection: usersSlug,
      id: self.id,
      overrideAccess: true,
      showHiddenFields: true,
    })) as { sessions?: { id: string }[] };

    const sids = (stored.sessions ?? []).map(({ id }) => id);

    expect(sids).toHaveLength(2);

    const { result, parts } = await update(
      updateUsers,
      { collection: usersSlug, id: self.id, data: { password: 'a-new-password-1' } },
      { ...self, _sid: sids[0] },
    );

    const visible = JSON.stringify({ result, parts });

    for (const sid of sids) expect(visible).not.toContain(sid);

    expect(visible).not.toMatch(/a-new-password-1|"hash"|"salt"|sessions/);
  });

  it('shows the id of a related record the viewer can no longer read when the chat is reopened', async () => {
    const company = await frogbot.create({
      collection: companiesSlug,
      data: { name: 'Acme Confidential', team: 'frogs' },
      overrideAccess: true,
    });

    const deal = await createDeal({});
    const { parts } = await update(updateDeals, {
      collection: dealsSlug,
      id: deal.id,
      data: { company: company.id },
    });

    expect(parts[0]?.fields).toMatchObject([
      { path: 'company', label: 'Company', before: null, after: 'Acme Confidential' },
    ]);

    const stored = parts.map((data) => ({ type: 'data-record-change', id: 'change-1', data }));
    const viewer = toPayloadRequest((await ctx(editor)).req);
    const [open] = (await viewableParts(viewer, stored)) as typeof stored;

    expect(open?.data?.fields).toMatchObject([{ path: 'company', after: 'Acme Confidential' }]);

    await frogbot.update({
      collection: companiesSlug,
      id: company.id,
      data: { team: 'toads' },
      overrideAccess: true,
    });

    const later = toPayloadRequest((await ctx(editor)).req);
    const [reopened] = (await viewableParts(later, stored)) as typeof stored;

    expect(JSON.stringify(reopened)).not.toContain('Acme Confidential');
    expect(reopened?.data?.fields).toMatchObject([
      { path: 'company', before: null, after: String(company.id) },
    ]);
  });
});
