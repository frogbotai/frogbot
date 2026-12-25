import type { VerbInput } from './command.js';
import type { DojoClient } from './dojo.js';
import { dojoJSON, segment } from './dojo.js';
import { dojoStop, ShareError } from './error.js';
import type { DojoIO } from './io.js';
import { done, say } from './io.js';
import { folderAppStop } from './link.js';
import { findApp, whereEquals } from './nouns/resolve.js';

const pollMs = 2000;

type LogsReply = { lines: { at: string; message: string }[]; next: string | null };

/**
 * Prints an app's runtime log, and new lines as they come with `--follow`. With `build`, prints the last deploy's
 * build log instead when that deploy failed.
 */
export async function printLogs(
  { io, dojo: client, positionals: [ref = ''], values }: VerbInput,
  { build = false }: { build?: boolean } = {},
): Promise<void> {
  const following = values.follow === true;

  if (following && io.json) {
    throw new ShareError("--follow keeps printing, so it can't end in one JSON value.", 2);
  }

  const dojo = client();

  await dojo.signIn();

  const stop = (error: unknown) => folderAppStop(io.cwd, ref, error);

  if (build && (await failedBuild(dojo, ref, io).catch(stop))) return;

  const first = await read(dojo, ref, null).catch(stop);

  if (io.json) {
    done(io, { source: 'runtime', ...first });

    return;
  }

  print(io, first);

  if (first.lines.length === 0) say(io, '[frogbot] No logs yet.');

  if (!following) return;

  let next = first.next;

  for (;;) {
    await io.wait(pollMs);

    const reply = await read(dojo, ref, next);

    print(io, reply);
    next = reply.next;
  }
}

type LastDeploy = {
  id: string | number;
  status: string;
  runtimeStatus?: string | null;
  error?: string | null;
  runtimeError?: string | null;
  logTail?: unknown;
  runtimeLogTail?: unknown;
};

const tail = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

async function failedBuild(dojo: DojoClient, ref: string, io: DojoIO): Promise<boolean> {
  const app = await findApp(dojo, ref);
  const {
    docs: [last],
  } = await dojoJSON<{ docs: LastDeploy[] }>(
    dojo,
    `/api/deployments?depth=0&limit=1&sort=-createdAt&${whereEquals('app', app.id)}&where[status][not_equals]=cancelled`,
    {
      what: `Couldn't read the deployments of ${app.slug}`,
      needs: 'editor or owner access to the app',
    },
  );

  const builtBad = last?.status === 'failed';

  if (!last || (!builtBad && last.runtimeStatus !== 'failed')) return false;

  const lines = builtBad ? tail(last.logTail) : tail(last.runtimeLogTail);
  const error = (builtBad ? last.error : last.runtimeError) ?? null;

  done(
    io,
    { source: builtBad ? 'build' : 'start', deploymentId: last.id, status: 'failed', error, lines },
    [
      ...lines,
      `[frogbot] The last deploy of ${app.slug} (${last.id}) failed ${builtBad ? 'to build' : 'to start'}${error ? `: ${error}` : ''}. These are its ${builtBad ? 'build' : 'start'} logs; frogbot deploy ships a fix.`,
    ],
  );

  return true;
}

async function read(dojo: DojoClient, app: string, after: string | null): Promise<LogsReply> {
  const query = after ? `?after=${encodeURIComponent(after)}` : '';
  const response = await dojo.request(`/api/apps/${segment(app)}/logs${query}`);

  if (!response.ok) throw await dojoStop(response);

  const reply = (await response.json()) as Partial<LogsReply>;

  if (!Array.isArray(reply.lines)) {
    throw new ShareError("Couldn't read the logs: Dojo sent no lines.");
  }

  return { lines: reply.lines, next: reply.next ?? null };
}

function print(io: DojoIO, reply: LogsReply): void {
  for (const { at, message } of reply.lines) say(io, `${at} ${message}`);
}
