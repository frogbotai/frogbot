import type { CollectionConfig, FrogBotConfig, FrogBotRequest, Plugin } from 'frogbot';
import type { MemoryAdapter } from 'frogbot/memory';
import { describe, expect, it, vi } from 'vitest';

import { resolveSearchPredicate } from '../../../packages/frogbot/src/search/predicates.js';
import { allow, rolesPlugin } from '../../../packages/plugins/plugin-roles/src/index.js';
import {
  inTenants,
  limitedTenant,
  memberID,
  myTenants,
  personalTenantName,
  tenancyOptions,
  tenancyPlugin,
  tenantScoped,
} from '../../../packages/plugins/plugin-tenancy/src/index.js';
import { index } from '../frogbot/search/fixture.js';

type Options = Parameters<typeof tenancyPlugin>[0];

type Access = (args: Record<string, unknown>) => unknown;

const users: CollectionConfig = { slug: 'users', auth: true, fields: [] };
const notes: CollectionConfig = { slug: 'notes', fields: [{ name: 'title', type: 'text' }] };

const configure = async (
  collections: CollectionConfig[],
  options?: Options,
  extra: Partial<FrogBotConfig> = {},
) => tenancyPlugin(options)({ collections, ...extra } as unknown as FrogBotConfig);

const run = async (collections: CollectionConfig[], options?: Options) =>
  (await configure(collections, options)).collections;

const names = (collection: CollectionConfig | undefined) =>
  collection?.fields.map((field) => ('name' in field ? field.name : ''));

const bySlug = (collections: CollectionConfig[], slug: string) =>
  collections.find((collection) => collection.slug === slug)!;

const fieldOf = (collection: CollectionConfig, name: string) =>
  collection.fields.find((field) => 'name' in field && field.name === name) as unknown as {
    access?: Record<string, Access>;
    [key: string]: unknown;
  };

const request = (
  config: FrogBotConfig,
  user: Record<string, unknown> | null,
  rows: Record<string, unknown>[] = [],
) => {
  const find = vi.fn(() => Promise.resolve({ docs: rows }));
  const req = {
    user,
    context: {},
    t: (key: string) => key,
    frogbot: { config, find },
  } as unknown as FrogBotRequest;

  return { req, find };
};

const access = (collection: CollectionConfig, operation: string) =>
  (collection.access as Record<string, Access>)[operation];

describe('personalTenantName', () => {
  it('uses the first name, else the start of the email', () => {
    expect(personalTenantName({ name: 'Colby Gilbert' }, 'workspace')).toBe("Colby's workspace");
    expect(personalTenantName({ name: '  ', email: 'pat.lee@example.com' }, 'team')).toBe(
      "Pat's team",
    );
    expect(personalTenantName({ email: 'jo+dojo@example.com' }, 'team')).toBe("Jo's team");
    expect(personalTenantName({}, 'workspace')).toBe('My workspace');
  });
});

