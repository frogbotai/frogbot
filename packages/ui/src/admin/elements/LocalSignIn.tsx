import { localSignInPath } from 'frogbot/internal';
import type { ServerProps } from 'payload';

/**
 * Sits before the login form and sends a browser on this computer to FrogBot's local sign-in when
 * the CLI runs the app, so the person lands signed in. Renders nothing otherwise.
 */
export async function LocalSignIn({
  payload,
  searchParams,
  server,
}: Pick<ServerProps, 'payload' | 'searchParams' | 'server'>) {
  if (!server) return null;

  const path = await localSignInPath({
    payload,
    headers: await server.getHeaders(),
    redirect: searchParams?.redirect,
  });

  if (path) server.redirect(path);

  return null;
}
