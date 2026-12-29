import type { ConfigSource } from '../config/layered.js';
import type { GatewayConfig } from '../config/schema.js';
import type { Hooks } from '../hooks.js';
import type { GatewayLogger, LoggerOptions } from '../observability/logger.js';

export type StartupBannerArgs = {
  config: GatewayConfig;
  host: string;
  port: number;
  sources: ConfigSource[];
};

const hookSlots = [
  'beforeOperation',
  'beforeUpstream',
  'afterUpstream',
  'afterError',
  'afterOperation',
] as const;

const loggerLevel = (logger: GatewayLogger | LoggerOptions | undefined): string | undefined =>
  logger && 'level' in logger && typeof logger.level === 'string' ? logger.level : undefined;

export function startupBanner(args: StartupBannerArgs): string {
  const hooks = hookSummary(args.config.hooks);

  return [
    'FrogBot Gateway',
    `listen: http://${displayHost(args.host)}:${args.port}`,
    `providers: ${Object.keys(args.config.providers).join(', ')}`,
    `hooks: ${hooks.length ? hooks.join(', ') : 'none'}`,
    `logger: ${loggerLevel(args.config.logger) ?? process.env.LOG_LEVEL ?? 'info'}`,
    `tracing: ${args.config.tracing?.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? 'off'}`,
    `config sources: ${args.sources.map(formatSource).join(', ')}`,
  ].join('\n');
}

function hookSummary(hooks: Hooks | undefined): string[] {
  if (!hooks) return [];

  return hookSlots.flatMap((slot) => {
    const count = hooks[slot]?.length ?? 0;

    return count > 0 ? [`${slot}:${count}`] : [];
  });
}

function formatSource(source: ConfigSource): string {
  return source.path ? `${source.kind}=${source.path}` : source.kind;
}

export function displayHost(host: string): string {
  return host === '0.0.0.0' || host === '::' ? 'localhost' : host;
}