describe('tenancyPlugin', () => {
  it('adds tenants and members after the auth collection, with their defaults', async () => {
    const collections = await run([users, notes]);

    expect(collections.map(({ slug }) => slug)).toEqual(['users', 'tenants', 'members', 'notes']);
    expect(names(collections[1])).toEqual(['name', 'slug', 'members']);
    expect(names(collections[2])).toEqual(['tenant', 'email', 'user', 'role']);
    expect(collections[2].indexes).toEqual([{ fields: ['tenant', 'email'], unique: true }]);
    expect(collections[0].hooks?.afterLogin).toHaveLength(1);
    expect(collections[0].hooks?.beforeDelete).toHaveLength(1);
  });

  it('runs after plugin-roles and keeps its options on the config, not the process', async () => {
    expect(tenancyPlugin().order).toBe(200);
    expect(rolesPlugin().order).toBe(100);

    const a = await configure([users], { tenantsSlug: 'teams' });
    const b = await configure([users], { tenantsSlug: 'workspaces' });

    expect(tenancyOptions(request(a, null).req).tenantsSlug).toBe('teams');
    expect(tenancyOptions(request(b, null).req).tenantsSlug).toBe('workspaces');
  });

  it('takes the app’s slugs and merges its additions without dropping a lock or an index', async () => {
    const open = () => true;
    const audit = () => undefined;
    const collections = await run([users], {
      tenantsSlug: 'teams',
      membersSlug: 'teamMembers',
      tenantField: 'team',
      tenants: {
        admin: { group: 'Teams' },
        fields: [
          { name: 'motto', type: 'text' },
          { name: 'name', type: 'textarea' },
          { name: 'slug', type: 'text', label: 'Handle' },
        ],
      },
      members: {
        access: { read: open, delete: open },
        hooks: { afterDelete: [audit] },
        indexes: [{ fields: ['role'] }],
        fields: [
          { name: 'user', type: 'relationship', relationTo: 'users', label: 'Account' },
          { name: 'team', type: 'relationship', relationTo: 'teams' },
          { name: 'role', type: 'select', options: ['viewer', 'billing'] },
        ],
      },
    });

    const teams = bySlug(collections, 'teams');
    const members = bySlug(collections, 'teamMembers');

    expect(teams.admin).toEqual({ useAsTitle: 'name', icon: 'building', group: 'Teams' });
    expect(names(teams)).toEqual(['name', 'slug', 'motto', 'members']);
    expect(teams.fields[0]).toMatchObject({ type: 'textarea' });
    expect(fieldOf(teams, 'slug')).toMatchObject({
      label: 'Handle',
      unique: true,
      admin: { readOnly: true },
    });
    expect(fieldOf(teams, 'slug').access?.update?.({})).toBe(false);
    expect(teams.fields.at(-1)).toMatchObject({
      type: 'join',
      collection: 'teamMembers',
      on: 'team',
    });

    expect(members.indexes).toEqual([
      { fields: ['team', 'email'], unique: true },
      { fields: ['role'] },
    ]);
    expect(fieldOf(members, 'user')).toMatchObject({ label: 'Account', relationTo: 'users' });
    expect(fieldOf(members, 'user').access?.create?.({})).toBe(false);
    expect(fieldOf(members, 'user').access?.update?.({})).toBe(false);
    expect(fieldOf(members, 'team').access?.update?.({})).toBe(false);
    expect(fieldOf(members, 'role').options).toEqual([
      { label: 'Viewer', value: 'viewer' },
      { label: 'Editor', value: 'editor' },
      { label: 'Admin', value: 'admin' },
      { label: 'Owner', value: 'owner' },
    ]);
    expect(members.hooks?.afterDelete?.at(-1)).toBe(audit);
    expect(members.hooks?.afterDelete).toHaveLength(2);

    expect(access(members, 'read')).not.toBe(open);

    const plugged = await configure([users], { members: { access: { read: open } } });
    const { req } = request(plugged, { id: 9, collection: 'users' });

    expect(await access(bySlug(plugged.collections, 'members'), 'read')({ req })).toEqual({
      id: { exists: false },
    });
  });

  it('refuses a missing auth collection, a slug already taken and an unknown scoped collection', async () => {
    await expect(run([notes])).rejects.toThrow("Auth collection 'users' must exist");
    await expect(run([users, { slug: 'members', fields: [] }])).rejects.toThrow(
      "Collection 'members' already exists",
    );
    await expect(run([users], { collections: { ghosts: true } })).rejects.toThrow(
      'collections.ghosts: no such collection',
    );
    await expect(run([users], { collections: { users: true } })).rejects.toThrow(
      "can't be tenant-scoped",
    );
    await expect(
      run([users, { slug: 'notes', fields: [{ name: 'tenant', type: 'text' }] }], {
        collections: { notes: true },
      }),
    ).rejects.toThrow("field 'tenant' must be a single relationship to 'tenants'");
  });
});

