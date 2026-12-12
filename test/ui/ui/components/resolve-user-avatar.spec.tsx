import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { resolveUserAvatar } from '../../../../packages/ui/src/components/resolve-user-avatar.js';
import { UserAvatar } from '../../../../packages/ui/src/components/user-avatar.js';

const ana = { avatarURL: '/api/files/file/ana-400x400.jpg', email: 'ana@example.com', id: 7 };

describe('resolveUserAvatar', () => {
  it('uses the photo, seeded by the id, whatever admin.avatar is', () => {
    expect(resolveUserAvatar({ avatar: 'default', user: ana })).toEqual({
      colorSeed: '7',
      email: 'ana@example.com',
      src: '/api/files/file/ana-400x400.jpg',
    });

    expect(resolveUserAvatar({ avatar: 'gravatar', user: ana }).src).toBe(ana.avatarURL);
  });

  it('asks Gravatar only when admin.avatar is gravatar', () => {
    const user = { email: 'ana@example.com', id: 7 };

    expect(resolveUserAvatar({ avatar: 'gravatar', user }).gravatar).toBe(true);

    for (const avatar of ['default', undefined, { Component: 'x' }]) {
      expect(resolveUserAvatar({ avatar, user })).not.toHaveProperty('gravatar');
    }
  });

  it('leaves out what it lacks, so earlier props stay as fallbacks', () => {
    expect(resolveUserAvatar({ user: { avatarURL: null, email: ' ', id: undefined } })).toEqual({});
  });

  it('draws initials and sends nothing to gravatar.com by default', async () => {
    render(
      <UserAvatar
        {...resolveUserAvatar({ avatar: 'default', user: { email: 'sam@example.com', id: 3 } })}
        name="Sam Lee"
      />,
    );

    expect(await screen.findByText('SL')).toBeTruthy();

    await waitFor(() => expect(document.querySelector('img')).toBeNull());
  });
});
