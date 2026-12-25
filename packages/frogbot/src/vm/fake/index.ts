import { frogbotError } from '../../errors/catalog.js';
import { requireCredentialPorts, requireEnforceable } from '../machine.js';
import type {
  VMAccess,
  VMAdapter,
  VMBinding,
  VMCapabilities,
  VMCredentials,
  VMLabels,
  VMMachineSpec,
  VMState,
} from '../types.js';
import { fakeExec, type FakeVMHandler, loseOutput } from './exec.js';
import { copyDisk, createDisk, type FakeDisk, fakeFiles, whenRunning } from './files.js';
import { settle } from './settle.js';

const CWD = '/workspace';

/** What a command in a fake VM sees in place of a credential the host keeps out of the VM. */
export function fakeVMPlaceholder(name: string): string {
  return `frogbot-placeholder-${name}`;
}

type Machine = {
  name: string;
  labels: VMLabels;
  spec: VMMachineSpec;
  state: VMState;
  branchable: boolean;
  credentials: VMCredentials | null;
  disk: FakeDisk;
  exec: ReturnType<typeof fakeExec>;
};

/** Hooks `testVMAdapter` uses to cause what a real host does on its own. */
export type TestVMSimulate = {
  /** The next `create` makes the machine, then fails as if its answer was lost. */
  dropCreateAnswer?: () => void;
  /** The host restarts: running machines stop and every credential value is forgotten. */
  restartHost?: () => void;
  /** The credential values the host holds for a machine, or `null` when it holds none. */
  credentials?: (binding: VMBinding) => VMCredentials | null;
  /** The host drops an exec session's unread output. */
  loseOutput?: (args: { binding: VMBinding; execId: string }) => void;
  /** How many machines the host has. */
  machines?: () => number;
};

export type FakeVMSimulate = Required<TestVMSimulate> & {
  /** What a machine is made of now, or `null` when it is gone. */
  machine: (binding: VMBinding) => VMMachineSpec | null;
};

export type FakeVMAdapterOptions = {
  name?: string;
  access?: VMAccess;
  /** Turns capabilities off, to test what happens without them. */
  capabilities?: Partial<VMCapabilities>;
  /** Leaves out `lookup`, so core repeats `create` after a lost answer instead. */
  lookup?: false;
  /** Runs commands instead of the built-ins (`echo`, `cat`, `pwd`, `printenv`, `sleep`, `exit`, `true`, `false`). */
  handler?: FakeVMHandler;
};