describe('tenant-scoped collections', () => {
  const editorOf1 = [{ tenant: 1, role: 'editor', user: 7 }];

  it('adds a required, locked tenant field and wraps every access operation', async () => {
    const config = await configure([users, notes], { collections: { notes: true } });
    const scoped = bySlug(config.collections, 'notes');
    const tenant = fieldOf(scoped, 'tenant');

    expect(tenant).toMatchObject({
      type: 'relationship',
      relationTo: 'tenants',
      required: true,
      index: true,
      hasMany: false,
    });
    expect(tenant.access?.update?.({})).toBe(false);
    expect(Object.keys(scoped.access ?? {}).sort()).toEqual(
      ['create', 'delete', 'read', 'readVersions', 'unlock', 'update', 'validate'].sort(),
    );
    expect(tenancyOptions(request(config, null).req).scopedCollections).toEqual({
      notes: 'tenant',
    });
  });

  it('treats tenantScoped() like the collections option, with its own roles and field', async () => {
    const config = await configure([
      users,
      tenantScoped(
        {
          slug: 'reports',
          fields: [{ name: 'team', type: 'relationship', relationTo: 'tenants', label: 'Team' }],
        },
        { field: 'team', roles: { read: 'admin' } },
      ),
    ]);

    const reports = bySlug(config.collections, 'reports');

    expect(fieldOf(reports, 'team')).toMatchObject({ label: 'Team', required: true });
    expect(fieldOf(reports, 'team').access?.update?.({})).toBe(false);

    const { req } = request(config, { id: 7, collection: 'users' }, editorOf1);

    expect(await access(reports, 'read')({ req })).toBe(false);
  });

  it('scopes read, update and delete to the member’s tenants by role, and checks the tenant on create', async () => {
    const config = await configure([users, notes], { collections: { notes: true } });
    const scoped = bySlug(config.collections, 'notes');
    const { req } = request(config, { id: 7, collection: 'users' }, editorOf1);

    expect(await access(scoped, 'read')({ req })).toEqual({ tenant: { in: [1] } });
    expect(await access(scoped, 'update')({ req })).toEqual({ tenant: { in: [1] } });
    expect(await access(scoped, 'readVersions')({ req })).toEqual({
      'version.tenant': { in: [1] },
    });
    expect(await access(scoped, 'delete')({ req })).toBe(false);
    expect(await access(scoped, 'create')({ req, data: { tenant: 1 } })).toBe(true);
    expect(await access(scoped, 'create')({ req, data: { tenant: 2 } })).toBe(false);
    expect(await access(scoped, 'create')({ req })).toBe(true);
  });

  it('opens the admin create view (data with no tenant) only to members who may create somewhere', async () => {
    const config = await configure([users, notes], { collections: { notes: true } });
    const create = access(bySlug(config.collections, 'notes'), 'create');
    const editor = request(config, { id: 7, collection: 'users' }, editorOf1).req;
    const viewer = request(config, { id: 7, collection: 'users' }, [
      { tenant: 1, role: 'viewer', user: 7 },
    ]).req;

    const loner = request(config, { id: 7, collection: 'users' }, []).req;

    expect(await create({ req: editor, data: {} })).toBe(true);
    expect(await create({ req: editor, data: { _status: 'draft' } })).toBe(true);
    expect(await create({ req: editor, data: { tenant: null } })).toBe(true);
    expect(await create({ req: editor, data: { tenant: 2 } })).toBe(false);
    expect(await create({ req: viewer, data: {} })).toBe(false);
    expect(await create({ req: loner, data: {} })).toBe(false);
    expect(await create({ req: request(config, null).req, data: {} })).toBe(false);
  });

  it('lets trusted code with no user name any tenant, and offers a member only their own', async () => {
    const config = await configure([users, notes], { collections: { notes: true } });
    const { filterOptions } = fieldOf(bySlug(config.collections, 'notes'), 'tenant') as {
      filterOptions: (args: { req: FrogBotRequest }) => unknown;
    };

    expect(await filterOptions({ req: request(config, null).req })).toBe(true);
    expect(
      await filterOptions({ req: request(config, { id: 7, collection: 'users' }, editorOf1).req }),
    ).toEqual({ id: { in: [1] } });
    expect(
      await filterOptions({ req: request(config, { id: 7, collection: 'users' }, []).req }),
    ).toBe(false);
  });

  it('ANDs with the collection’s own access, and lets super users through only when allowed', async () => {
    const mine = { title: { equals: 'public' } };
    const config = await configure(
      [
        users,
        { ...notes, access: { read: () => mine } },
        tenantScoped({ slug: 'secrets', fields: [] }, { superUser: false }),
      ],
      {
        collections: { notes: true },
        isSuperUser: (req) => req.user?.collection === 'users' && req.user.staff === true,
      },
    );

    const member = request(config, { id: 7, collection: 'users' }, editorOf1).req;
    const staff = request(config, { id: 1, collection: 'users', staff: true }).req;

    expect(await access(bySlug(config.collections, 'notes'), 'read')({ req: member })).toEqual({
      and: [mine, { tenant: { in: [1] } }],
    });
    expect(await access(bySlug(config.collections, 'notes'), 'read')({ req: staff })).toEqual(mine);
    expect(await access(bySlug(config.collections, 'secrets'), 'read')({ req: staff })).toBe(false);
  });

  it('gives a user of another auth collection with the same ID nothing, without reading memberships', async () => {
    const config = await configure([users, { slug: 'customers', auth: true, fields: [] }, notes], {
      collections: { notes: true },
    });

    const scoped = bySlug(config.collections, 'notes');
    const { req, find } = request(config, { id: 7, collection: 'customers' }, editorOf1);

    expect(memberID(req)).toBeUndefined();
    expect(await myTenants(req)).toEqual({ all: [], editable: [], admin: [], owner: [] });
    expect(await access(scoped, 'read')({ req })).toBe(false);
    expect(await access(scoped, 'create')({ req, data: { tenant: 1 } })).toBe(false);
    expect(await access(bySlug(config.collections, 'tenants'), 'create')({ req })).toBe(false);
    expect(find).not.toHaveBeenCalled();
  });

  it('keeps FrogBot search safe: no tenants fails closed with 403, never search.filter-unsupported', async () => {
    const config = await configure([users, notes], { collections: { notes: true } });
    const read = access(bySlug(config.collections, 'notes'), 'read');
    const collection = { slug: 'notes', access: { read } } as never;

    const empty = request(config, { id: 7, collection: 'users' }, []).req;
    const search = resolveSearchPredicate({
      collection,
      index,
      req: empty,
      overrideAccess: false,
      draft: false,
    });

    await expect(search).rejects.toThrow();
    await expect(search).rejects.not.toMatchObject({ code: 'search.filter-unsupported' });
    await expect(inTenants('tenant', { role: 'admin' })({ req: empty })).resolves.toBe(false);

    const member = request(config, { id: 7, collection: 'users' }, editorOf1).req;

    expect(
      await resolveSearchPredicate({
        collection,
        index,
        req: member,
        overrideAccess: false,
        draft: false,
      }),
    ).toEqual({ and: [{ tenant: { in: [1] } }] });
  });
});

