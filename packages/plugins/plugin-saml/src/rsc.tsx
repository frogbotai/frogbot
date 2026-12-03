import { SignInButtonsClient } from '@frogbotai/ui/admin';
import type { ServerProps } from 'payload';
import { getSafeRedirect } from 'payload/shared';

/**
 * The admin login's "Continue with <label>" links, one per SAML instance on the admin's user
 * collection, styled like the OAuth sign-in buttons.
 */
export function SamlSignInButtons({
  payload,
  searchParams,
}: Pick<ServerProps, 'payload' | 'searchParams'>) {
  const { config } = payload;
  const collection = config.collections.find(({ slug }) => slug === config.admin.user);
  const buttons: unknown = collection?.custom?.['plugin-saml'];
  if (!collection?.auth || !Array.isArray(buttons) || !buttons.length) return null;

  return (
    <SignInButtonsClient
      methods={(buttons as { slug: string; label: string }[]).map(({ slug, label }) => ({
        slug,
        piece: slug,
        label,
      }))}
      authorizePath={`${config.routes.api.replace(/\/+$/, '')}/${encodeURIComponent(collection.slug)}/saml`}
      returnTo={getSafeRedirect({
        fallbackTo: config.routes.admin,
        redirectTo: searchParams?.redirect ?? '',
      })}
      showDivider={!collection.auth.disableLocalStrategy}
    />
  );
}
