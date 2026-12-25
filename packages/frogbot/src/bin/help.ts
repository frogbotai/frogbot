import { ownArgs } from './json.js';

/** The groups `frogbot --help` lists, in order. Plugin commands come after `Generate`, under their own group. */
export const coreGroups = ['Run', 'Ship', 'Database', 'Generate'] as const;

/** The group listed last, for commands that work on FrogBot itself. */
export const contributingGroup = 'Contributing';

/** The group a plugin command without its own `group` is listed under. */
export const pluginGroup = 'Plugins';

type Group = (typeof coreGroups)[number] | typeof contributingGroup;

/** A built-in command as `frogbot --help` lists it: its group, one line, and its usage without `frogbot`. */
export type CommandDoc = {
  group: Group;
  summary: string;
  usage: string;
  /** What `--help` prints under the usage line. `deploy` has none: its targets come from the config. */
  help?: string;
};

/** The flags every deploy target takes. */
export const deployFlags = '[--dry-run] [--json] [--no-interactive] [--env-file <path>]';

const jobsRunHelp = `
options:
  --cron <expression>   tick schedule (default: "* * * * *", every minute)
  --limit <number>      nonnegative integer batch size (default: 10; 0 runs no jobs)
  --queue <name>        queue to process and schedule (default: default)
  --all-queues         process and schedule all queues; excludes --queue
  --handle-schedules   enqueue scheduled jobs before running each batch (default: off)
  --json               one result object on stdout when the worker stops
  --help, -h           show this help

The first tick runs at the next cron match, in the process's local timezone.
Overlapping ticks are skipped. Tick failures drain and exit 1.
SIGINT/SIGTERM stop new work, drain the active batch and heartbeat, then exit 0.
Scheduler-only: frogbot jobs:run --handle-schedules --all-queues --limit 0`;

const migrateHelp = `
commands:
  migrate                  apply pending migrations
  migrate:create [name]    generate a new migration from the schema
  migrate:down             roll back the last batch of migrations
  migrate:fresh            drop all tables, then apply every migration
  migrate:refresh          roll back every migration, then apply them all again
  migrate:reset            roll back every migration
  migrate:status           show applied and pending migrations

options:
  --name <name>            name for the generated migration (migrate:create)
  --file <path>            use a pre-defined migration file (migrate:create)
  --yes                    answer yes instead of asking: apply over dev-mode changes, drop tables, create an empty migration (migrate, migrate:create, migrate:fresh)
  --force-accept-warning   the same as --yes
  --skip-empty             skip empty migrations (migrate:create)
  --json                   one result object on stdout
  --help, -h               show this help

Without a terminal, a command that would ask stops with exit code 2 unless --yes is passed.`;

const migrateDoc = (name: string, summary: string, flags = ''): CommandDoc => ({
  group: 'Database',
  summary,
  usage: `${name}${flags} [--json]`,
  help: migrateHelp,
});