describe('members in the admin', () => {
  const adminOf1 = [{ tenant: 1, role: 'admin', user: 7 }];

  it('opens the invite view to tenant admins, and still refuses a tenant they don’t admin', async () => {
    const config = await configure([users]);
    const create = access(bySlug(config.collections, 'members'), 'create');
    const admin = request(config, { id: 7, collection: 'users' }, adminOf1).req;
    const viewer = request(config, { id: 7, collection: 'users' }, [
      { tenant: 1, role: 'viewer', user: 7 },
    ]).req;

    expect(await create({ req: admin, data: {} })).toBe(true);
    expect(await create({ req: admin, data: { tenant: 1 } })).toBe(true);
    expect(await create({ req: admin, data: { tenant: 2 } })).toBe(false);
    expect(await create({ req: viewer, data: {} })).toBe(false);
    expect(
      await create({ req: request(config, { id: 7, collection: 'users' }).req, data: {} }),
    ).toBe(false);
  });

  it('shows a tenant admin the user of a row from the form state, which passes the row as data', async () => {
    const config = await configure([users]);
    const members = bySlug(config.collections, 'members');
    const read = fieldOf(members, 'user').access?.read as Access;
    const row = { tenant: 1, user: 3, role: 'viewer' };

    expect(
      await read({ req: request(config, { id: 7, collection: 'users' }, adminOf1).req, data: row }),
    ).toBe(true);
    expect(
      await read({ req: request(config, { id: 7, collection: 'users' }, adminOf1).req, doc: row }),
    ).toBe(true);
    expect(
      await read({
        req: request(config, { id: 7, collection: 'users' }, [
          { tenant: 1, role: 'editor', user: 7 },
        ]).req,
        data: row,
      }),
    ).toBe(false);
    expect(
      await read({ req: request(config, { id: 3, collection: 'users' }, []).req, data: row }),
    ).toBe(true);
  });

  it('locks the Owner row’s role, which changes only by a handover', async () => {
    const config = await configure([users]);
    const update = fieldOf(bySlug(config.collections, 'members'), 'role').access?.update as Access;

    expect(update({ doc: { role: 'owner' } })).toBe(false);
    expect(update({ data: { role: 'owner' } })).toBe(false);
    expect(update({ doc: { role: 'viewer' } })).toBe(true);
  });
});

describe('requestTenant', () => {
  it('may be async, is read once per request and limits the membership query', async () => {
    const requestTenant = vi.fn(() => Promise.resolve(2));
    const config = await configure([users, notes], { requestTenant, collections: { notes: true } });
    const { req, find } = request(config, { id: 7, collection: 'users' }, [
      { tenant: 2, role: 'admin', user: 7 },
    ]);

    expect(await limitedTenant(req)).toBe('2');
    expect((await myTenants(req)).admin).toEqual([2]);
    expect(await myTenants(req)).toBe(await myTenants(req));
    expect(requestTenant).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user: { equals: 7 }, tenant: { equals: '2' } } }),
    );
    expect(await access(bySlug(config.collections, 'tenants'), 'create')({ req })).toBe(false);
  });
});

