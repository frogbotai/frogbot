import type { FrogBotRequest } from 'frogbot';

import {
  FIELDS,
  hasTwoFactor,
  jsonError,
  readUser,
  type TwoFactorContext,
  type TwoFactorUser,
  writeUser,
  WRONG_CODE,
} from './context.js';
import { sendTwoFactorEmail } from './emails.js';
import type { TwoFactorErrorCode } from './errors.js';
import { clearCodeFailures, codeLockSeconds, recordCodeFailure, withCodeLock } from './lock.js';
import { createRecoveryCodes, spendRecoveryCode } from './recovery.js';
import { verifyTOTP } from './totp.js';

export type CodeOutcome<T> =
  | { status: 'ok'; value: T }
  | { status: 'locked'; retryAfter: number }
  | { status: 'wrong' | 'expired' };

/** A refused request: its code, the message a person reads, and the seconds to wait before retrying. */
export type Refusal = {
  code: TwoFactorErrorCode;
  message: string;
  retryAfter?: number;
};

export const LOCKED = 'Too many wrong codes. Try again in 10 minutes.';

export const EXPIRED: Refusal = {
  message: 'This sign-in expired or was already used. Sign in again.',
  code: 'two-factor.expired',
};

export const WRONG: Refusal = { message: WRONG_CODE, code: 'two-factor.wrong-code' };

export const refusalResponse = (req: FrogBotRequest, { message, code, retryAfter }: Refusal) =>
  jsonError(req, code, { detail: message, retryAfter });

/** The refusal for a code that wasn't accepted. */
export function codeRefusal(outcome: Exclude<CodeOutcome<unknown>, { status: 'ok' }>): Refusal {
  if (outcome.status !== 'locked') return outcome.status === 'expired' ? EXPIRED : WRONG;

  return {
    message: LOCKED,
    code: 'two-factor.locked',
    retryAfter: outcome.retryAfter,
  };
}

/**
 * Reads the submitted code from a JSON or form body: a string, or a whole number of up to six
 * digits, as a client that parsed the code as a number sends it. Anything else is refused before
 * it can count as a wrong code.
 */
export function readCode(
  body: Record<string, unknown> | null,
): { code: string; refused?: never } | { code?: never; refused: Refusal } {
  if (!body) {
    return {
      refused: {
        message: 'Send JSON or a URL-encoded form body, e.g. {"code":"123456"}.',
        code: 'two-factor.body-unreadable',
      },
    };
  }

  const { code } = body;

  if (typeof code === 'string' && code.trim()) return { code: code.trim() };
  if (typeof code === 'number' && Number.isInteger(code) && code >= 0 && code < 1_000_000) {
    return { code: String(code).padStart(6, '0') };
  }

  return {
    refused: {
      message: 'Send the code as a string in `code`, e.g. {"code":"123456"}.',
      code: 'two-factor.code-missing',
    },
  };
}

async function matchStoredCode({
  req,
  user,
  code,
}: {
  req: FrogBotRequest;
  user: TwoFactorUser;
  code: string;
}): Promise<{ data: Record<string, unknown>; recovery: boolean } | null> {
  if (!hasTwoFactor(user) || !user.twoFactorSecret) return null;

  const secret = await req.frogbot.config.connections.encryption.decrypt(user.twoFactorSecret);
  const step = verifyTOTP({ secret, code, lastStep: user.twoFactorLastStep });
  if (step !== null) return { data: { [FIELDS.lastStep]: step }, recovery: false };

  const remaining = spendRecoveryCode({ code, hashes: user.twoFactorRecovery ?? [] });

  return remaining ? { data: { [FIELDS.recovery]: remaining }, recovery: true } : null;
}

/**
 * Checks a code against the user's stored factor inside the user's code lock. Five wrong codes in
 * ten minutes lock code entry, and a right one clears the count. `guard` runs first under the
 * lock; `fn` gets the field writes that use the code and must save them.
 */
export async function withStoredCode<T>({
  req,
  ctx,
  userId,
  code,
  guard,
  fn,
}: {
  req: FrogBotRequest;
  ctx: TwoFactorContext;
  userId: string | number;
  code: string;
  guard?: () => Promise<boolean>;
  fn: (args: { user: TwoFactorUser; data: Record<string, unknown> }) => Promise<T>;
}): Promise<CodeOutcome<T>> {
  const { slug } = ctx;

  return withCodeLock({
    req,
    slug,
    id: userId,
    fn: async (): Promise<CodeOutcome<T>> => {
      if (guard && !(await guard())) return { status: 'expired' };
      const retryAfter = await codeLockSeconds(req, slug, userId);
      if (retryAfter > 0) return { status: 'locked', retryAfter };

      const user = await readUser(req, slug, userId);
      const match = user && (await matchStoredCode({ req, user, code }));

      if (!user || !match) {
        await recordCodeFailure(req, slug, userId);

        return { status: 'wrong' };
      }

      await clearCodeFailures(req, slug, userId);

      const value = await fn({ user, data: match.data });

      if (match.recovery) await sendTwoFactorEmail({ req, ctx, event: 'recoveryCodeUsed', user });

      return { status: 'ok', value };
    },
  });
}

/**
 * Turns two-factor sign-in on when `code` proves the authenticator holds `secret` (still
 * encrypted). Returns the recovery codes, or `null` for a wrong code. Call it inside the user's
 * code lock.
 */
export async function enableTwoFactor({
  req,
  slug,
  id,
  secret,
  code,
  sessions,
  keep,
}: {
  req: FrogBotRequest;
  slug: string;
  id: string | number;
  secret: string;
  code: string;
  sessions: 'all' | 'others';
  keep?: string;
}): Promise<string[] | null> {
  const step = verifyTOTP({
    secret: await req.frogbot.config.connections.encryption.decrypt(secret),
    code,
  });

  if (step === null) return null;

  const { codes, hashes } = createRecoveryCodes();

  await writeUser({
    req,
    slug,
    id,
    data: {
      [FIELDS.enabled]: true,
      [FIELDS.secret]: secret,
      [FIELDS.recovery]: hashes,
      [FIELDS.lastStep]: step,
    },
    sessions,
    keep,
  });

  return codes;
}
