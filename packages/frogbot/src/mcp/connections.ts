import { ChildProcess } from 'node:child_process';

import type { MCPClient, MCPTransport } from '@ai-sdk/mcp';
import { createMCPClient } from '@ai-sdk/mcp';
import { Experimental_StdioMCPTransport as StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio';

import type { Logger } from '../frogbot.js';
import { FROGBOT_VERSION } from '../version.js';
import type { MCPServer } from './types.js';

export const DEFAULT_STARTUP_TIMEOUT = 30_000;
export const DEFAULT_CATALOG_TIMEOUT = 30_000;

const SHORT_WAIT = 1_000;

const FAILURE_KEPT = 5 * 60_000;

const GOODBYE_LIMIT = 1_000;

type MCPOutcome = { at: number; reason?: string };

type Retry<T> = { result: Promise<T>; tooLong: AbortSignal };

const byAgent = new WeakMap<object, MCPConnections>();

/** Ties an agent instance to the connections its runs use, so the manifest lists the same catalog. */
export function bindMCPConnections(agent: object, connections: MCPConnections): void {
  byAgent.set(agent, connections);
}

export function mcpConnectionsOf(agent: object): MCPConnections | undefined {
  return byAgent.get(agent);
}

/** One client per agent and server, opened on first use and kept across runs. */
export class MCPConnections {
  readonly #clients = new Map<string, Promise<MCPClient>>();
  readonly #outcomes = new Map<string, MCPOutcome>();
  readonly #goodbyes = new Set<Promise<void>>();
  readonly #retrying = new Map<string, Retry<unknown>>();
  readonly #logger: Pick<Logger, 'warn'>;
  readonly #warned = new Set<string>();
  readonly #closing = new AbortController();

  constructor(logger: Pick<Logger, 'warn'>) {
    this.#logger = logger;
  }

  get(agent: string, server: MCPServer): Promise<MCPClient> {
    if (this.#closing.signal.aborted) {
      return Promise.reject(new Error('MCP connections are closed'));
    }

    const key = keyOf(agent, server);
    const existing = this.#clients.get(key);

    if (existing) return existing;

    const startedAt = Date.now();
    const opening = this.#open(agent, server, () => this.#drop(key, opening));

    this.#clients.set(key, opening);

    opening.catch((error: unknown) => {
      this.#drop(key, opening);
      this.settled(agent, server, startedAt, errorMessage(error));
    });

    return opening;
  }

  /**
   * Closes a client that failed, so the next try opens a new one. Waits only for a local process:
   * a remote goodbye ends behind the run, and `closeAll` waits for it.
   */
  async discard(agent: string, server: MCPServer, client: MCPClient): Promise<void> {
    if (this.#closing.signal.aborted) return;

    const key = keyOf(agent, server);
    const current = this.#clients.get(key);

    if (current && (await current.catch(() => undefined)) === client) this.#drop(key, current);

    const goodbye = client
      .close()
      .catch(() => {})
      .finally(() => this.#goodbyes.delete(goodbye));

    this.#goodbyes.add(goodbye);

    if (server.type === 'local') await goodbye;
  }

  /** Why the server's last try failed, while runs go ahead without it. */
  failure(agent: string, server: MCPServer): string | undefined {
    const outcome = this.#outcomes.get(keyOf(agent, server));

    return outcome && Date.now() - outcome.at < FAILURE_KEPT ? outcome.reason : undefined;
  }

  /**
   * Records how a try ended. A failure keeps its reason, so later runs skip the server, only when it
   * was slow and the host didn't pause the try. A failure older than the last outcome changes nothing.
   */
  settled(agent: string, server: MCPServer, startedAt: number, reason?: string): void {
    const key = keyOf(agent, server);
    const at = Date.now();
    const last = this.#outcomes.get(key);

    if (reason !== undefined && last && last.at > startedAt) return;

    const took = at - startedAt;

    const limit =
      (server.timeout?.startup ?? DEFAULT_STARTUP_TIMEOUT) +
      (server.timeout?.catalog ?? DEFAULT_CATALOG_TIMEOUT);

    const kept = took >= SHORT_WAIT && took < limit + FAILURE_KEPT;

    this.#outcomes.set(key, { at, reason: kept ? reason : undefined });
  }

  /**
   * The try running for this server, or a new one from `attempt`. `tooLong` aborts a second after it
   * started: no run waits longer for a server that failed.
   */
  retryOnce<T>(agent: string, server: MCPServer, attempt: () => Promise<T>): Retry<T> {
    const key = keyOf(agent, server);
    const running = this.#retrying.get(key) as Retry<T> | undefined;

    if (running) return running;

    const result = attempt().finally(() => this.#retrying.delete(key));
    const retry = { result, tooLong: AbortSignal.timeout(SHORT_WAIT) };

    this.#retrying.set(key, retry);

    return retry;
  }

  async closeAll(): Promise<void> {
    this.#closing.abort();

    const clients = [...this.#clients.values()];

    this.#clients.clear();

    await Promise.allSettled([
      ...clients.map(async (client) => (await client).close()),
      ...this.#goodbyes,
    ]);
  }

  #drop(key: string, client: Promise<MCPClient>) {
    if (this.#clients.get(key) === client) this.#clients.delete(key);
  }

  warnOnce(key: string, message: string): void {
    if (this.#warned.has(key)) return;

    this.#warned.add(key);
    this.#logger.warn(message);
  }

  async #open(agent: string, server: MCPServer, onClose: () => void): Promise<MCPClient> {
    let connected = false;
    let exitedWith: string | undefined;

    const transport =
      server.type === 'local'
        ? watchProcess(
            new StdioMCPTransport({
              command: server.command[0],
              args: server.command.slice(1),
              env: { ...hostEnvironment(), ...server.environment },
              ...(server.cwd !== undefined ? { cwd: server.cwd } : {}),
            }),
            (exit) => {
              exitedWith = exit;
              onClose();

              if (exit && connected) {
                this.#logger.warn(
                  `[frogbot] MCP server '${server.name}' for agent '${agent}' exited (${exit}); it starts again on the next run.`,
                );
              }
            },
          )
        : {
            type: 'http' as const,
            url: server.url,
            headers: server.headers,
            fetch: fetchWithGoodbyeLimit,
          };

    try {
      const client = await createMCPClient({
        transport,
        protocolVersionDiscovery: false,
        clientName: agent,
        version: FROGBOT_VERSION,
        initializationOptions: {
          signal: this.#closing.signal,
          timeout: server.timeout?.startup ?? DEFAULT_STARTUP_TIMEOUT,
        },
      });

      connected = true;

      return client;
    } catch (error) {
      if (exitedWith) {
        throw new Error(`the server exited (${exitedWith}) before the handshake finished`);
      }

      throw error;
    }
  }
}

const fetchWithGoodbyeLimit: typeof fetch = (input, init) => {
  if (init?.method !== 'DELETE') return fetch(input, init);

  const limit = AbortSignal.timeout(GOODBYE_LIMIT);

  return fetch(input, {
    ...init,
    signal: init.signal ? AbortSignal.any([init.signal, limit]) : limit,
  });
};

function keyOf(agent: string, server: MCPServer): string {
  return `${agent}\0${server.name}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const FORCE_KILL_AFTER = 2_000;

function watchProcess(
  transport: MCPTransport,
  onClose: (exit: string | undefined) => void,
): MCPTransport {
  const start = transport.start.bind(transport);
  const close = transport.close.bind(transport);
  let child: ChildProcess | undefined;
  let closing = false;

  transport.start = async () => {
    const clientClose = transport.onclose;

    transport.onclose = () => {
      onClose(closing || !child ? undefined : exitOf(child));

      clientClose?.();
    };

    const started = start();

    child = childOf(transport);

    await started;
  };

  transport.close = async () => {
    closing = true;

    await close();

    if (child && !(await waitForExit(child, FORCE_KILL_AFTER))) child.kill('SIGKILL');
  };

  return transport;
}

function childOf(transport: MCPTransport): ChildProcess | undefined {
  const value: unknown = Reflect.get(transport, 'process');

  return value instanceof ChildProcess ? value : undefined;
}

function exitOf(child: ChildProcess): string {
  return child.signalCode ? `signal ${child.signalCode}` : `code ${child.exitCode}`;
}

function waitForExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off('exit', done);
      resolve(false);
    }, ms);

    function done() {
      clearTimeout(timer);
      resolve(true);
    }

    child.once('exit', done);
  });
}

function hostEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
}
