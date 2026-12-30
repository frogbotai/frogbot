import type { CollectionOverrides, FrogBotRequest } from 'frogbot';
import type { PieceInstance } from 'frogbot/pieces';
import type { VMNetwork, VMSize } from 'frogbot/vm';

/** A server env var to read a credential's value from, made by `env('NAME')`. */
export type EnvironmentEnvSource = { env: string };

/**
 * Where a credential's value comes from, looked up fresh on every start and resume and stored nowhere: a piece (the
 * VM owner's own linked account), `{ piece, as }` (an app account), `env('NAME')` or a server-side lookup.
 */
export type EnvironmentCredentialSource =
  | PieceInstance
  | { piece: PieceInstance; as: string }
  | EnvironmentEnvSource
  | { resolve: (args: { req: FrogBotRequest }) => string | Promise<string> };

/** A secret env var of the VM, keyed by its name. */
export type EnvironmentCredential = {
  from: EnvironmentCredentialSource;
  /** The only hosts that may receive the value. They join the agent's network. */
  hosts: string[];
  /** Allows the real value inside the VM, on an adapter that can't keep it out. */
  inVm?: boolean;
};

/** A checkout in a child directory of the VM's working directory. */
export type Repository = {
  url: string;
  branch?: string;
  /** A unique folder name. Defaults to the repository's name without its .git suffix. */
  directory?: string;
};

/** A machine a VM starts from. */
export type Environment = {
  /** What `frogbot.vm.create({ environment })` and an agent's `environment` name. */
  name: string;
  /** An OCI image, such as `node:22`. */
  image?: string;
  size?: VMSize;
  /** Plain env vars, stored with each VM. A secret belongs in `credentials`. */
  env?: Record<string, string>;
  /** Where commands start, and where `repo` is cloned. */
  workdir?: string;
  credentials?: Record<string, EnvironmentCredential>;
  network?: {
    /** What the clone and `setup` script may reach. Defaults to `'open'`. */
    setup?: VMNetwork;
    /** What the VM may reach afterwards. Defaults to `trustedHosts`. */
    agent?: VMNetwork;
  };
  scripts?: {
    /** Runs once per VM, after the clone, under `network.setup`. */
    setup?: string;
    /** Runs on every cold start, never on a resume. */
    start?: string;
  };
  /** Cloned into separate folders under `workdir` before setup. Use this or `repo`. */
  repositories?: Repository[];
  /** Cloned into `workdir` on the first start, over HTTPS. */
  repo?: {
    url: string;
    branch?: string;
    /** Who commits made in the VM are by. Defaults to `FrogBot <noreply@frogbot.ai>`. */
    author?: { name: string; email: string };
  };
};

export type EnvironmentsPluginOptions = {
  /** Optional fixed definitions checked at startup. */
  environments?: Environment[];
  /** Allow signed-in people to create, edit and select their own versioned VM environments. */
  saved?: boolean;
  /** Overrides for the internal collection when saved environments are enabled. */
  savedOverrides?: Omit<CollectionOverrides, 'slug'>;
};
