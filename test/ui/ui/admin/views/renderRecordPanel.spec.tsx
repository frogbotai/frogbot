import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  docID: undefined as unknown,
  hasSavePermission: true,
  initialState: {} as Record<string, unknown>,
}));

vi.mock('@payloadcms/ui/views/Document/handleServerFunction', () => {
  const DocumentInfoProvider = ({
    children,
  }: {
    children: ReactNode;
    initialState: Record<string, unknown>;
  }) => children;

  return {
    renderDocumentHandler: ({ docID }: { docID: unknown }) => {
      mocks.docID = docID;

      return Promise.resolve({
        data: { id: 1 },
        Document: (
          <DocumentInfoProvider initialState={mocks.initialState}>{null}</DocumentInfoProvider>
        ),
      });
    },
  };
});

vi.mock('@payloadcms/ui/utilities/getDocumentPermissions', () => ({
  getDocumentPermissions: () => Promise.resolve({ hasSavePermission: mocks.hasSavePermission }),
}));

const { renderRecordPanelHandler, sameCollectionJoins } =
  await import('../../../../../packages/ui/src/admin/views/panel/renderRecordPanel.js');

const { PanelJoinField } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelJoinField.client.js');

const tasks = {
  slug: 'tasks',
  fields: [
    { name: 'title', type: 'text' },
    { name: 'subtasks', type: 'join', collection: 'tasks', on: 'parent' },
    { name: 'notes', type: 'join', collection: 'notes', on: 'task' },
    {
      name: 'blockers',
      type: 'join',
      collection: 'tasks',
      on: 'blocks',
      admin: { components: { Field: '/components/Blockers#Blockers' } },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Plan',
          fields: [
            {
              type: 'row',
              fields: [{ name: 'steps', type: 'join', collection: 'tasks', on: 'step' }],
            },
          ],
        },
        {
          name: 'meta',
          fields: [
            {
              name: 'links',
              type: 'group',
              fields: [{ name: 'related', type: 'join', collection: 'tasks', on: 'related' }],
            },
          ],
        },
      ],
    },
  ],
};

type State = Record<string, { customComponents: Record<string, unknown>; value?: unknown }>;

describe('sameCollectionJoins', () => {
  it('lists joins to the panel’s own collection that set no Field, with their paths', () => {
    expect(sameCollectionJoins(tasks as never)).toEqual([
      'subtasks',
      'steps',
      'meta.links.related',
    ]);
  });
});