describe('team memory', () => {
  const adapter = (scopes?: MemoryAdapter['scopes']) =>
    ({
      save: vi.fn(),
      search: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      update: vi.fn(),
      forget: vi.fn(),
      scopes,
    }) as unknown as MemoryAdapter;

  it('scopes team memory to a tenant the user is a member of, and to nothing without one', async () => {
    const config = await configure(
      [users],
      { requestTenant: (req) => req.user?.only as number },
      { memory: adapter() },
    );

    const team = config.memory?.scopes?.team;
    const rows = [{ tenant: 1, role: 'viewer', user: 7 }];

    expect(team).toBeTypeOf('function');
    expect(
      await team?.({ req: request(config, { id: 7, collection: 'users', only: 1 }, rows).req }),
    ).toBe('1');
    expect(
      await team?.({ req: request(config, { id: 7, collection: 'users', only: 5 }, []).req }),
    ).toBeUndefined();
    expect(
      await team?.({
        req: request(config, { id: 7, collection: 'users' }, rows).req,
        chat: { tenant: 1 },
      }),
    ).toBe('1');
    expect(
      await team?.({
        req: request(config, { id: 7, collection: 'users' }, rows).req,
        chat: { tenant: 3 },
      }),
    ).toBeUndefined();
    expect(
      await team?.({ req: request(config, { id: 7, collection: 'users' }, rows).req }),
    ).toBeUndefined();
  });

  it('keeps an app’s own team scope, and can be turned off', async () => {
    const own = () => 'mine';

    expect(
      (await configure([users], {}, { memory: adapter({ team: own }) })).memory?.scopes?.team,
    ).toBe(own);
    expect(
      (await configure([users], { memory: false }, { memory: adapter() })).memory?.scopes?.team,
    ).toBeUndefined();
    expect((await configure([users])).memory).toBeUndefined();
  });
});

describe('invites at sign-in', () => {
  const signIn = async (verify: boolean, user: Record<string, unknown>, options: Options = {}) => {
    const config = await configure([{ ...users, auth: verify ? { verify: true } : true }], options);
    const hook = config.collections[0].hooks?.afterLogin?.[0] as unknown as Access;
    const update = vi.fn(() => Promise.resolve({ docs: [] }));
    const req = { context: {}, frogbot: { config, update, count: vi.fn(), create: vi.fn() } };
    await hook({ user, req });

    return update;
  };

  it('claims by email only once a verifying auth collection has verified it', async () => {
    expect(await signIn(true, { id: 1, email: 'a@x.co', _verified: false })).not.toHaveBeenCalled();
    expect(await signIn(true, { id: 1, email: 'A@x.co', _verified: true })).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: { equals: 'a@x.co' }, user: { exists: false } } }),
    );
    expect(await signIn(false, { id: 1, email: 'a@x.co' })).toHaveBeenCalled();
    expect(await signIn(false, { id: 1, email: '' })).not.toHaveBeenCalled();
    expect(
      await signIn(false, { id: 1, email: 'a@x.co' }, { claimInvites: () => false }),
    ).not.toHaveBeenCalled();
  });
});

describe('with plugin-roles', () => {
  const rolesFirst = (plugins: Plugin[]) =>
    [...plugins].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const build = async (plugins: Plugin[]) => {
    let config = {
      secret: 'test',
      db: {} as never,
      collections: [
        users,
        {
          slug: 'posts',
          access: { read: allow({ role: 'editor', own: 'author' }) },
          fields: [{ name: 'author', type: 'relationship', relationTo: 'users' }],
        },
      ],
    } as unknown as FrogBotConfig;

    for (const plugin of plugins) config = await plugin(config);

    return config;
  };

  it('ANDs tenant scope with an allow() clause plugin-roles has already bound', async () => {
    const plugins = rolesFirst([
      tenancyPlugin({ collections: { posts: true } }),
      rolesPlugin({ roles: ['editor'] }),
    ]);

    expect(plugins.map(({ slug }) => slug)).toEqual(['plugin-roles', 'plugin-tenancy']);

    const config = await build(plugins);
    const { req } = request(config, { id: 7, collection: 'users', roles: ['editor'] }, [
      { tenant: 1, role: 'viewer', user: 7 },
    ]);

    expect(await access(bySlug(config.collections, 'posts'), 'read')({ req })).toEqual({
      and: [{ author: { equals: 7 } }, { tenant: { in: [1] } }],
    });
  });
});
