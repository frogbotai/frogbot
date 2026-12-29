import type { DocID } from '../collections/config/types.js';
import type { FrogBot } from '../frogbot.js';
import type { FrogBotRequest } from '../types/request.js';

/** Where a VM is in its life. `provisioning` is saved before the adapter's `create` runs. */
export type VMState = 'provisioning' | 'running' | 'paused' | 'stopped' | 'failed' | 'lost';

/** What an adapter needs to find its machine again. Core stores it as JSON and never reads it. */
export type VMBinding = Record<string, unknown>;

/** A document a VM belongs to, such as the chat or project it was made for. */
export type VMContextRef = { collection: string; id: DocID };

/** Labels core asks the adapter to put on a machine, so `lookup` can find it after a lost `create` answer. */
export type VMLabels = Record<string, string>;

/** How big a machine is. The adapter fills in what is left out. */
export type VMSize = { cpus?: number; memoryMb?: number; diskGb?: number };

/** Which HTTP methods a host rule allows. `get-post` adds `POST`, which `git fetch` needs. */
export type VMHostMethods = 'get' | 'get-post' | 'all';

/**
 * A host a machine may reach: a name or `*.example.com`, alone or with limits. Each limit needs the adapter's
 * `capabilities.network` to enforce it, or `create` and `start` throw `vm.unsupported`.
 */
export type VMHostRule =
  | string
  | {
      host: string;
      /** Defaults to `all`. */
      methods?: VMHostMethods;
      /** Path prefixes it may reach, such as `/repos/acme/`. */
      paths?: string[];
      /** A git host: `pushRefs` lists the refs a push may update, such as `refs/heads/agent/*`. */
      git?: { pushRefs: string[] };
    };

/** What a machine may reach: the public internet, nothing, or only these hosts. */
export type VMNetwork = 'none' | 'open' | VMHostRule[];

/** A secret env var a machine expects. Its value is sent on each `start` and never stored. */
export type VMCredentialDeclaration = {
  /** The only hosts that may receive the value: names, or `*.example.com`. The machine may always reach them. */
  hosts: string[];
  /** Allows the real value inside the VM, on an adapter that can't keep it out. */
  inVm?: boolean;
};

/** What a machine is made of, in FrogBot's names. The adapter turns it into its backend's own request. */
export type VMMachine = {
  /** An OCI image, such as `node:22`. */
  image?: string;
  size?: VMSize;
  /** Plain env vars. They are stored with the VM, so a secret belongs in `credentials`. */
  env?: Record<string, string>;
  /** What it may reach besides its credentials' hosts. Defaults to `none`. */
  network?: VMNetwork;
  /** Where commands start. */
  workdir?: string;
  /** Secret env vars by name. */
  credentials?: Record<string, VMCredentialDeclaration>;
};

/** The machine an adapter is asked for. Core has worked out `network`, with the credentials' hosts in it. */
export type VMMachineSpec = VMMachine & { network: VMNetwork };

/** Credential values by name. Core passes them through on every `start` and `resume` and never stores them. */
export type VMCredentials = Record<string, string>;

/** A saved VM. */
export type VM = {
  id: string;
  /** The person who created it, or `null` when it was created without a user. */
  owner: { collection: string; id: string } | null;
  contextRefs: { collection: string; id: string }[];
  /** The environment it starts from (#903). Core stores it and never reads it. */
  environment: string | null;
  /** What its machine was made with. */
  machine: VMMachine;
  /** The VM it was copied from by `branch`. A copy whose machine was never made is `failed`, never a fresh machine. */
  branchOf: string | null;
  binding: VMBinding | null;
  state: VMState;
  stateReason: string | null;
  createdAt: string;
  updatedAt: string;
};

