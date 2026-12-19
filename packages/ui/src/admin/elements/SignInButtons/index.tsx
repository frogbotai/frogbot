import { SIGN_IN_FAILURES } from 'frogbot/internal';
import type { ServerProps } from 'payload';
import { getSafeRedirect } from 'payload/shared';

import { renderNavIcon } from '../Nav/renderNavIcon.js';
import { SignInButtonsClient } from './index.client.js';

type SignInMethod = { slug: string; label: string; icon?: string };

export function SignInButtons({
  i18n,
  payload,
  searchParams,
}: Pick<ServerProps, 'i18n' | 'payload' | 'searchParams'>) {
  const { config } = payload;
  const collection = config.collections.find(({ slug }) => slug === config.admin.user);
  const methods = collection?.custom?.frogbot?.signIn as SignInMethod[] | undefined;
  if (!collection?.auth || !Array.isArray(methods) || !methods.length) return null;

  const t = (key: string, vars?: Record<string, unknown>) =>
    i18n.t(key as Parameters<typeof i18n.t>[0], vars);

  const error = searchParams?.error;

  return (
    <SignInButtonsClient
      methods={methods.map(({ slug, label, icon }) => ({
        slug,
        label: t('frogbot:continueWith', { label }),
        icon: renderNavIcon({
          icon,
          importMap: payload.importMap,
          serverProps: { i18n, payload },
          size: 16,
        }),
      }))}
      authorizePath={`${config.routes.api.replace(/\/+$/, '')}/${encodeURIComponent(collection.slug)}/sign-in`}
      returnTo={getSafeRedirect({
        fallbackTo: config.routes.admin,
        redirectTo: searchParams?.redirect ?? '',
      })}
      divider={collection.auth.disableLocalStrategy ? undefined : t('frogbot:or')}
      error={
        typeof error === 'string' && Object.hasOwn(SIGN_IN_FAILURES, error)
          ? t(SIGN_IN_FAILURES[error as keyof typeof SIGN_IN_FAILURES])
          : undefined
      }
    />
  );
}
