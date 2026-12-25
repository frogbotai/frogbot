import { parseArgs } from 'node:util';

export type CliArgs = {
  command?: 'init';
  configPath?: string;
  dir?: string;
  help: boolean;
  port?: number;
  quiet: boolean;
};

export function parseCliArgs(argv: string[]): CliArgs {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: 'string', short: 'c' },
      help: { type: 'boolean', short: 'h', default: false },
      port: { type: 'string', short: 'p' },
      quiet: { type: 'boolean', short: 'q', default: false },
    },
  });

  const [command, dir, extra] = positionals;

  if (command !== undefined && command !== 'init') throw new Error(`unknown command: ${command}`);
  if (extra !== undefined) throw new Error(`unknown command: ${extra}`);
  if (values.config === '') throw new Error('--config requires a value');
  if (values.port === '') throw new Error('--port requires a value');

  return {
    command,
    configPath: values.config,
    dir,
    help: values.help,
    port: parsePort(values.port, '--port'),
    quiet: values.quiet,
  };
}

export function parsePort(raw: string | undefined, name = 'PORT'): number | undefined {
  if (!raw) return undefined;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`invalid ${name}: ${raw}`);
  }

  return port;
}

export function helpText(): string {
  return [
    'Usage: frogbotai-gateway [command] [options]',
    '',
    'Commands:',
    '  (default)              Start the gateway server',
    '  init [dir]             Scaffold a standalone gateway server project',
    '',
    'Options:',
    '  -p, --port <port>      Port to listen on (default: 3939 or PORT)',
    '  -c, --config <path>    Load config at the explicit config layer',
    '  -q, --quiet            Suppress startup banner',
    '  -h, --help             Show this help',
  ].join('\n');
}