/** What a driver can do beyond the required calls. Calling for a missing one throws `vm.unsupported` first. */
export type VMCapabilities = {
  /** `memory` keeps the running processes; `disk` keeps only the files. */
  pause: false | 'memory' | 'disk';
  branch: boolean;
  /** Exec sessions with a terminal (`tty`) and `resize`. */
  pty: boolean;
  /** `driver.endpoint`. */
  ports: boolean;
  /** `driver.files.watch`. */
  watch: boolean;
  /** `host` keeps credential values outside the VM; `env` puts them in it as plain env vars. */
  credentials: 'env' | 'host';
  /** The host rule limits it enforces, and the only ports it sends credentials to (any port when left out). */
  network: { methods: boolean; paths: boolean; gitPushRefs: boolean; credentialPorts?: number[] };
};

/** What a VM access function receives. */
export type VMAccessArgs = { req: FrogBotRequest; vm: VM };

/** Who besides the owner may use a VM when access is checked. Without a function, only the owner may. */
export type VMAccess = {
  /** `get`, `find`, `inspect`, file reads and exec output. */
  read?: (args: VMAccessArgs) => boolean | Promise<boolean>;
  /** Everything else, including `exec.start`, `endpoint` and `branch`. */
  write?: (args: VMAccessArgs) => boolean | Promise<boolean>;
};

/** The machine a lifecycle call acts on. */
export type VMRef = { vmId: string; binding: VMBinding; signal?: AbortSignal };

/** The command an exec session runs: a shell string, or argv that is passed through without a shell. */
export type VMCommand = string | string[];

export type VMExecStartArgs = {
  /** Chosen by the caller. A repeated `start` with the same id joins the session instead of running it again. */
  execId: string;
  command: VMCommand;
  cwd?: string;
  env?: Record<string, string>;
  /** Kills the command after this long; its exit then has `reason: 'timeout'`. */
  timeoutMs?: number;
  /** Keeps stdin open for `write`. */
  stdin?: boolean;
  /** Runs it in a terminal. Needs the `pty` capability. */
  tty?: { cols: number; rows: number };
};

/** One piece of output. `offset` counts bytes of the session's output, both streams together. */
export type VMExecChunk = { offset: number; stream: 'stdout' | 'stderr'; data: Uint8Array };

export type VMExecExit = { code: number; reason?: 'error' | 'killed' | 'timeout' };

export type VMExecRead = {
  chunks: VMExecChunk[];
  /** Pass it as the next `after`. */
  next: number;
  /** Output the host dropped before it was read. */
  lost?: { from: number; to: number };
  /** Set once the command has ended and every chunk before it was returned. */
  exit?: VMExecExit;
};

/** Exec sessions: output is kept by offset, so a dropped connection loses nothing a re-read can't return. */
export type VMExec = {
  start: (args: VMExecStartArgs) => Promise<void>;
  /** Output after `after`. The same `after` returns the same bytes. Waits up to `waitMs` for new output. */
  read: (args: {
    execId: string;
    after: number;
    waitMs?: number;
    signal?: AbortSignal;
  }) => Promise<VMExecRead>;
  /** Sends stdin. `seq` starts at 0; a repeated `seq` is ignored, so a retried write is safe. */
  write: (args: { execId: string; seq: number; data: Uint8Array; eof?: boolean }) => Promise<void>;
  resize: (args: { execId: string; cols: number; rows: number }) => Promise<void>;
  kill: (args: { execId: string }) => Promise<void>;
  list: () => Promise<{ execId: string; running: boolean; tty: boolean }[]>;
};

export type VMFileType = 'directory' | 'file' | 'symlink';

export type VMFileStat = {
  type: VMFileType;
  size: number;
  mtimeMs: number;
  /** A symlink's target. */
  target?: string;
};

export type VMDirEntry = VMFileStat & { name: string };

/**
 * Files in the VM. Paths are absolute, or relative to `cwd`. Errors are `vm.not-found`, `vm.not-a-directory`,
 * `vm.is-a-directory`, `vm.not-running` for a machine that is stopped or paused, and, for a write whose `ifHash`
 * doesn't match, `vm.conflict`.
 */
