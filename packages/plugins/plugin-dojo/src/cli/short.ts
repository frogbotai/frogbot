import type { RawVerb, Verb } from './command.js';
import { linkedApp } from './command.js';
import type { DojoClient } from './dojo.js';
import { dojoJSON, segment } from './dojo.js';
import { ShareError } from './error.js';
import type { DojoIO } from './io.js';
import { dojoProgram, done } from './io.js';
import { folderAppStop } from './link.js';
import { appAddress, whereEquals } from './nouns/resolve.js';

type LiveApp = {
  id: string | number;
  slug: string;
  url?: string;
  status?: string;
  deployment?: string | number | null;
  started?: boolean;
};

type Deploy = {
  id: string | number;
  status: string;
  runtimeStatus?: string | null;
  createdAt: string;
  finishedAt?: string | null;
  liveAt?: string | null;
  error?: string | null;
  runtimeError?: string | null;
  rollbackOf?: string | number | null;
};

const editorNeeded = 'editor or owner access to the app';

async function readApp(
  io: Pick<DojoIO, 'cwd'>,
  dojo: DojoClient,
  ref: string,
): Promise<LiveApp & { url: string }> {
  const app = await dojoJSON<Partial<LiveApp>>(dojo, `/api/apps/${segment(ref)}/cli`, {
    what: `Couldn't find the app "${ref}"`,
    needs: editorNeeded,
  }).catch((error: unknown) => folderAppStop(io.cwd, ref, error));

  if ((typeof app.id !== 'string' && typeof app.id !== 'number') || typeof app.slug !== 'string') {
    throw new ShareError("Couldn't read the app: Dojo sent no id or slug.");
  }

  return { ...app, id: app.id, slug: app.slug, url: app.url ?? appAddress(app.slug) };
}

async function recentDeploys(dojo: DojoClient, app: LiveApp, limit: number): Promise<Deploy[]> {
  const { docs } = await dojoJSON<{ docs: Deploy[] }>(
    dojo,
    `/api/deployments?depth=0&limit=${limit}&sort=-createdAt&${whereEquals('app', app.id)}&where[status][not_equals]=cancelled`,
    { what: `Couldn't read the deployments of ${app.slug}`, needs: editorNeeded },
  );

  return docs;
}

const failed = ({ status, runtimeStatus }: Deploy) =>
  status === 'failed' || runtimeStatus === 'failed';

const logs: RawVerb = {
  summary: "Print the app's logs: the runtime log, or the build log when the last deploy failed.",
  args: '[app]',
  flags: { follow: { type: 'boolean', help: 'Keep printing new lines. Not with --json.' } },
  raw: async (args, io) => (await import('./logs.js')).runLogs(args, io, { build: true }),
};

const status: Verb = {
  summary:
    "Show the app's address, whether it's running, and its last deploy. Exits 1 when that deploy failed.",
  args: '[app]',
  run: async ({ io, dojo, positionals: [ref = ''] }) => {
    const app = await readApp(io, dojo(), ref);
    const [last] = await recentDeploys(dojo(), app, 1);
    const state = app.status ?? (app.started ? 'live' : 'not_deployed');

    const shown = {
      app: app.slug,
      url: app.url,
      status: state,
      running: state === 'live',
      liveDeployment: app.deployment ?? null,
      lastDeploy: last
        ? {
            id: last.id,
            status: last.status,
            runtimeStatus: last.runtimeStatus ?? null,
            failed: failed(last),
            createdAt: last.createdAt,
            finishedAt: last.finishedAt ?? null,
            error: last.error ?? last.runtimeError ?? null,
          }
        : null,
    };

    const deploy = shown.lastDeploy;
    const program = dojoProgram(io.program);

    done(io, shown, [
      `${app.slug}  ${app.url}`,
      `Status: ${state.replace('_', ' ')}`,
      deploy
        ? `Last deploy: ${deploy.id}  ${deploy.status}${deploy.runtimeStatus ? `/${deploy.runtimeStatus}` : ''}  ${deploy.createdAt}`
        : 'Last deploy: none yet. frogbot deploy ships it.',
      ...(deploy?.error ? [`[frogbot] ${deploy.error}`] : []),
      ...(deploy?.failed ? [`${program} logs shows why.`] : []),
    ]);

    return deploy?.failed ? 1 : 0;
  },
};

