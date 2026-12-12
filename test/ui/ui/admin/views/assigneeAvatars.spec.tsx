import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

const users = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { avatar: 'default', user: 'users' } },
    getEntityConfig: () => users.config,
  }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/cards/blocks/CardContext.client.js', () => ({
  useCardContext: () => ({
    collectionConfig: { fields: [{ name: 'owner', relationTo: 'users', type: 'relationship' }] },
    userSlug: 'users',
  }),
}));

vi.mock('../../../../../packages/ui/src/components/tooltip.js', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock('../../../../../packages/ui/src/components/user-avatar.js', () => ({
  UserAvatar: ({ src }: { src?: string }) => <i data-src={src ?? ''} />,
}));

const { AssigneeAvatars } =
  await import('../../../../../packages/ui/src/admin/views/cards/blocks/AssigneeAvatars.client');

function cardSrc(owner: Record<string, unknown>): null | string {
  const { container } = render(<AssigneeAvatars field="owner" row={{ id: 'a', owner }} />);

  return container.querySelector('[data-src]')?.getAttribute('data-src') ?? null;
}

const ada = { id: 7, name: 'Ada', thumbnailURL: '/api/users/file/ada-300.jpg', url: '/ada.jpg' };

describe('AssigneeAvatars', () => {
  it("draws the user's own upload when the users collection is an upload collection", () => {
    users.config = { admin: { useAsTitle: 'name' }, upload: {} };

    expect(cardSrc(ada)).toBe('/api/users/file/ada-300.jpg');
    expect(cardSrc({ ...ada, thumbnailURL: null })).toBe('/ada.jpg');
  });

  it('prefers the avatarField photo over the upload', () => {
    users.config = { admin: { useAsTitle: 'name' }, upload: {} };

    expect(cardSrc({ ...ada, avatarURL: '/api/files/file/ada-photo.jpg' })).toBe(
      '/api/files/file/ada-photo.jpg',
    );
  });

  it('ignores url fields when the users collection is not an upload collection', () => {
    users.config = { admin: { useAsTitle: 'name' } };

    expect(cardSrc(ada)).toBe('');
  });
});
