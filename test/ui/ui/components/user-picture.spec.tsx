import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { UserAvatar } from '../../../../packages/ui/src/components/user-avatar.js';
import { avatarSelect, userPicture } from '../../../../packages/ui/src/components/user-picture.js';

const ana = { avatarURL: '/api/files/file/ana-400x400.jpg', email: 'ana@example.com', id: 7 };

const kind = { custom: { frogbot: { kind: { type: 'avatar' } } } };

describe('userPicture', () => {
  it('uses the photo, seeded by the id, whatever admin.avatar is', () => {
    expect(userPicture({ avatar: 'default', user: ana })).toEqual({
      colorSeed: '7',
      email: 'ana@example.com',
      src: '/api/files/file/ana-400x400.jpg',
    });

    expect(userPicture({ avatar: 'gravatar', user: ana }).src).toBe(ana.avatarURL);
  });

  it('asks Gravatar only when admin.avatar is gravatar', () => {
    const user = { email: 'ana@example.com', id: 7 };

    expect(userPicture({ avatar: 'gravatar', user }).gravatar).toBe(true);

    for (const avatar of ['default', undefined, { Component: 'x' }]) {
      expect(userPicture({ avatar, user })).not.toHaveProperty('gravatar');
    }
  });

  it('leaves out what it lacks, so earlier props stay as fallbacks', () => {
    expect(userPicture({ user: { avatarURL: null, email: ' ', id: undefined } })).toEqual({});
  });

  it('draws initials and sends nothing to gravatar.com by default', async () => {
    render(
      <UserAvatar
        {...userPicture({ avatar: 'default', user: { email: 'sam@example.com', id: 3 } })}
        name="Sam Lee"
      />,
    );

    expect(await screen.findByText('SL')).toBeTruthy();

    await waitFor(() => expect(document.querySelector('img')).toBeNull());
  });
});

describe('avatarSelect', () => {
  it('selects the avatar field and avatarURL', () => {
    expect(
      avatarSelect([
        { name: 'name', type: 'text' },
        { name: 'photo', type: 'upload', admin: kind },
      ]),
    ).toEqual(['photo', 'avatarURL']);
  });

  it('finds it inside a row or an unnamed tab, not a named group', () => {
    const avatar = { name: 'avatar', type: 'upload', admin: kind };

    expect(avatarSelect([{ type: 'row', fields: [avatar] }])).toEqual(['avatar', 'avatarURL']);
    expect(avatarSelect([{ type: 'tabs', tabs: [{ label: 'A', fields: [avatar] }] }])).toEqual([
      'avatar',
      'avatarURL',
    ]);
    expect(avatarSelect([{ name: 'profile', type: 'group', fields: [avatar] }])).toEqual([]);
  });

  it('selects nothing without one', () => {
    expect(avatarSelect([{ name: 'name', type: 'text' }])).toEqual([]);
    expect(avatarSelect(undefined)).toEqual([]);
  });
});