const open: Verb = {
  summary: "Print the app's live address, and open it when there's a terminal.",
  args: '[app]',
  run: async ({ io, dojo, positionals: [ref = ''] }) => {
    const app = await readApp(io, dojo(), ref);
    const opened = io.isTTY && !io.json;

    done(io, { app: app.slug, url: app.url, opened }, [app.url]);

    if (opened) io.openBrowser(app.url);
  },
};

const rollback: Verb = {
  summary:
    'Put back the newest healthy version that went live before the current one, or the deployment you name. Prints the command that undoes it.',
  args: '[id]',
  flags: {
    app: {
      type: 'string',
      value: 'slug',
      help: "The app to roll back. Default: the folder's app.",
    },
  },
  run: async ({ io, dojo, values, positionals: [id] }) => {
    const program = dojoProgram(io.program);
    const named = typeof values.app === 'string' ? values.app : undefined;
    const ref =
      named ??
      (await linkedApp(
        io,
        `Usage: ${program} rollback [id] --app <slug>, or ${program} deployments rollback <app> <id>.`,
      ));

    const app = await readApp(io, dojo(), ref);
    const appFlag = named === undefined ? '' : ` --app ${app.slug}`;
    const target = id ?? (await previousLive(dojo(), app, program));
    const replaced = app.deployment ?? null;

    const { deploymentId } = await dojoJSON<{ deploymentId: string | number }>(
      dojo(),
      `/api/apps/${segment(app.id)}/deployments/${segment(target)}/rollback`,
      { method: 'POST', what: `Dojo couldn't roll ${app.slug} back`, needs: editorNeeded },
    );

    const from = replaced === null ? '' : ` from ${replaced}`;

    done(io, { app: app.slug, rolledBackTo: target, replaced, deploymentId }, [
      `[frogbot] Rolling ${app.slug} back${from} to ${target} as deployment ${deploymentId}. If it can't start, the current version keeps running.`,
      `${program} status${named === undefined ? '' : ` ${app.slug}`} shows when it's live.`,
      ...(replaced === null ? [] : [`Undo with ${program} rollback ${replaced}${appFlag}.`]),
    ]);
  },
};

async function previousLive(dojo: DojoClient, app: LiveApp, program: string): Promise<string> {
  const listed = `${program} deployments list ${app.slug} shows its deployments.`;

  if (app.deployment == null) {
    throw new ShareError(`${app.slug} has no live deployment to roll back from. ${listed}`, 1, {
      code: 'NO_LIVE_DEPLOYMENT',
    });
  }

  const deploys = await recentDeploys(dojo, app, 50);
  const same = (a: unknown, b: unknown) => a != null && String(a) === String(b);
  const byId = (id: unknown) => deploys.find((deploy) => same(deploy.id, id));
  const current = byId(app.deployment);
  const source = current?.rollbackOf == null ? current : byId(current.rollbackOf);
  const before = source?.liveAt ? Date.parse(source.liveAt) : Infinity;

  const target =
    (source || !current) &&
    deploys.find(
      (deploy) =>
        deploy.liveAt &&
        !failed(deploy) &&
        Date.parse(deploy.liveAt) < before &&
        !same(deploy.id, app.deployment) &&
        !same(deploy.id, source?.id) &&
        !same(deploy.rollbackOf, source?.id),
    );

  if (!target) {
    throw new ShareError(`${app.slug} has no earlier healthy version to go back to. ${listed}`, 1, {
      code: 'NOTHING_TO_ROLL_BACK',
    });
  }

  return String(target.id);
}

/** The daily commands, which act on the folder's app (`.frogbot/app.json`). */
export const daily: Record<string, Verb | RawVerb> = { logs, status, open, rollback };