/** One entry per built-in command, in the order `frogbot --help` lists them within a group. */
export const commandDocs: Record<string, CommandDoc> = {
  dev: {
    group: 'Run',
    summary: 'Start the Next.js dev server, after writing the admin import map',
    usage: 'dev [next dev options]',
    help: 'Generates the admin import map, then starts the Next.js development server. `npx next dev --help` lists its options.',
  },
  start: {
    group: 'Run',
    summary: 'Start the Next.js production server',
    usage: 'start [next start options]',
    help: 'Warns when the admin import map is stale, then starts the Next.js production server. `npx next start --help` lists its options.',
  },
  up: {
    group: 'Run',
    summary: 'Run the app in the background, rebuilding on each edit',
    usage: 'up [--port <n|auto>] [--dev] [--autostart] [--json]',
    help: 'Runs the app in the background, rebuilding and swapping in each edit.\n  --port <n|auto>  the port to serve on, remembered for later runs; auto picks a free one\n  --dev            run next dev with hot reload instead of production builds\n  --autostart      macOS only: also start the app at login\n  --json           one result object on stdout',
  },
  down: {
    group: 'Run',
    summary: 'Stop the app that `up` started',
    usage: 'down [folder] [--json]',
    help: 'Stops the app that `up` started in folder, the current one by default.\n  --json  one result object on stdout',
  },
  status: {
    group: 'Run',
    summary: 'List every app `up` started on this computer',
    usage: 'status [--json]',
    help: 'Lists every app `up` started on this computer.\n  --json  one result object on stdout, with an `apps` array',
  },
  run: {
    group: 'Run',
    summary: "Run a script with the app's environment and config",
    usage: 'run <file> [args...]',
    help: "Runs a TypeScript or JavaScript file with your app's environment and config alias; args go to the file.",
  },
  'jobs:run': {
    group: 'Run',
    summary: 'Run a jobs worker without Next.js',
    usage:
      'jobs:run [--cron <expression>] [--limit <n>] [--queue <name>] [--all-queues] [--handle-schedules] [--json]',
    help: jobsRunHelp,
  },
  'channels:run': {
    group: 'Run',
    summary: 'Hold chat-channel gateway connections in their own process',
    usage: 'channels:run',
    help: "Holds chat-channel gateway connections, such as Discord's, in their own process.",
  },
  check: {
    group: 'Ship',
    summary: 'Check the config without a server or database',
    usage: 'check [--json]',
    help: 'Loads your config as the running app does, with no server or database, and lists every problem it finds.\n  --json  one result object on stdout',
  },
  deploy: {
    group: 'Ship',
    summary: 'Check the app, then deploy it to Dojo or a Docker image',
    usage: `deploy [target] ${deployFlags} [target flags]`,
  },
  migrate: migrateDoc('migrate', 'Apply pending migrations', ' [--yes|--force-accept-warning]'),
  'migrate:create': migrateDoc(
    'migrate:create',
    'Write a migration from the schema',
    ' [name] [--name <name>] [--file <path>] [--skip-empty] [--yes|--force-accept-warning]',
  ),
  'migrate:status': migrateDoc('migrate:status', 'Show applied and pending migrations'),
  'migrate:down': migrateDoc('migrate:down', 'Roll back the last batch of migrations'),
  'migrate:refresh': migrateDoc(
    'migrate:refresh',
    'Roll back every migration, then apply them all again',
  ),
  'migrate:reset': migrateDoc('migrate:reset', 'Roll back every migration'),
  'migrate:fresh': migrateDoc(
    'migrate:fresh',
    'Drop all tables, then apply every migration',
    ' [--yes|--force-accept-warning]',
  ),
  users: {
    group: 'Database',
    summary: 'Create the first login, or reset a lost password',
    usage:
      'users create|reset-password <email> [--collection <slug>] [--set <field>=<value>]... [--yes] [--json]',
    help: "create makes the first login when the auth collection is empty; reset-password gives an existing login a new password and signs out its sessions (with auth.useSessions off, existing tokens stay valid until they expire). Each prints the random password once.\n  --collection <slug>    the auth collection, when the app has more than one\n  --set <field>=<value>  create only: a value for another required field\n  --yes                  confirm writing to a database that isn't a local SQLite file\n  --json                 one result object on stdout, with the password",
  },
  'generate:types': {
    group: 'Generate',
    summary: 'Write frogbot-types.ts from the config',
    usage: 'generate:types [--json]',
    help: 'Writes `frogbot-types.ts` from your config.\n  --json  one result object on stdout',
  },
  'generate:importmap': {
    group: 'Generate',
    summary: 'Write the admin import map',
    usage: 'generate:importmap [--json]',
    help: 'Writes the admin import map for the custom components your config references.\n  --json  one result object on stdout',
  },
  'generate:piece-types': {
    group: 'Contributing',
    summary: "Write a piece's action and trigger types",
    usage: 'generate:piece-types <module> --export <factory> --output <file> [--check] [--json]',
    help: "Writes the TypeScript types for a piece's actions and triggers.\n  --check  fail instead of writing when the file is out of date\n  --json   one result object on stdout",
  },
};

/** The usage line `frogbot` prints for a built-in command. */
export const commandUsage = (name: string): string =>
  `[frogbot] usage: frogbot ${commandDocs[name].usage}`;

/** What `frogbot <command> --help` prints for each built-in but `deploy`. */
export const commandHelp = (name: string): string =>
  `${commandUsage(name)}\n${commandDocs[name].help}`;

/** Whether `args` ask for help: `--help` or `-h` before any `--`, or, for `run`, in place of the file. */
export function asksForHelp(command: string, args: string[]): boolean {
  return ownArgs(command, args).some((arg) => arg === '--help' || arg === '-h');
}

/** The flags a usage line names, such as `--port` and `--json`. */
export function usageFlags(usage: string): string[] {
  return [...new Set(usage.match(/--[a-z][a-z-]*/g) ?? [])];
}
