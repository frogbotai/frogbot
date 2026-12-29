import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  RecordComments,
  type RecordCommentsProps,
} from '../../../packages/plugins/plugin-comments/src/rsc/RecordComments.js';

function UserPhoto({ size, user }: { size?: number; user?: { name?: string } }) {
  return <img alt={user?.name} data-size={size} />;
}

const author = { id: 7, email: 'sam@example.com', name: 'Sam Lee' };

const frogbot = {
  collections: { users: { config: { admin: { useAsTitle: 'name' } } } },
  config: {
    custom: {
      'plugin-comments': {
        bodies: { deals: 'body_0' },
        commentsSlug: 'comments',
        userSlug: 'users',
      },
    },
  },
  find: () =>
    Promise.resolve({
      docs: [
        {
          id: 1,
          author,
          body: null,
          createdAt: '2026-11-15T12:00:00.000Z',
          updatedAt: '2026-11-15T12:00:00.000Z',
        },
      ],
    }),
  findByID: () => Promise.resolve({ id: 3, createdAt: '2026-11-01T00:00:00.000Z' }),
} as unknown as RecordCommentsProps['req']['frogbot'];

const payload = {
  config: { admin: { avatar: { Component: '/components/UserPhoto#UserPhoto' } } },
  importMap: {
    '/components/UserPhoto#default': UserPhoto,
    '/components/UserPhoto#UserPhoto': UserPhoto,
  },
};

describe('RecordComments', () => {
  it('renders a custom admin.avatar component for each author and the viewer', async () => {
    const node = await RecordComments({
      collection: 'deals',
      id: 3,
      req: { frogbot, payload, user: { id: 9, name: 'Ana Ruiz' } },
    });

    expect(isValidElement(node)).toBe(true);

    const { avatars, gravatar } = (
      node as ReactElement<{ avatars?: Record<string, unknown>; gravatar?: boolean }>
    ).props;

    expect(gravatar).toBe(false);
    expect(Object.keys(avatars ?? {}).sort()).toEqual(['7', '9']);
    expect(renderToStaticMarkup(<>{avatars?.['7']}</>)).toBe('<img alt="Sam Lee" data-size="24"/>');
  });

  it.each([
    '/components/UserPhoto',
    { path: '/components/UserPhoto' },
    { exportName: 'UserPhoto', path: '/components/UserPhoto' },
    { path: '/components/UserPhoto#UserPhoto' },
  ])(
    'finds the avatar component given as %j, the way Payload keys its import map',
    async (Component) => {
      const node = await RecordComments({
        collection: 'deals',
        id: 3,
        req: {
          frogbot,
          payload: { ...payload, config: { admin: { avatar: { Component } } } },
          user: { id: 9, name: 'Ana Ruiz' },
        },
      });

      const { avatars } = (node as ReactElement<{ avatars?: Record<string, unknown> }>).props;

      expect(renderToStaticMarkup(<>{avatars?.['7']}</>)).toBe(
        '<img alt="Sam Lee" data-size="24"/>',
      );
    },
  );

  it('falls back to initials before the app has loaded its import map', async () => {
    const node = await RecordComments({
      collection: 'deals',
      id: 3,
      req: {
        frogbot,
        payload: { config: payload.config },
        user: { id: 9, name: 'Ana Ruiz' },
      },
    });

    const { avatars } = (node as ReactElement<{ avatars?: Record<string, unknown> }>).props;

    expect(avatars?.['7'] ?? null).toBeNull();
  });
});
