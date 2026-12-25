import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    config: { admin: { avatar: 'default', user: 'users' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'name' } }),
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
  it('draws the avatarField photo', () => {
    expect(cardSrc({ ...ada, avatarURL: '/api/files/file/ada-photo.jpg' })).toBe(
      '/api/files/file/ada-photo.jpg',
    );
  });

  it('ignores url fields', () => {
    expect(cardSrc(ada)).toBe('');
  });
});
