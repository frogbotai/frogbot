import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  adminsTenant,
  deleteTenant,
  forgetTenants,
  handOverTenant,
  inTenants,
  myTenants,
  ownsTenant,
  roleAtLeast,
  tenantRole,
} from '@frogbotai/plugin-tenancy';
import type { CollectionSlug, FrogBotInstance, FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';
import { docAccessOperation, type PayloadRequest } from 'payload';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type BootedFrogBot, bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const requireFromNext = createRequire(path.resolve(dirname, '../../packages/next/package.json'));

type FieldSchemasToFormState = (args: {
  id: number;
  collectionSlug: string;
  data: Record<string, unknown>;
  fields: unknown[];
  fieldSchemaMap: undefined;
  operation: 'update';
  permissions: unknown;
  preferences: { fields: Record<string, unknown> };
  renderAllFields: false;
  req: PayloadRequest;
  schemaPath: string;
}) => Promise<Record<string, { value?: unknown } | undefined>>;

const { fieldSchemasToFormState } = (await import(
  pathToFileURL(requireFromNext.resolve('@payloadcms/ui/forms/fieldSchemasToFormState')).href
)) as { fieldSchemasToFormState: FieldSchemasToFormState };

type Doc = { id: number; [key: string]: unknown };

const teams = 'teams' as CollectionSlug;
const teamMembers = 'teamMembers' as CollectionSlug;
const notes = 'notes' as CollectionSlug;
const reports = 'reports' as CollectionSlug;

describe('tenancyPlugin on teams', () => {
  let booted: BootedFrogBot;
  let frogbot: FrogBotInstance;
  const users: Record<string, Doc> = {};
  let acme: Doc;

  const password = 'tenancy-test-password';

  const as = (who: string, extra: Record<string, unknown> = {}) =>
    frogbot.createRequest({ user: { ...users[who], collection: 'users', ...extra } });

  const find = async (who: string, collection: CollectionSlug, extra?: Record<string, unknown>) =>
    (
      await frogbot.find({
        collection,
        depth: 0,
        overrideAccess: false,
        req: await as(who, extra),
      })
    ).docs as unknown as Doc[];

  const rows = async (where: Record<string, unknown>) =>
    (
      await frogbot.find({
        collection: teamMembers,
        where: where as never,
        depth: 0,
        overrideAccess: true,
      })
    ).docs as unknown as Doc[];

  const stored = async (collection: CollectionSlug, id: Doc['id']) =>
    (await frogbot.findByID({ collection, id, depth: 0, overrideAccess: true })) as unknown as Doc;

  const createTeam = async (who: string, name: string, data: Record<string, unknown> = {}) =>
    (await frogbot.create({
      collection: teams,
      data: { name, ...data },
      overrideAccess: false,
      req: await as(who),
    })) as unknown as Doc;

  const invite = async (who: string, team: Doc, email: string, role?: string) =>
    (await frogbot.create({
      collection: teamMembers,
      data: { team: team.id, email, ...(role && { role }) },
      overrideAccess: false,
      req: await as(who),
    })) as unknown as Doc;

  const write = async (who: string, data: Record<string, unknown>, collection = notes) =>
    (await frogbot.create({
      collection,
      data,
      depth: 0,
      overrideAccess: false,
      req: await as(who),
    })) as unknown as Doc;

  const signUp = async (email: string, extra: Record<string, unknown> = {}) => {
    const user = (await frogbot.create({
      collection: 'users',
      data: { email, password, ...extra },
      overrideAccess: true,
    })) as unknown as Doc;

    users[email.split('@')[0]] = user;

    return user;
  };

  const signIn = (email: string) =>
    frogbot.login({ collection: 'users', data: { email, password } });

  const join = async (email: string, owner: string, team: Doc, role: string) => {
    await signUp(email);
    const row = await invite(owner, team, email, role);
    await signIn(email);

    return row;
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname, 'plugin-tenancy');
    frogbot = booted.frogbot;
    await clearAndSeed(frogbot, 'empty');

    for (const who of ['colby', 'alice', 'stranger']) {
      await signUp(`${who}@example.com`);
    }

    await signUp('root@example.com', { staff: true });
  });

  afterAll(async () => {
    await booted?.shutdown();
  });

  it('makes the creator the owner, with a unique slug and the app’s fields and hooks', async () => {
    acme = await createTeam('colby', 'Acme Co', { plan: 'pro' });

    expect(acme).toMatchObject({ slug: 'acme-co', motto: 'Onward' });
    expect(acme.plan ?? undefined).toBeUndefined();
    expect(await rows({ team: { equals: acme.id } })).toMatchObject([
      { email: 'colby@example.com', user: users.colby.id, role: 'owner' },
    ]);

    expect((await createTeam('alice', 'Acme Co')).slug).toMatch(/^acme-co-[0-9a-f]{6}$/);
    expect((await createTeam('alice', '!!!')).slug).toBe('team');
  });

  it('shows a team only to its members and super users', async () => {
    expect((await find('colby', teams)).map(({ name }) => name)).toEqual(['Acme Co']);
    expect(await find('stranger', teams)).toEqual([]);
    expect(await find('stranger', teamMembers)).toEqual([]);
    expect(await find('root', teams)).toHaveLength(3);
    await expect(find('root', teams, { collection: 'customers' })).rejects.toThrow();
  });

  it('lets only admins rename a team, and nobody delete one through the API', async () => {
    await invite('colby', acme, 'alice@example.com');

    await expect(
      frogbot.update({
        collection: teams,
        id: acme.id,
        data: { name: 'Alice Co' },
        overrideAccess: false,
        req: await as('alice'),
      }),
    ).rejects.toThrow();

    await expect(
      frogbot.delete({
        collection: teams,
        id: acme.id,
        overrideAccess: false,
        req: await as('root'),
      }),
    ).rejects.toThrow();
  });

  it('leaves an invite unlinked until the invitee signs in, so it tells nobody which emails have accounts', async () => {
    const [pending] = await rows({ email: { equals: 'alice@example.com' } });

    expect(pending).toMatchObject({ team: acme.id, role: 'viewer' });
    expect(pending.user ?? undefined).toBeUndefined();

    await signIn('alice@example.com');

    const [alice] = await rows({ email: { equals: 'alice@example.com' } });

    expect(alice).toMatchObject({ team: acme.id, user: users.alice.id, role: 'viewer' });

    const seen = await find('alice', teamMembers);
    const colbyRow = seen.find(({ email }) => email === 'colby@example.com');
    const aliceRow = seen.find(({ email }) => email === 'alice@example.com');

    expect(colbyRow?.user).toBeUndefined();
    expect(aliceRow?.user).toBe(users.alice.id);

    await expect(invite('alice', acme, 'eve@example.com')).rejects.toThrow();

    await frogbot.update({
      collection: teamMembers,
      id: alice.id,
      data: { role: 'editor' },
      overrideAccess: false,
      req: await as('colby'),
    });

    await expect(invite('alice', acme, 'eve@example.com')).rejects.toThrow();
    await expect(
      frogbot.update({
        collection: teamMembers,
        id: alice.id,
        data: { role: 'admin' },
        overrideAccess: false,
        req: await as('alice'),
      }),
    ).rejects.toThrow();
    await expect(invite('colby', acme, ' Alice@Example.com ')).rejects.toThrow();
  });

  it('keeps exactly one owner, one row or in bulk, and moves it only by a handover', async () => {
    const owners = async () =>
      (await rows({ team: { equals: acme.id }, role: { equals: 'owner' } })).map(
        ({ email }) => email,
      );

    const [owner] = await rows({ team: { equals: acme.id }, role: { equals: 'owner' } });
    const [alice] = await rows({ email: { equals: 'alice@example.com' } });
    const handOverFirst = 'The Owner stays in the team until they hand it over to another member.';

    await expect(
      frogbot.update({
        collection: teamMembers,
        id: owner.id,
        data: { role: 'editor' },
        overrideAccess: true,
      }),
    ).rejects.toThrow(handOverFirst);
    await expect(
      frogbot.update({
        collection: teamMembers,
        where: { team: { equals: acme.id } },
        data: { role: 'viewer' },
        overrideAccess: true,
      }),
    ).rejects.toThrow(handOverFirst);
    await expect(
      frogbot.delete({
        collection: teamMembers,
        id: owner.id,
        overrideAccess: false,
        req: await as('colby'),
      }),
    ).rejects.toThrow(handOverFirst);
    await expect(
      frogbot.delete({
        collection: teamMembers,
        where: { team: { equals: acme.id } },
        overrideAccess: true,
      }),
    ).rejects.toThrow(handOverFirst);

    for (const change of [
      async () =>
        frogbot.update({
          collection: teamMembers,
          id: alice.id,
          data: { role: 'owner' },
          overrideAccess: false,
          req: await as('colby'),
        }),
      () => invite('colby', acme, 'eve@example.com', 'owner'),
    ]) {
      await expect(change()).rejects.toThrow(
        'Nobody is made the Owner of a team by an invite or a role change.',
      );
    }

    await frogbot.update({
      collection: teamMembers,
      id: alice.id,
      data: { role: 'admin' },
      overrideAccess: false,
      req: await as('colby'),
    });

    for (const change of [
      async () =>
        frogbot.update({
          collection: teamMembers,
          id: owner.id,
          data: { role: 'viewer' },
          overrideAccess: false,
          req: await as('alice'),
        }),
      async () =>
        frogbot.delete({
          collection: teamMembers,
          id: owner.id,
          overrideAccess: false,
          req: await as('alice'),
        }),
    ]) {
      await expect(change()).rejects.toThrow(
        "Only the team's Owner can change or remove the Owner.",
      );
    }

    expect(await owners()).toEqual(['colby@example.com']);
    expect(await rows({ team: { equals: acme.id } })).toHaveLength(2);

    expect(
      await handOverTenant(await as('alice'), { tenant: acme.id, to: alice.id, by: 'owner' }),
    ).toMatchObject({ done: false, status: 403 });
    expect(
      await handOverTenant(await as('stranger'), {
        tenant: acme.id,
        to: alice.id,
        by: 'superUser',
      }),
    ).toMatchObject({ done: false, status: 403 });
    expect(
      await handOverTenant(await as('colby'), { tenant: acme.id, to: owner.id, by: 'owner' }),
    ).toMatchObject({ done: false, status: 400 });
    expect(
      await handOverTenant(await as('colby'), { tenant: acme.id, to: alice.id, by: 'owner' }),
    ).toEqual({ done: true, from: String(owner.id), to: String(alice.id) });
    expect(await owners()).toEqual(['alice@example.com']);
    expect(await tenantRole(await as('colby'), acme.id)).toBe('admin');

    expect(
      await handOverTenant(await as('root'), { tenant: acme.id, to: owner.id, by: 'superUser' }),
    ).toMatchObject({ done: true });
    expect(await owners()).toEqual(['colby@example.com']);
  });

  it('keeps a declared collection’s records in their team: read, create, move, update and delete', async () => {
    await signUp('client@example.com');
    const other = await createTeam('client', 'Other Co');

    const mine = await write('colby', { title: 'Acme plan', team: acme.id });
    await write('client', { title: 'Other plan', team: other.id });

    expect((await find('colby', notes)).map(({ title }) => title)).toEqual(['Acme plan']);
    expect((await find('client', notes)).map(({ title }) => title)).toEqual(['Other plan']);
    expect(await find('alice', notes)).toHaveLength(1);
    await expect(find('stranger', notes)).rejects.toThrow();
    await expect(write('client', { title: 'Sneaky', team: acme.id })).rejects.toThrow();

    expect((await write('colby', { title: 'Defaulted' })).team).toBe(acme.id);

    await frogbot.update({
      collection: notes,
      id: mine.id,
      data: { title: 'planted', team: other.id },
      overrideAccess: false,
      req: await as('colby'),
    });

    expect(await stored(notes, mine.id)).toMatchObject({ team: acme.id, title: 'planted' });

    await expect(
      frogbot.update({
        collection: notes,
        id: mine.id,
        data: { title: 'defaced' },
        overrideAccess: false,
        req: await as('client'),
      }),
    ).rejects.toThrow();
    await expect(
      frogbot.delete({
        collection: notes,
        id: mine.id,
        overrideAccess: false,
        req: await as('client'),
      }),
    ).rejects.toThrow();

    await frogbot.delete({
      collection: notes,
      where: { id: { exists: true } },
      overrideAccess: false,
      req: await as('client'),
    });

    expect(await stored(notes, mine.id)).toMatchObject({ title: 'planted' });

    await join('ed@example.com', 'colby', acme, 'editor');
    const edits = await write('ed', { title: 'By Ed', team: acme.id });

    await expect(
      frogbot.delete({
        collection: notes,
        id: edits.id,
        overrideAccess: false,
        req: await as('ed'),
      }),
    ).rejects.toThrow();

    await frogbot.delete({
      collection: notes,
      id: edits.id,
      overrideAccess: false,
      req: await as('alice'),
    });
  });

  it('applies tenantScoped() roles on top of the collection’s own access', async () => {
    await join('vic@example.com', 'colby', acme, 'viewer');
    const report = await write('colby', { title: 'Q3', team: acme.id }, reports);

    expect((await find('ed', reports)).map(({ title }) => title)).toEqual(['Q3']);
    expect(await find('vic', reports)).toEqual([]);
    await expect(
      frogbot.delete({
        collection: reports,
        id: report.id,
        overrideAccess: false,
        req: await as('alice'),
      }),
    ).rejects.toThrow();

    await frogbot.delete({
      collection: reports,
      id: report.id,
      overrideAccess: false,
      req: await as('colby'),
    });
  });

  it('gives a user of another auth collection none of the memberships of a user with the same ID', async () => {
    const twin = await as('colby', { collection: 'customers' });

    expect(await myTenants(twin)).toEqual({ all: [], editable: [], admin: [], owner: [] });
    expect(await tenantRole(twin, acme.id)).toBeNull();
    await expect(find('colby', teams, { collection: 'customers' })).rejects.toThrow();
    await expect(find('colby', notes, { collection: 'customers' })).rejects.toThrow();
    await expect(
      frogbot.create({
        collection: teams,
        data: { name: 'Twin Co' },
        overrideAccess: false,
        req: twin,
      }),
    ).rejects.toThrow();

    const [alice] = await rows({ email: { equals: 'alice@example.com' } });

    expect(
      await handOverTenant(twin, { tenant: acme.id, to: alice.id, by: 'owner' }),
    ).toMatchObject({
      done: false,
      status: 403,
    });
  });

  it('refuses a handover with no signed-in owner, and lets trusted code name one', async () => {
    await signUp('bob@example.com');
    const seeded = (await frogbot.create({
      collection: teams,
      data: { name: 'Seeded Co' },
      overrideAccess: true,
    })) as unknown as Doc;

    expect(await rows({ team: { equals: seeded.id }, role: { equals: 'owner' } })).toEqual([]);

    const bob = (await frogbot.create({
      collection: teamMembers,
      data: { team: seeded.id, email: 'bob@example.com', role: 'viewer' },
      overrideAccess: true,
    })) as unknown as Doc;

    await signIn('bob@example.com');

    const anonymous = await frogbot.createRequest();

    for (const by of ['owner', 'superUser'] as const) {
      expect(await handOverTenant(anonymous, { tenant: seeded.id, to: bob.id, by })).toMatchObject({
        done: false,
        status: 403,
      });
    }

    expect(
      await handOverTenant(anonymous, { tenant: seeded.id, to: bob.id, by: 'system' }),
    ).toMatchObject({ done: true });
    expect(await ownsTenant(await as('bob'), seeded.id)).toBe(true);
  });

  it('keeps a request limited to one team (async requestTenant) inside it', async () => {
    await signUp('kim@example.com');
    await signUp('lee@example.com');
    const x = await createTeam('kim', 'Kim X');
    const y = await createTeam('kim', 'Kim Y');
    const lee = await invite('kim', y, 'lee@example.com', 'admin');
    await signIn('lee@example.com');

    const scoped = await as('kim', { onlyTenant: x.id });

    expect((await myTenants(scoped)).all.map(String)).toEqual([String(x.id)]);
    expect((await find('kim', teams, { onlyTenant: x.id })).map(({ name }) => name)).toEqual([
      'Kim X',
    ]);
    expect(await handOverTenant(scoped, { tenant: y.id, to: lee.id, by: 'owner' })).toMatchObject({
      done: false,
      status: 403,
    });
    expect(await deleteTenant(scoped, { tenant: y.id, by: 'owner' })).toMatchObject({
      done: false,
      status: 403,
    });
    await expect(
      frogbot.create({
        collection: teams,
        data: { name: 'Escape' },
        overrideAccess: false,
        req: scoped,
      }),
    ).rejects.toThrow();
    expect(await rows({ team: { equals: y.id }, role: { equals: 'owner' } })).toMatchObject([
      { user: users.kim.id },
    ]);
  });

  it('lets a member leave, and an admin remove anyone', async () => {
    const invited = await invite('colby', acme, 'bob@example.com');

    await frogbot.delete({
      collection: teamMembers,
      id: invited.id,
      overrideAccess: false,
      req: await as('colby'),
    });

    const [vic] = await rows({ email: { equals: 'vic@example.com' }, team: { equals: acme.id } });

    await frogbot.delete({
      collection: teamMembers,
      id: vic.id,
      overrideAccess: false,
      req: await as('vic'),
    });

    expect(await rows({ email: { equals: 'vic@example.com' }, team: { equals: acme.id } })).toEqual(
      [],
    );
  });

  it('claims invites at sign-in and still makes the invitee their own team', async () => {
    await invite('colby', acme, 'pat@example.com');
    await signUp('pat@example.com', { name: 'Pat Lee' });
    await signIn('pat@example.com');

    expect(await rows({ user: { equals: users.pat.id } })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ team: acme.id, role: 'viewer' }),
        expect.objectContaining({ role: 'owner' }),
      ]),
    );
    expect((await find('pat', teams)).map(({ name }) => name)).toContain("Pat's team");
  });

  it('makes a personal team at a sign-in that finds none, unless skipped', async () => {
    await signUp('jo.ann@example.com');
    await signIn('jo.ann@example.com');
    await signIn('jo.ann@example.com');

    expect((await find('jo.ann', teams)).map(({ name }) => name)).toEqual(["Jo's team"]);

    await signUp('robot@example.com', { robot: true });
    await signIn('robot@example.com');

    expect(await rows({ user: { equals: users.robot.id } })).toEqual([]);
  });

  it('exports helpers that read memberships once per request', async () => {
    const req: FrogBotRequest = await as('colby');
    const mine = await myTenants(req);

    expect(mine.all.map(String)).toEqual([String(acme.id)]);
    expect(mine.editable).toEqual(mine.all);
    expect(mine.admin).toEqual(mine.all);
    expect(mine.owner).toEqual(mine.all);
    expect(await ownsTenant(req, acme.id)).toBe(true);
    expect(await ownsTenant(await as('pat'), acme.id)).toBe(false);
    expect(roleAtLeast('owner', 'admin')).toBe(true);
    expect(roleAtLeast('admin', 'owner')).toBe(false);
    expect(roleAtLeast(null, 'viewer')).toBe(false);
    expect(await adminsTenant(req, acme.id)).toBe(true);
    expect(await adminsTenant(req, { id: acme.id })).toBe(true);
    expect(await adminsTenant(await as('pat'), acme.id)).toBe(false);
    expect(await tenantRole(req, acme.id)).toBe('owner');
    expect(await tenantRole(await as('pat'), acme.id)).toBe('viewer');
    expect(await tenantRole(await as('stranger'), acme.id)).toBeNull();
    expect(await inTenants('team')({ req })).toEqual({ team: { in: mine.all } });
    expect(await inTenants('team', { role: 'admin' })({ req: await as('stranger') })).toBe(false);

    const dummy = await frogbot.createRequest();

    expect(await inTenants('team')({ req: dummy })).toBe(false);
    expect(await myTenants(dummy)).toEqual({ all: [], editable: [], admin: [], owner: [] });
    expect(myTenants(req)).toBe(myTenants(req));

    forgetTenants(req);

    expect(await myTenants(req)).toEqual(mine);
  });

  it('refuses to delete a user who still owns a team, and removes the memberships of one who doesn’t', async () => {
    await expect(
      frogbot.delete({ collection: 'users', id: users.colby.id, overrideAccess: true }),
    ).rejects.toThrow('This user owns a team.');

    await signUp('temp@example.com', { robot: true });
    await invite('colby', acme, 'temp@example.com');
    await signIn('temp@example.com');

    expect(await rows({ user: { equals: users.temp.id } })).toHaveLength(1);

    await frogbot.delete({ collection: 'users', id: users.temp.id, overrideAccess: true });

    expect(await rows({ email: { equals: 'temp@example.com' } })).toEqual([]);
  });

  it('opens the admin create views to members who may create, and still refuses a tenant they can’t use', async () => {
    const createAccess = async (
      who: string,
      slug: CollectionSlug,
      data: Record<string, unknown>,
    ) => {
      const req = toPayloadRequest(await as(who));

      return (
        await docAccessOperation({
          collection: { config: req.payload.collections[slug].config },
          data: { ...data, _status: 'draft' },
          req,
        })
      ).create;
    };

    expect(await createAccess('alice', notes, {})).toBe(true);
    expect(await createAccess('alice', teamMembers, {})).toBe(true);
    expect(await createAccess('ed', notes, {})).toBe(true);
    expect(await createAccess('ed', teamMembers, { team: acme.id })).toBeFalsy();
    expect(await createAccess('stranger', notes, {})).toBeFalsy();
    expect(await createAccess('stranger', teamMembers, {})).toBeFalsy();

    const other = (await rows({ email: { equals: 'client@example.com' } }))[0].team as number;

    expect(await createAccess('alice', notes, { team: other })).toBeFalsy();
    expect(await createAccess('alice', teamMembers, { team: other })).toBeFalsy();
    await expect(write('alice', { title: 'Sneaky', team: other })).rejects.toThrow();
    await expect(invite('alice', { id: other }, 'eve@example.com')).rejects.toThrow();
  });

  it('lets trusted code with no signed-in user create a record in any team', async () => {
    const seeded = (await frogbot.create({
      collection: notes,
      data: { title: 'Seeded', team: acme.id },
      depth: 0,
      overrideAccess: true,
    })) as unknown as Doc;

    expect(seeded.team).toBe(acme.id);

    const member = (await frogbot.create({
      collection: teamMembers,
      data: { team: acme.id, email: 'seeded@example.com' },
      depth: 0,
      overrideAccess: true,
    })) as unknown as Doc;

    expect(member).toMatchObject({ team: acme.id, role: 'viewer' });

    await frogbot.delete({ collection: notes, id: seeded.id, overrideAccess: true });
    await frogbot.delete({ collection: teamMembers, id: member.id, overrideAccess: true });
  });

  it('shows a team admin the user of a member row in the admin form, with labelled roles', async () => {
    const [pat] = await rows({ email: { equals: 'pat@example.com' }, team: { equals: acme.id } });
    const [owner] = await rows({ team: { equals: acme.id }, role: { equals: 'owner' } });
    const config = booted.payload.collections[teamMembers].config;

    const formState = async (who: string, row: Doc) => {
      const req = toPayloadRequest(await as(who));
      const data = (await frogbot.findByID({
        collection: teamMembers,
        id: row.id,
        depth: 0,
        overrideAccess: false,
        req: await as(who),
      })) as unknown as Doc;

      const permissions = await docAccessOperation({
        id: row.id,
        collection: { config },
        data: { ...data, _status: 'draft' },
        req,
      });

      return {
        data,
        permissions,
        state: await fieldSchemasToFormState({
          id: row.id,
          collectionSlug: teamMembers,
          data,
          fields: config.fields,
          fieldSchemaMap: undefined,
          operation: 'update',
          permissions: permissions.fields,
          preferences: { fields: {} },
          renderAllFields: false,
          req,
          schemaPath: teamMembers,
        }),
      };
    };

    const canUpdateRole = (fields: unknown) => {
      const role = fields === true ? true : (fields as Record<string, unknown> | undefined)?.role;

      return role === true || (role as { update?: unknown } | undefined)?.update === true;
    };

    const asAdmin = await formState('alice', pat);

    expect(asAdmin.data.user).toBe(users.pat.id);
    expect(asAdmin.state.user).toMatchObject({ value: users.pat.id });
    expect(canUpdateRole(asAdmin.permissions.fields)).toBe(true);

    const asEditor = await formState('ed', pat);

    expect(asEditor.state.user).toBeUndefined();

    const ownerRow = await formState('colby', owner);

    expect(canUpdateRole(ownerRow.permissions.fields)).toBe(false);
    expect(config.fields.find((field) => 'name' in field && field.name === 'role')).toMatchObject({
      options: expect.arrayContaining([{ label: 'Owner', value: 'owner' }]),
    });
  });

  it('deletes a team with its members and records only through deleteTenant', async () => {
    await signUp('gus@example.com');
    const gone = await createTeam('gus', 'Gone Co');
    await join('hal@example.com', 'gus', gone, 'admin');
    const note = await write('gus', { title: 'Doomed', team: gone.id });
    const [owner] = await rows({ team: { equals: gone.id }, role: { equals: 'owner' } });

    const forged = await as('hal');
    forged.context.pluginTenancyDeletingTenant = true;

    await expect(
      frogbot.delete({ collection: teamMembers, id: owner.id, overrideAccess: false, req: forged }),
    ).rejects.toThrow("Only the team's Owner can change or remove the Owner.");

    expect(await deleteTenant(await as('hal'), { tenant: gone.id, by: 'owner' })).toMatchObject({
      done: false,
      status: 403,
    });
    expect(await deleteTenant(await as('gus'), { tenant: gone.id, by: 'owner' })).toEqual({
      done: true,
    });

    expect(
      await frogbot.count({
        collection: teams,
        where: { id: { equals: gone.id } },
        overrideAccess: true,
      }),
    ).toMatchObject({ totalDocs: 0 });
    expect(await rows({ team: { equals: gone.id } })).toEqual([]);
    expect(
      await frogbot.count({
        collection: notes,
        where: { id: { equals: note.id } },
        overrideAccess: true,
      }),
    ).toMatchObject({ totalDocs: 0 });
  });
});
