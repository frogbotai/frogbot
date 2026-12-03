import { SignInButtonsClient } from '@frogbotai/ui/admin';
import { SIGN_IN_FAILURES } from 'frogbot/internal';
import type { ServerProps } from 'payload';
import { getSafeRedirect } from 'payload/shared';

/**
 * The admin login's "Continue with <label>" links, one per SAML instance on the admin's user
 * collection, styled like the OAuth sign-in buttons. When the collection also has OAuth sign-in
 * methods, their buttons show the failure alert, so this one doesn't repeat it.
 */
export function SamlSignInButtons({
  i18n,
  payload,
  searchParams,
}: Pick<ServerProps, 'i18n' | 'payload' | 'searchParams'>) {
  const { config } = payload;
  const collection = config.collections.find(({ slug }) => slug === config.admin.user);
  const buttons: unknown = collection?.custom?.['plugin-saml'];
  if (!collection?.auth || !Array.isArray(buttons) || !buttons.length) return null;

  const t = (key: string, vars?: Record<string, unknown>) =>
    i18n.t(key as Parameters<typeof i18n.t>[0], vars);

  const oauth = collection.custom?.frogbot?.signIn;
  const error = searchParams?.error;
  const showError =
    !(Array.isArray(oauth) && oauth.length) &&
    typeof error === 'string' &&
    Object.hasOwn(SIGN_IN_FAILURES, error);

  return (
    <SignInButtonsClient
      methods={(buttons as { slug: string; label: string }[]).map(({ slug, label }) => ({
        slug,
        piece: slug,
        label: t('frogbot:continueWith', { label }),
      }))}
      authorizePath={`${config.routes.api.replace(/\/+$/, '')}/${encodeURIComponent(collection.slug)}/saml`}
      returnTo={getSafeRedirect({
        fallbackTo: config.routes.admin,
        redirectTo: searchParams?.redirect ?? '',
      })}
      divider={collection.auth.disableLocalStrategy ? undefined : t('frogbot:or')}
      error={showError ? t(SIGN_IN_FAILURES[error as keyof typeof SIGN_IN_FAILURES]) : undefined}
    />
  );
}
