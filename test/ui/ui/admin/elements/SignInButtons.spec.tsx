import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SignInButtonsClient } from '../../../../../packages/ui/src/admin/elements/SignInButtons/index.client.js';
import { SignInButtons } from '../../../../../packages/ui/src/admin/elements/SignInButtons/index.js';

vi.mock('@payloadcms/ui', () => ({
  Button: ({
    el,
    url,
    icon,
    children,
  }: {
    el: string;
    url: string;
    icon?: ReactNode;
    children: ReactNode;
  }) =>
    el === 'anchor' ? (
      <a href={url}>
        {icon}
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
}));

vi.mock('@payloadcms/ui/elements/RenderServerComponent', () => ({
  RenderServerComponent: ({
    Component,
    importMap,
    clientProps,
  }: {
    Component: string;
    importMap: Record<string, (props: object) => ReactNode>;
    clientProps: object;
  }) => importMap[Component]?.(clientProps),
}));

const methods = [{ slug: 'work', piece: 'google', label: 'Google' }];
const messages: Record<string, string> = {
  'frogbot:continueWith': 'Continue with {{label}}',
  'frogbot:or': 'or',
  'frogbot:signInSignUpClosed': "This app doesn't let new people sign up. Ask an admin to add you.",
};

const i18n = {
  t: (key: string, vars: Record<string, string> = {}) =>
    (messages[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? ''),
};

const props = (disableLocalStrategy = false, searchParams: Record<string, unknown> = {}) => ({
  i18n,
  payload: {
    importMap: {
      './src/components/AcmeMark#AcmeMark': ({ size }: { size: number }) => (
        <svg data-testid="acme-mark" width={size} />
      ),
    },
    config: {
      admin: { user: 'staff' },
      routes: { api: '/rest/v1', admin: '/control' },
      collections: [
        {
          slug: 'customers',
          auth: {},
          custom: { frogbot: { signIn: [{ slug: 'customer', piece: 'github', label: 'GitHub' }] } },
        },
        {
          slug: 'staff',
          auth: { disableLocalStrategy },
          custom: {
            frogbot: {
              signIn: methods.map((method) => ({
                ...method,
                oauth: { clientSecret: 'private-secret' },
              })),
            },
          },
        },
      ],
    },
  },
  searchParams: { redirect: '/control/settings', ...searchParams },
});

describe('admin sign-in buttons', () => {
  it('renders only the admin collection methods using configured paths and safe metadata', () => {
    const view = SignInButtons(props() as never)!;

    expect(view.props.methods).toEqual([{ ...methods[0], label: 'Continue with Google' }]);
    expect(JSON.stringify(view.props)).not.toContain('private-secret');

    render(view);

    expect(screen.getByRole('link', { name: 'Continue with Google' }).getAttribute('href')).toBe(
      '/rest/v1/staff/sign-in/work?returnTo=%2Fcontrol%2Fsettings',
    );
    expect(screen.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    expect(screen.getByText('or')).toBeTruthy();
  });

  it('hides the password divider when the local strategy is disabled', () => {
    render(SignInButtons(props(true) as never));

    expect(screen.queryByText('or')).toBeNull();
  });

  it('renders nothing when the admin collection has no configured methods', () => {
    const input = props();
    input.payload.config.admin.user = 'password-users';

    expect(SignInButtons(input as never)).toBeNull();

    const { container } = render(
      <SignInButtonsClient methods={[]} authorizePath="/api/users/sign-in" />,
    );

    expect(container.innerHTML).toBe('');
  });

  it('shows the translated message for a known sign-in failure code', () => {
    render(SignInButtons(props(false, { error: 'sign_up_closed' }) as never));

    expect(screen.getByRole('alert').textContent).toBe(
      "This app doesn't let new people sign up. Ask an admin to add you.",
    );
  });

  it('shows the message when the local strategy is disabled', () => {
    render(SignInButtons(props(true, { error: 'sign_up_closed' }) as never));

    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it.each([
    ['an unknown code', 'nope'],
    ['a script', '<script>alert(1)</script>'],
    ['an inherited key', 'constructor'],
    ['a repeated code', ['sign_up_closed', 'expired']],
    ['no code', undefined],
  ])('shows nothing for %s', (_, error) => {
    const view = SignInButtons(props(false, { error }) as never)!;
    const { container } = render(view);

    expect(view.props.error).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.innerHTML).not.toContain('script');
  });

  it.each([
    ['the sunburst for Okta', { piece: 'okta', icon: 'brand-okta' }, 'svg.lucide-brand-okta-icon'],
    [
      'a built-in name in place of the default',
      { piece: 'okta', icon: 'key-round' },
      'svg.lucide-key-round-icon',
    ],
    [
      'a component path through the import map',
      { piece: 'oidc', icon: './src/components/AcmeMark#AcmeMark' },
      '[data-testid="acme-mark"]',
    ],
  ])('draws %s at 16px', (_, method, selector) => {
    const input = props();

    input.payload.config.collections[1].custom.frogbot.signIn = [
      { slug: 'sso', label: 'SSO', oauth: { clientSecret: 'private-secret' }, ...method },
    ];

    const { container } = render(SignInButtons(input as never));

    const icon = container.querySelector(`a ${selector}`);

    expect(icon).not.toBeNull();
    expect(icon!.getAttribute('width')).toBe('16');
  });

  it('draws no icon for a method without one, whatever its piece', () => {
    const input = props();

    input.payload.config.collections[1].custom.frogbot.signIn = [
      { slug: 'okta', piece: 'okta', label: 'Okta', oauth: { clientSecret: 'private-secret' } },
    ];

    const { container } = render(SignInButtons(input as never));

    expect(container.querySelector('a svg')).toBeNull();
  });

  it('falls back to the configured admin prefix for an unsafe redirect', () => {
    const input = props();
    input.searchParams.redirect = '//evil.example';
    const view = SignInButtons(input as never)!;

    expect(view.props.returnTo).toBe('/control');
  });
});
