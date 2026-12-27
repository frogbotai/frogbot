import { createHmac, timingSafeEqual } from 'node:crypto';

const HOUR = 60 * 60 * 1000;

type Preview = { vmId: string; port: number; expires: number };

const sign = (secret: string, body: string) =>
  createHmac('sha256', secret).update(`preview:${body}`).digest('base64url');

/**
 * The preview runs in a sandboxed frame, which sends no session cookie. So its URL carries a signed pass for one port of
 * one VM instead, good for an hour.
 */
export function previewToken(
  secret: string,
  { port, vmId }: Omit<Preview, 'expires'>,
): string {
  const body = Buffer.from(
    JSON.stringify({ vmId, port, expires: Date.now() + HOUR }),
  ).toString('base64url');

  return `${body}.${sign(secret, body)}`;
}

export function readPreviewToken(
  secret: string,
  token: string,
): Preview | undefined {
  const [body = '', signature = ''] = token.split('.');
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(signature);

  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return undefined;
  }

  const preview = JSON.parse(
    Buffer.from(body, 'base64url').toString(),
  ) as Preview;

  return preview.expires > Date.now() ? preview : undefined;
}
