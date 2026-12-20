import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { UserAvatar, userInitials } from '../../../../packages/ui/src/components/user-avatar.js';

describe('UserAvatar', () => {
  it('shows initials from the name, else the email', () => {
    expect(userInitials('Colby Gilbert')).toBe('CG');
    expect(userInitials('  ana  ')).toBe('A');
    expect(userInitials('', 'ro@example.com')).toBe('R');
    expect(userInitials(undefined)).toBe('?');
  });

  it('renders initials at the given size when there is no picture', async () => {
    render(<UserAvatar email="sam@example.com" name="Sam Lee" size={20} />);

    const fallback = await screen.findByText('SL');

    const root = fallback.closest<HTMLElement>('.fb-user-avatar');

    expect(root?.style.width).toBe('20px');
    expect(root?.style.height).toBe('20px');
  });

  it('draws the initials as SVG text, the markup avatarInitials.browser.spec.ts measures', () => {
    const { container } = render(<UserAvatar name="Sam Lee" size={24} />);

    expect(container.querySelector('.fb-avatar__fallback')?.innerHTML).toBe(
      '<svg class="fb-user-avatar__initials"><text x="50%" y="50%">SL</text></svg>',
    );
  });
});