describe('renderRecordPanelHandler', () => {
  it('checks admin access before rendering a custom panel', async () => {
    const findByID = vi.fn(() => Promise.resolve({ id: 1, secret: true }));
    const req = {
      i18n: {},
      payload: {
        collections: {
          custom: {
            config: { custom: { frogbot: { panel: { Component: 'x#Y' } } }, slug: 'custom' },
          },
          customers: { config: { access: { admin: () => false }, slug: 'customers' } },
        },
        config: { admin: { user: 'users' } },
        findByID,
      },
      user: { collection: 'customers', id: 3 },
    };

    const outcome = await renderRecordPanelHandler({
      collectionSlug: 'custom',
      id: 1,
      importMap: {},
      permissions: {},
      req,
    } as never).then(
      (value) => value,
      (error: unknown) => ({ error }),
    );

    expect(outcome).toHaveProperty('error');
    expect(findByID).not.toHaveBeenCalled();
  });

  it('reads the record once for a custom panel, and hands it over as `doc`', async () => {
    const doc = { id: 1, title: 'Launch plan' };
    const findByID = vi.fn(() => Promise.resolve(doc));

    const result = await renderRecordPanelHandler({
      collectionSlug: 'custom',
      id: '1',
      importMap: { 'x#Y': () => null },
      permissions: {},
      req: {
        i18n: {},
        payload: {
          collections: {
            custom: {
              config: { custom: { frogbot: { panel: { Component: 'x#Y' } } }, slug: 'custom' },
            },
            users: { config: { access: { admin: () => true }, slug: 'users' } },
          },
          config: { admin: { user: 'users' } },
          findByID,
        },
        user: { collection: 'users', id: 3 },
      },
    } as never);

    const { data, Panel } = result as { data: unknown; Panel: ReactElement<{ doc: unknown }> };

    expect(data).toBe(doc);
    expect(Panel.props.doc).toBe(doc);
    expect(findByID).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'in the trash',
      { trash: true },
      { deletedAt: '2026-12-01T00:00:00.000Z', id: 4 },
      { notFound: true, trashed: true },
    ],
    ['gone', { trash: true }, null, { notFound: true }],
    ['hidden but not in the trash', { trash: true }, { id: 4 }, { notFound: true }],
    ['gone from a collection without trash', {}, { id: 4 }, { notFound: true }],
  ])('reports a record %s', async (_, collection, inTrash, expected) => {
    const findByID = vi.fn(({ trash }: { trash: boolean }) =>
      Promise.resolve(trash ? inTrash : null),
    );

    const req = {
      i18n: {},
      payload: {
        collections: { tasks: { config: { ...collection, slug: 'tasks' } } },
        config: { admin: { user: 'users' } },
        findByID,
      },
      user: { collection: 'users', id: 3 },
    };

    const result = await renderRecordPanelHandler({
      collectionSlug: 'tasks',
      id: 4,
      importMap: {},
      permissions: {},
      req,
    } as never);

    expect(result).toEqual(expected);
  });

  it('lets a failed lookup throw, so the panel shows a load error instead of the trash', async () => {
    const req = {
      i18n: {},
      payload: {
        collections: { tasks: { config: { slug: 'tasks', trash: true } } },
        config: { admin: { user: 'users' } },
        findByID: () => Promise.reject(new Error('database is locked')),
      },
      user: { collection: 'users', id: 3 },
    };

    await expect(
      renderRecordPanelHandler({
        collectionSlug: 'tasks',
        id: 4,
        importMap: {},
        permissions: {},
        req,
      } as never),
    ).rejects.toThrow('database is locked');
  });

  it('renders same-collection joins as a panel section through the form state, with the record’s own id', async () => {
    const custom = <span />;

    mocks.initialState = {
      blockers: { customComponents: { Field: custom } },
      notes: { value: { docs: [] } },
      subtasks: { customComponents: { Label: 'Subtasks' }, value: { docs: [] } },
      title: { value: 'Ship it' },
    };

    const req = {
      i18n: {},
      payload: {
        collections: { tasks: { config: tasks } },
        config: { admin: { user: 'users' } },
        findByID: () => Promise.resolve({ id: 1 }),
      },
      user: { collection: 'users', id: 3 },
    };

    const result = await renderRecordPanelHandler({
      collectionSlug: 'tasks',
      id: '1',
      importMap: {},
      permissions: {},
      req,
    } as never);

    const Panel = (result as { Panel: ReactElement<{ initialState: State }> }).Panel;

    expect(isValidElement(Panel)).toBe(true);

    const state = Panel.props.initialState;
    const field = state.subtasks.customComponents.Field as ReactElement<{ path: string }>;

    expect(mocks.docID).toBe(1);
    expect(field.type).toBe(PanelJoinField);
    expect(field.props.path).toBe('subtasks');
    expect(state.subtasks.customComponents.Label).toBe('Subtasks');
    expect(state.subtasks.value).toEqual({ docs: [] });
    expect(state.notes.customComponents).toBeUndefined();
    expect(state.blockers.customComponents.Field).toBe(custom);
    expect(state.title).toEqual({ value: 'Ship it' });
    expect(mocks.initialState.subtasks).toEqual({
      customComponents: { Label: 'Subtasks' },
      value: { docs: [] },
    });
  });

  it('leaves unsaved edits to the chat panel’s own guard when the panel is embedded in it', async () => {
    mocks.initialState = {};

    const req = {
      i18n: {},
      payload: {
        collections: { tasks: { config: tasks } },
        config: { admin: { user: 'users' } },
        findByID: () => Promise.resolve({ id: 1 }),
      },
      user: { collection: 'users', id: 3 },
    };

    const render = async (embedded?: boolean) => {
      const result = await renderRecordPanelHandler({
        collectionSlug: 'tasks',
        embedded,
        id: '1',
        importMap: {},
        permissions: {},
        req,
      } as never);

      return (result as { Panel: ReactElement<{ disableLeaveWithoutSaving?: boolean }> }).Panel
        .props.disableLeaveWithoutSaving;
    };

    expect(await render(true)).toBe(true);
    expect(await render()).toBeUndefined();
  });

  it('hands the header the collection’s PublishButton only when the collection has drafts', async () => {
    mocks.initialState = {};

    function Review({ doc }: { doc?: { id: number } }) {
      return <span>In review {doc?.id}</span>;
    }

    const publish = async (versions?: unknown) => {
      const config = {
        ...tasks,
        admin: { components: { edit: { PublishButton: '/components/Review#Review' } } },
        versions,
      };

      const req = {
        i18n: {},
        payload: {
          collections: { tasks: { config } },
          config: { admin: { user: 'users' } },
          findByID: () => Promise.resolve({ id: 1 }),
        },
        user: { collection: 'users', id: 3 },
      };

      const result = await renderRecordPanelHandler({
        collectionSlug: 'tasks',
        id: '1',
        importMap: { '/components/Review#Review': Review },
        permissions: {},
        req,
      } as never);

      const { BeforeFields } = (result as { Panel: ReactElement<{ BeforeFields: ReactElement }> })
        .Panel.props;

      const children = (BeforeFields.props as { children: ReactElement[] }).children;
      const header = children.find(
        (child) => isValidElement(child) && (child.props as { children?: unknown }).children,
      ) as ReactElement<{ children: ReactElement<{ publish?: ReactNode }> }>;

      return header.props.children.props.publish;
    };

    const node = (await publish({ drafts: true })) as ReactElement<{ doc?: { id: number } }>;

    expect(isValidElement(node)).toBe(true);
    expect(node.props.doc).toEqual({ id: 1 });
    expect(await publish()).toBeNull();
  });

  it('leaves the PublishButton unrendered for a user who can’t save the record', async () => {
    mocks.initialState = {};
    mocks.hasSavePermission = false;
    let rendered = false;

    function Review() {
      rendered = true;

      return <span>In review</span>;
    }

    const config = {
      ...tasks,
      admin: { components: { edit: { PublishButton: '/components/Review#Review' } } },
      versions: { drafts: true },
    };

    const result = await renderRecordPanelHandler({
      collectionSlug: 'tasks',
      id: '1',
      importMap: { '/components/Review#Review': Review },
      permissions: {},
      req: {
        i18n: {},
        payload: {
          collections: { tasks: { config } },
          config: { admin: { user: 'users' } },
          findByID: () => Promise.resolve({ id: 1 }),
        },
        user: { collection: 'users', id: 3 },
      },
    } as never);

    mocks.hasSavePermission = true;

    const { BeforeFields } = (result as { Panel: ReactElement<{ BeforeFields: ReactElement }> })
      .Panel.props;

    const children = (BeforeFields.props as { children: ReactElement[] }).children;
    const header = children.find(
      (child) => isValidElement(child) && (child.props as { children?: unknown }).children,
    ) as ReactElement<{ children: ReactElement<{ publish?: ReactNode }> }>;

    expect(header.props.children.props.publish ?? null).toBeNull();
    expect(rendered).toBe(false);
  });
});
