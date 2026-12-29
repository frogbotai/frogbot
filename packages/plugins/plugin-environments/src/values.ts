import { type FrogBot, frogbotError } from 'frogbot';
import type { PieceInstance } from 'frogbot/pieces';
import type { VM, VMCredentials } from 'frogbot/vm';

import { GIT_CREDENTIAL, machineFor, repoCredential } from './config.js';
import type { Environment, EnvironmentCredentialSource } from './types.js';

function ownerRequest(frogbot: FrogBot, vm: VM) {
  return frogbot.createRequest(vm.owner ? { user: vm.owner } : {});
}

function tokenOf(auth: unknown, name: string, piece: string): string {
  if (typeof auth === 'string' && auth) return auth;

  if (typeof auth === 'object' && auth !== null) {
    const record = auth as Record<string, unknown>;

    if (typeof record.accessToken === 'string' && record.accessToken) return record.accessToken;
  }

  throw frogbotError(
    'vm.invalid',
    `The credential '${name}' comes from '${piece}', whose linked account has no \`accessToken\` to send.`,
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

/**
 * Looks up, fresh, the value of every credential the VM declared when it was made, for the VM's owner. A credential
 * added to the environment later reaches only VMs made after it. Stores none of them.
 */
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
  const declared = vm.machine.credentials ?? {};
  const credentials = environment.credentials ?? {};
  const values: VMCredentials = {};
  const lookUp = (name: string) => valueOf({ frogbot, from: credentials[name].from, name, req });

  for (const [name, current] of Object.entries(machineFor(environment).credentials ?? {})) {
    if (!Object.hasOwn(declared, name)) continue;

    const original = declared[name];
    const hosts = new Set(original.hosts);

    if (
      Boolean(original.inVm) !== Boolean(current.inVm) ||
      hosts.size !== new Set(current.hosts).size ||
      current.hosts.some((host) => !hosts.has(host))
    ) {
      throw frogbotError(
        'vm.invalid',
        `The destinations for credential '${name}' changed. Create a new VM for this environment.`,
      );
    }
  }

  for (const name of Object.keys(credentials)) {
    if (Object.hasOwn(declared, name)) values[name] = await lookUp(name);
  }

  const git = repoCredential(environment);

  if (git && Object.hasOwn(declared, GIT_CREDENTIAL) && Object.hasOwn(values, git)) {
    values[GIT_CREDENTIAL] = Buffer.from(`x-access-token:${values[git]}`).toString('base64');
  }

  return values;
}
