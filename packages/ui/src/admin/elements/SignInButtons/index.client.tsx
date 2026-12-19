'use client';

import { Button } from '@payloadcms/ui';
import type { ReactNode } from 'react';

const baseClass = 'oauth-login-buttons';

export type SignInButtonsClientProps = {
  /** One button per method; `label` is the button's whole text and `icon` is drawn before it. */
  methods: { slug: string; label: string; icon?: ReactNode }[];
  authorizePath: string;
  returnTo?: string;
  /** The text between the password form and the buttons; without it there is no divider. */
  divider?: string;
  /** Why the last sign-in failed, shown in an alert above the buttons. */
  error?: string;
};

export function SignInButtonsClient({
  methods,
  authorizePath,
  returnTo,
  divider,
  error,
}: SignInButtonsClientProps) {
  if (!methods.length) return null;

  return (
    <div className={baseClass}>
      {divider && (
        <div className={`${baseClass}__separator`}>
          <span className={`${baseClass}__rule`} />
          <span className={`${baseClass}__label`}>{divider}</span>
          <span className={`${baseClass}__rule`} />
        </div>
      )}
      {error && (
        <p className={`${baseClass}__error`} role="alert">
          {error}
        </p>
      )}
      {methods.map((method) => (
        <Button
          buttonStyle="secondary"
          el="anchor"
          icon={method.icon}
          iconPosition="left"
          key={method.slug}
          size="large"
          url={`${authorizePath.replace(/\/+$/, '')}/${encodeURIComponent(method.slug)}${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}
        >
          {method.label}
        </Button>
      ))}
    </div>
  );
}