export type VMFiles = {
  /** `null` when nothing is at the path. */
  stat: (args: { path: string }) => Promise<VMFileStat | null>;
  list: (args: { path: string }) => Promise<VMDirEntry[]>;
  read: (args: {
    path: string;
    range?: { offset: number; length: number };
    signal?: AbortSignal;
  }) => Promise<{ stat: VMFileStat; body: ReadableStream<Uint8Array> }>;
  /**
   * Writes the whole file and returns the SHA-256 hex of what it wrote. With `ifHash`, writes only when the file
   * exists and its SHA-256 hex matches.
   */
  write: (args: {
    path: string;
    body: Uint8Array | ReadableStream<Uint8Array>;
    ifHash?: string;
    mode?: number;
  }) => Promise<{ hash: string }>;
  /** Removes a file, or a directory and everything in it. */
  remove: (args: { path: string }) => Promise<void>;
  /**
   * Moves to exactly `to`, replacing a file or symlink there. A directory at `to` throws `vm.is-a-directory`, a
   * directory moved onto a file throws `vm.not-a-directory`, and one moved into itself throws `vm.invalid`.
   */
  move: (args: { from: string; to: string }) => Promise<void>;
  /** Makes a directory and any missing parents. */
  mkdir: (args: { path: string }) => Promise<void>;
  /** Changes under `path` until `signal` aborts. Needs the `watch` capability. */
  watch?: (args: {
    path: string;
    signal: AbortSignal;
  }) => AsyncIterable<{ path: string; type: 'remove' | 'write' }>;
};

/** A connection to one running machine, returned by `connect`. Core caches one per VM. */
export type VMDriver = {
  /** The working directory relative paths start from. */
  cwd: string;
  exec: VMExec;
  files: VMFiles;
  /** A URL the server can reach a port in the VM on, never one for a browser. Needs the `ports` capability. */
  endpoint?: (args: {
    port: number;
    protocol: 'http' | 'ws';
  }) => Promise<{ url: string; headers?: Record<string, string> }>;
  close: () => Promise<void>;
};

/**
 * A VM backend, such as `smolvmAdapter()`. Core checks access before any call. Without `lookup`, `create` must be
 * safe to repeat for the same `vmId`: core repeats it after a lost answer.
 */
export type VMAdapter = {
  name: string;
  capabilities: VMCapabilities;
  access?: VMAccess;
  /** Called once at startup, to open clients. */
  init?: (args: { frogbot: FrogBot }) => Promise<void> | void;
  /**
   * The machine for `frogbot.vm.create({ environment })`, as a plugin that wraps the adapter defines it. Throws
   * `vm.invalid` for a name it doesn't know. A named environment requires a resolver that returns a machine.
   */
  machineFor?: (args: {
    environment: string;
    req: FrogBotRequest;
  }) => VMMachine | Promise<VMMachine>;
  create: (args: {
    vmId: string;
    labels: VMLabels;
    machine: VMMachineSpec;
    signal?: AbortSignal;
  }) => Promise<{ binding: VMBinding }>;
  /** Finds the machine an earlier `create` made for this VM, or `null`. */
  lookup?: (args: {
    vmId: string;
    labels: VMLabels;
    signal?: AbortSignal;
  }) => Promise<{ binding: VMBinding } | null>;
  /**
   * The machine's state now. Core saves it, so answer `lost` only when the host says the machine doesn't
   * exist. Throw `vm.unreachable` when the host doesn't answer.
   */
  inspect: (args: VMRef) => Promise<{ state: VMState; reason?: string }>;
  /**
   * Boots the machine, or resumes a paused one. `branchable` keeps it ready for `branch`. `network` replaces what the machine may reach; an
   * adapter that can't change it throws `vm.unsupported`, or `vm.running` when the machine must be stopped first.
   * Throw `vm.busy` when the host is still stopping or starting the machine, so the caller knows to try again.
   */
  start: (
    args: VMRef & {
      branchable?: boolean;
      credentials: VMCredentials;
      network?: VMNetwork;
      /** Saved machine, including credential hosts. On a plain retry, restore its network before booting. */
      machine?: VMMachineSpec;
    },
  ) => Promise<void>;
  /** Stops the machine, also when it is paused. */
  stop: (args: VMRef) => Promise<void>;
  /** Succeeds when the binding is `null` or the machine is already gone. */
  destroy: (args: {
    vmId: string;
    binding: VMBinding | null;
    signal?: AbortSignal;
  }) => Promise<void>;
  pause?: (args: VMRef) => Promise<void>;
  /**
   * Thaws a paused machine. When its memory is lost, leave it stopped with its files and throw `vm.not-running`, so the
   * caller starts it.
   */
  resume?: (args: VMRef & { credentials: VMCredentials }) => Promise<void>;
  /** A copy-on-write copy of `source`, made as a new machine for `vmId`. */
  branch?: (args: {
    source: VMRef;
    vmId: string;
    labels: VMLabels;
    signal?: AbortSignal;
  }) => Promise<{ binding: VMBinding }>;
  /** `workdir` is the machine's, when it was made with one. The driver's `cwd` must match it. */
  connect: (args: VMRef & { workdir?: string }) => Promise<VMDriver>;
};

