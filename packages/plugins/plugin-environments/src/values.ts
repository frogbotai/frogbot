import { type FrogBot, frogbotError } from 'frogbot';
import type { PieceInstance } from 'frogbot/pieces';
import type { VM, VMCredentials } from 'frogbot/vm';

import { GIT_CREDENTIAL, repoCredential } from './config.js';
import type { Environment, EnvironmentCredentialSource } from './types.js';

function ownerRequest(frogbot: FrogBot, vm: VM) {
  return frogbot.createRequest(vm.owner ? { user: vm.owner } : {});
}

function tokenOf(auth: unknown, name: string, piece: string): string {
  if (typeof auth === 'string' && auth) return auth;

  if (typeof auth === 'object' && auth !== null) {
    const record = auth as Record<string, unknown>;

    if (typeof record.accessToken === 'string' && record.accessToken) return record.accessToken;

    const strings = Object.values(record).filter(
      (value): value is string => typeof value === 'string' && value !== '',
    );

    if (strings.length === 1) return strings[0];
  }

  throw frogbotError(
    'vm.invalid',
    `The credential '${name}' comes from '${piece}', whose linked account has no single token to send.`,
  );
}

async function valueOf({
  frogbot,
  from,
  name,
  req,
}: {
  frogbot: FrogBot;
  from: EnvironmentCredentialSource;
  name: string;
  req: () => ReturnType<FrogBot['createRequest']>;
}): Promise<string> {
  if ('env' in from && typeof from.env === 'string') {
    const value = process.env[from.env];

    if (!value) {
      throw frogbotError(
        'vm.invalid',
        `The credential '${name}' reads the server env var '${from.env}', which isn't set.`,
      );
    }

    return value;
  }

  const { as, piece } = 'as' in from ? from : { as: undefined, piece: from as PieceInstance };
  const auth = await frogbot.connections.resolve({
    piece,
    req: await req(),
    ...(as === undefined ? {} : { as }),
  });

  return tokenOf(auth, name, piece.piece);
}

/** Looks up every credential value of the environment for the VM's owner, fresh, and stores none of them. */
export async function lookUpValues({
  environment,
  frogbot,
  vm,
}: {
  environment: Environment;
  frogbot: FrogBot;
  vm: VM;
}): Promise<VMCredentials> {
  let request: ReturnType<FrogBot['createRequest']> | undefined;
  const req = () => (request ??= ownerRequest(frogbot, vm));
  const values: VMCredentials = {};

  for (const [name, { from }] of Object.entries(environment.credentials ?? {})) {
    values[name] = await valueOf({ frogbot, from, name, req });
  }

  const git = repoCredential(environment);

  if (git) values[GIT_CREDENTIAL] = Buffer.from(`x-access-token:${values[git]}`).toString('base64');

  return values;
}