/** A VM adapter that keeps machines and files in memory. It never runs anything on the host. */
export function fakeVMAdapter(
  options: FakeVMAdapterOptions = {},
): VMAdapter & { simulate: FakeVMSimulate } {
  const machines = new Map<string, Machine>();
  let dropNext = false;

  function machineOf(binding: VMBinding): Machine {
    const machine = machines.get(String(binding.machine));

    if (!machine) {
      throw frogbotError('vm.not-found', `The fake machine '${String(binding.machine)}' is gone.`);
    }

    return machine;
  }

  function runningOf(binding: VMBinding): Machine {
    const machine = machineOf(binding);

    if (machine.state !== 'running') {
      throw frogbotError('vm.not-running', 'The fake machine is not running.');
    }

    return machine;
  }

  function make(name: string, labels: VMLabels, spec: VMMachineSpec, disk: FakeDisk): Machine {
    const machine: Machine = {
      name,
      labels,
      spec,
      state: 'stopped',
      branchable: false,
      credentials: null,
      disk,
      exec: fakeExec({
        cwd: spec.workdir ?? CWD,
        disk,
        env: () => envOf(machine),
        ...(options.handler ? { handler: options.handler } : {}),
        requireRunning: () => void runningOf({ machine: name }),
      }),
    };

    machines.set(name, machine);

    return machine;
  }

  const capabilities: VMCapabilities = {
    pause: 'memory',
    branch: true,
    pty: true,
    ports: true,
    watch: true,
    credentials: 'host',
    network: { methods: true, paths: true, gitPushRefs: true },
    ...options.capabilities,
  };

  const adapterName = options.name ?? 'fake';

  function envOf(machine: Machine): Record<string, string> {
    const credentials = Object.keys(machine.spec.credentials ?? {}).map((name) => {
      const value =
        capabilities.credentials === 'host' ? fakeVMPlaceholder(name) : machine.credentials?.[name];

      return [name, value ?? ''] as const;
    });

    return { ...machine.spec.env, ...Object.fromEntries(credentials) };
  }

  return {
    name: adapterName,
    capabilities,
    ...(options.access ? { access: options.access } : {}),
    create({ labels, machine, vmId }) {
      return settle(() => {
        requireCredentialPorts({ name: adapterName, capabilities }, machine);
        requireEnforceable({ name: adapterName, capabilities }, machine.network);

        const name = `fake-${vmId}`;

        if (!machines.has(name)) make(name, labels, machine, createDisk(machine.workdir ?? CWD));

        if (dropNext) {
          dropNext = false;

          throw new Error('[fakeVM] the create answer was lost');
        }

        return { binding: { machine: name } };
      });
    },
    ...(options.lookup === false
      ? {}
      : {
          lookup({ labels }: { labels: VMLabels }) {
            return settle(() => {
              const found = [...machines.values()].find((machine) =>
                Object.entries(labels).every(([key, value]) => machine.labels[key] === value),
              );

              return found ? { binding: { machine: found.name } } : null;
            });
          },
        }),
    inspect({ binding }) {
      return settle(() => {
        const machine = machines.get(String(binding.machine));

        return machine
          ? { state: machine.state }
          : { state: 'lost', reason: 'The machine is gone.' };
      });
    },
    start({ binding, branchable, credentials, network }) {
      return settle(() => {
        const machine = machineOf(binding);

        if (network !== undefined) {
          requireEnforceable({ name: adapterName, capabilities }, network);

          if (machine.state === 'running') {
            throw frogbotError('vm.running', 'Stop the fake machine to change its network.');
          }

          machine.spec = { ...machine.spec, network };
        }

        machine.credentials = { ...credentials };
        machine.branchable = branchable === true;
        machine.state = 'running';
      });
    },
    stop({ binding }) {
      return settle(() => {
        machineOf(binding).state = 'stopped';
      });
    },
    destroy({ binding }) {
      return settle(() => {
        if (binding) machines.delete(String(binding.machine));
      });
    },
    pause({ binding }) {
      return settle(() => {
        runningOf(binding).state = 'paused';
      });
    },
    resume({ binding, credentials }) {
      return settle(() => {
        const machine = machineOf(binding);

        if (machine.state === 'stopped') {
          throw frogbotError('vm.not-running', 'The fake machine is stopped, not paused.');
        }

        machine.credentials = { ...credentials };
        machine.state = 'running';
      });
    },
    branch({ labels, source, vmId }) {
      return settle(() => {
        const parent = runningOf(source.binding);

        if (!parent.branchable) {
          throw new Error('[fakeVM] start the machine with `branchable: true`');
        }

        const copy = make(`fake-${vmId}`, labels, parent.spec, copyDisk(parent.disk));

        return { binding: { machine: copy.name } };
      });
    },
    connect({ binding }) {
      return settle(() => {
        const machine = machineOf(binding);
        const { sessions: _sessions, ...exec } = machine.exec;
        const cwd = machine.spec.workdir ?? CWD;

        return {
          cwd,
          exec,
          files: whenRunning(fakeFiles(machine.disk, cwd), () => void runningOf(binding)),
          endpoint: ({ port, protocol }) =>
            Promise.resolve({ url: `${protocol}://${machine.name}.fake.invalid:${port}` }),
          close: () => Promise.resolve(),
        };
      });
    },
    simulate: {
      dropCreateAnswer() {
        dropNext = true;
      },
      restartHost() {
        for (const machine of machines.values()) {
          machine.credentials = null;

          if (machine.state === 'running' || machine.state === 'paused') machine.state = 'stopped';
        }
      },
      credentials(binding) {
        return machines.get(String(binding.machine))?.credentials ?? null;
      },
      machine(binding) {
        return machines.get(String(binding.machine))?.spec ?? null;
      },
      loseOutput({ binding, execId }) {
        loseOutput(machineOf(binding).exec.sessions, execId);
      },
      machines() {
        return machines.size;
      },
    },
  };
}