/** Who a `frogbot.vm` call runs as. */
export type VMCallArgs = {
  req?: Partial<FrogBotRequest>;
  user?: FrogBotRequest['user'];
  /** Skips `access`. Defaults to `true`, like every Local API operation. */
  overrideAccess?: boolean;
};

/** A call on one VM. */
export type VMTargetArgs = VMCallArgs & { id: string };

/** What deleting a VM would lose: files Git doesn't have as they are now, and commits no remote has. */
export type UnsavedWork = { files: number; commits: number };

/** What `exec.run` yields, ending with one `exit`. */
export type VMExecEvent =
  | { type: 'output'; stream: 'stdout' | 'stderr'; data: Uint8Array }
  | { type: 'lost'; from: number; to: number }
  | ({ type: 'exit' } & VMExecExit);

type OnVM<F> = F extends (args: infer A) => infer R ? (args: VMTargetArgs & A) => R : never;

/** `frogbot.vm`. Every call checks access first when `overrideAccess` is `false`. */
export type FrogBotVM = {
  /** Makes a VM and its machine, from an `environment` or an inline `machine`. The caller becomes its owner. */
  create: (
    args: VMCallArgs & {
      environment?: string;
      machine?: VMMachine;
      contextRefs?: VMContextRef[];
    },
  ) => Promise<VM>;
  get: (args: VMTargetArgs) => Promise<VM>;
  /** VMs the caller may read, newest first. */
  find: (
    args: VMCallArgs & { contextRef?: VMContextRef; limit?: number; page?: number },
  ) => Promise<{ docs: VM[]; hasNextPage: boolean }>;
  /** Asks the adapter for the machine's state and saves it. */
  inspect: (args: VMTargetArgs) => Promise<VM>;
  /** Boots the machine. `network` replaces the machine's from this start on, such as after a setup script. */
  start: (
    args: VMTargetArgs & {
      branchable?: boolean;
      credentials?: VMCredentials;
      network?: VMNetwork;
    },
  ) => Promise<VM>;
  stop: (args: VMTargetArgs) => Promise<VM>;
  pause: (args: VMTargetArgs) => Promise<VM>;
  resume: (args: VMTargetArgs & { credentials?: VMCredentials }) => Promise<VM>;
  /** A copy of the VM as a new one. The caller becomes its owner. */
  branch: (args: VMTargetArgs & { contextRefs?: VMContextRef[] }) => Promise<VM>;
  /** Destroys the machine and deletes the record. */
  delete: (args: VMTargetArgs) => Promise<void>;
  exec: { [K in keyof VMExec]: OnVM<VMExec[K]> } & {
    /** Starts a command and yields its output until it exits. Aborting `signal` kills it. */
    run: (
      args: VMTargetArgs &
        Omit<VMExecStartArgs, 'execId'> & { execId?: string; signal?: AbortSignal },
    ) => AsyncIterable<VMExecEvent>;
  };
  files: { [K in keyof Required<VMFiles>]: OnVM<Required<VMFiles>[K]> };
  endpoint: OnVM<NonNullable<VMDriver['endpoint']>>;
};
