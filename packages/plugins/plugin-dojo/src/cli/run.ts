import { openAsBlob } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import type { DeployContext, DeployIO, PreflightIssue } from 'frogbot';
import { DeployError } from 'frogbot/internal';

import { createRefusal, toSlug } from './appSlug.js';
import type { SourceArchive } from './archive.js';
import { createArchive } from './archive.js';
import { authPath } from './auth.js';
import { askData } from './data/ask.js';
import type { DataInventory } from './data/inventory.js';
import { describeData, takeInventory } from './data/inventory.js';
import { askReplace, replaceMessages } from './data/replace.js';
import { uploadData } from './data/upload.js';
import type { BuildStatus, DojoClient } from './dojo.js';
import { createDojo, followBuild, segment } from './dojo.js';
import type { EnvKey } from './envKeys.js';
import { databaseKey, envKeys, readEnvFiles } from './envKeys.js';
import { DojoStop, dojoStop } from './error.js';
import { sourceFiles } from './files.js';
import type { DojoDeployFlags } from './flags.js';
import { parseDeployArgs } from './flags.js';
import { count, formatBytes } from './format.js';
import type { DojoIO } from './io.js';
import { dojoProgram, say } from './io.js';
import type { ComparedKeys, LiveKeys } from './keys.js';
import { chooseFirstKeys, compareLiveKeys } from './keys.js';
import type { AppLink } from './link.js';
import { linkPath, readLink, writeLink } from './link.js';
import { whenPaid } from './payment.js';
import type { SealedKeys, SealingKey } from './seal.js';
import { sealKeys } from './seal.js';
import type { AppInfo } from './target.js';
import { appFromFlag, appInfo, refusedApp } from './target.js';
import { chooseWorkspace } from './workspaces.js';

async function asDeployStop<T>(work: () => T | Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DojoStop) {
      throw new DeployError(error.message, error.exitCode, {
        code: error.code,
        fields: error.fields,
        cause: error.cause,
      });
    }

    throw error;
  }
}

/** The `dojo` target's own checks: its flags and the keys `--skip-key` names. */
export async function preflightDojo(context: DeployContext): Promise<PreflightIssue[]> {
  return asDeployStop(() => {
    const flags = parseDeployArgs(context.args, context.io.program);

    const env = readEnvFiles(context.root);

    checkSkipKeys(flags.skipKey, [...envKeys(env), ...databaseKey(env, context.config.db)]);

    return [];
  });
}

/** Sends the app to Dojo: the `dojo` deploy target's body. Under `--json` its progress goes to stderr. */
export async function deployToDojo(context: DeployContext): Promise<Record<string, unknown>> {
  const io = context.flags.json ? { ...context.io, stdout: context.io.stderr } : context.io;

  return asDeployStop(() => deploy({ ...context, io }));
}

async function deploy(context: DeployContext): Promise<Record<string, unknown>> {
  const { root, config } = context;
  const flags = parseDeployArgs(context.args, context.io.program);
  const io = flags.wait ? { ...context.io, waits: true } : context.io;
  const folderLink = await readLink(root);
  const fileEnv = readEnvFiles(root);
  const allKeys = envKeys(fileEnv);
  const firstOnly = flags.keys && !folderLink && !flags.app ? databaseKey(fileEnv, config.db) : [];

  if (context.flags.dryRun) {
    return dryRun({
      context,
      flags,
      link: folderLink,
      keys: [...allKeys, ...firstOnly],
      databaseUrl: fileEnv.DATABASE_URL,
    });
  }

  const dojo = createDojo(io);
  const target = flags.app ? await appFromFlag({ dojo, ref: flags.app, folderLink }) : undefined;

  const link = target?.link ?? folderLink;
  const { started, level, slug }: AppInfo =
    target ?? (link ? await appInfo(dojo, link.appId) : { started: false, level: 'owner' });

  const editor = level === 'editor';

  const replacing = started && flags.replaceData;

  if (started && flags.data && !replacing) say(io, `[frogbot] ${replaceMessages.firstDeployOnly}`);

  const data = replacing
    ? await askReplace({
        slug: slug ?? String(link?.appId),
        level,
        root,
        config,
        confirm: flags.confirm,
        io,
      })
    : started
      ? undefined
      : await askData({ data: flags.replaceData || flags.data, root, config, io });

  let archive: SourceArchive | undefined;

  try {
    const packed = await packSource(context, fileEnv.DATABASE_URL);

    archive = packed.archive;

    if (packed.symlinks.length > 0) {
      say(
        io,
        `[frogbot] Skipped ${count(packed.symlinks.length, 'symlink')}: ${packed.symlinks.join(', ')}`,
      );
    }

    const localKeys = flags.keys ? allKeys.filter((key) => !flags.skipKey.includes(key.name)) : [];

    const databaseKeys = firstOnly.filter((key) => !flags.skipKey.includes(key.name));
    const firstKeys = link
      ? []
      : await chooseFirstKeys({ keys: [...localKeys, ...databaseKeys], yes: flags.yes, io });

    await dojo.signIn();

    const app = link ? { id: link.appId, slug } : await createApp({ dojo, io, flags, root });
    const appId = app.id;

    if (editor && (localKeys.length > 0 || flags.updateKeys)) {
      say(io, "[frogbot] Keys left out: only the app's owners manage its keys on Dojo.");
    }

    const { send: keys, keptLive }: ComparedKeys = editor
      ? { send: [], keptLive: [] }
      : link
        ? await laterKeys({ dojo, io, appId, keys: localKeys, updateKeys: flags.updateKeys })
        : { send: firstKeys, keptLive: [] };

    const secret = fileEnv.FROGBOT_SECRET ?? io.env.FROGBOT_SECRET;

    if (data) {
      say(io, `[frogbot] Bringing data: ${describeData(data)} (${formatBytes(data.totalBytes)})`);
      leftOut(io, data);

      if (!secret) {
        say(
          io,
          "[frogbot] There's no local FROGBOT_SECRET, so connections stored in the data won't open on Dojo.",
        );
      }

      await uploadData({ dojo, appId, inventory: data, io, replace: replacing });
    }

    say(io, `[frogbot] ${archive.summary}`);

    const deploymentId = await startDeployment({
      dojo,
      io,
      appId,
      archive,
      keys: data && secret ? [...keys, { name: 'FROGBOT_SECRET', value: secret }] : keys,
      updateKeys: !editor && flags.updateKeys,
      data: replacing ? 'replace' : started ? undefined : Boolean(data),
    });

    if (target && !folderLink) await writeLink(root, target.link);

    const build = await watchBuild({ dojo, io, deploymentId });
    const shareLink = editor ? null : `${dojo.url}/collections/apps/${appId}/settings?share=1`;

    if (shareLink) {
      say(
        io,
        `[frogbot] Share it: ${dojoProgram(io.program)} sharing invite ${app.slug ?? appId} <email>...`,
      );
    }

    if (build.url) say(io, build.url);

    return { appId, url: build.url ?? null, shareLink, keysKeptLive: keptLive };
  } finally {
    await archive?.remove();
    await data?.dispose();
  }
}

async function packSource(
  { root, config, io }: DeployContext,
  databaseUrl: string | undefined,
): Promise<{ files: string[]; symlinks: string[]; archive: SourceArchive }> {
  const { files, symlinks } = await sourceFiles({
    root,
    collections: config.collections,
    databaseUrl: databaseUrl ?? io.env.DATABASE_URL,
    authFile: resolve(io.cwd, authPath(io.env)),
  });

  return { files, symlinks, archive: await createArchive({ root, files }) };
}

async function watchBuild({
  dojo,
  io,
  deploymentId,
}: {
  dojo: DojoClient;
  io: DojoIO;
  deploymentId: string | number;
}): Promise<BuildStatus> {
  const build = await followBuild({
    dojo,
    deploymentId,
    program: io.program,
    onLine: (line) => say(io, `[build] ${line}`),
  }).catch((error: unknown) => {
    if (!(error instanceof DojoStop) || error.deploymentId !== undefined) throw error;

    throw error.withNote(
      `The build may still finish: run \`frogbot dojo deployments logs ${deploymentId} --follow\`.`,
      { deploymentId },
    );
  });

  if (build.status === 'failed') {
    throw new DojoStop(
      [
        `Build failed: ${build.error || 'see the log above'}`,
        ...(build.tail ?? []),
        `Run \`frogbot dojo deployments logs ${deploymentId}\` for the full log.`,
      ].join('\n'),
      1,
      { code: 'BUILD_FAILED', deploymentId },
    );
  }

  return build;
}

async function dryRun({
  context,
  flags,
  link,
  keys,
  databaseUrl,
}: {
  context: DeployContext;
  flags: DojoDeployFlags;
  link: AppLink | undefined;
  keys: EnvKey[];
  databaseUrl: string | undefined;
}): Promise<Record<string, unknown>> {
  const { root, config } = context;
  const { files, archive } = await packSource(context, databaseUrl);

  try {
    const sent = flags.keys
      ? keys.filter((key) => !flags.skipKey.includes(key.name)).map((key) => key.name)
      : [];

    const inventory = !link && flags.data ? await takeInventory({ root, config }) : undefined;
    const data = inventory && inventory !== 'unsupported' ? describeData(inventory) : undefined;

    if (inventory && inventory !== 'unsupported') await inventory.dispose();

    context.log(
      `[dry-run] ${flags.app !== undefined ? `Update the app ${flags.app} and link it in ${linkPath}` : link ? `Update the app in ${linkPath} (${link.appId})` : 'Create a new app on Dojo'}`,
    );

    context.log(`[dry-run] ${archive.summary.replace(/^Uploading/, 'Upload')}`);
    context.log(`[dry-run] Keys: ${sent.length > 0 ? sent.join(', ') : 'none'}`);
    context.log(`[dry-run] Data: ${data ?? 'none'}`);

    return { appId: link?.appId, files: files.length, bytes: archive.bytes, keys: sent, data };
  } finally {
    await archive.remove();
  }
}

function leftOut(io: DeployIO, { leftFolders, leftNames }: DataInventory): void {
  for (const folder of leftFolders) {
    say(
      io,
      `[frogbot] Left out the files of ${folder}: the folder is the app, holds it, or is outside it.`,
    );
  }

  if (leftNames.length > 0) {
    say(
      io,
      `[frogbot] Left out ${count(leftNames.length, 'file')} whose names Dojo can't store: ${leftNames.map(visible).join(', ')}`,
    );
  }
}

// eslint-disable-next-line no-control-regex -- shown escaped so a file name can't drive the terminal
const controlCharacters = /[\u0000-\u001f]/g;

function visible(name: string): string {
  return name.replace(
    controlCharacters,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

function checkSkipKeys(skipKey: string[], keys: EnvKey[]): void {
  const names = keys.map((key) => key.name);
  const unknown = skipKey.filter((name) => !names.includes(name));

  if (unknown.length === 0) return;

  throw new DojoStop(
    `No ${unknown.length === 1 ? 'key' : 'keys'} named ${unknown.join(', ')}; ${names.length > 0 ? `keys are: ${names.join(', ')}` : 'the .env files have no keys'}.`,
    2,
  );
}

async function appName(root: string): Promise<string> {
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { name?: unknown };

  return typeof pkg.name === 'string' && pkg.name
    ? pkg.name.replace(/^@[^/]+\//, '')
    : basename(root);
}

async function createApp({
  dojo,
  io,
  flags,
  root,
}: {
  dojo: DojoClient;
  io: DeployIO;
  flags: DojoDeployFlags;
  root: string;
}): Promise<{ id: string | number; slug: string }> {
  const workspace = await chooseWorkspace({ dojo, io, slug: flags.workspace });
  const name = await appName(root);
  const slug = toSlug(flags.name ?? name);

  const created = await whenPaid(dojo, io, () =>
    dojo.request('/api/apps?depth=0', () => ({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, slug, workspace: workspace.id }),
    })),
  );

  if (!created.ok) {
    const advice = 'Rerun with --name <another name>.';
    const stop = await createRefusal(created, slug, advice);

    throw stop.status === 409 && stop.code !== 'name_taken' ? stop.withNote(advice) : stop;
  }

  const { doc } = (await created.json()) as { doc: { id: string | number; slug: string } };

  await writeLink(root, { appId: doc.id });

  say(io, `[frogbot] Created ${doc.slug} in ${workspace.name}, linked in ${linkPath}.`);

  return doc;
}

async function laterKeys({
  dojo,
  io,
  appId,
  keys,
  updateKeys,
}: {
  dojo: DojoClient;
  io: DeployIO;
  appId: string | number;
  keys: EnvKey[];
  updateKeys: boolean;
}): Promise<ComparedKeys> {
  if (keys.length === 0) return { send: [], keptLive: [] };

  const response = await dojo.request(`/api/apps/${segment(appId)}/keys`);

  await refusedApp(appId, response);

  if (!response.ok) {
    throw await dojoStop(response, "Couldn't read the app's keys");
  }

  const { salt, keys: live } = (await response.json()) as Partial<LiveKeys>;

  if (typeof salt !== 'string' || !Array.isArray(live)) {
    throw new DojoStop("Couldn't read the app's keys: Dojo sent no salt or key list.");
  }

  return compareLiveKeys({ keys, live: { salt, keys: live }, appId, updateKeys, io });
}

async function sealedKeys(dojo: DojoClient, keys: EnvKey[]): Promise<SealedKeys> {
  const response = await dojo.request('/api/cli/sealing-key');

  if (!response.ok) {
    throw await dojoStop(response, "Couldn't get Dojo's key for sealing keys");
  }

  const sealingKey = (await response.json()) as SealingKey;

  return sealKeys(Object.fromEntries(keys.map((key) => [key.name, key.value])), sealingKey);
}

async function startDeployment({
  dojo,
  io,
  appId,
  archive,
  keys,
  updateKeys,
  data,
}: {
  dojo: DojoClient;
  io: DeployIO;
  appId: string | number;
  archive: SourceArchive;
  keys: EnvKey[];
  updateKeys: boolean;
  data: boolean | 'replace' | undefined;
}): Promise<string | number> {
  const keysPart =
    keys.length > 0
      ? JSON.stringify({ ...(await sealedKeys(dojo, keys)), ...(updateKeys ? { updateKeys } : {}) })
      : undefined;

  const response = await whenPaid(dojo, io, () =>
    dojo.request(`/api/apps/${segment(appId)}/deployments`, async () => {
      const form = new FormData();

      form.append(
        'source',
        await openAsBlob(archive.path, { type: 'application/gzip' }),
        'source.tar.gz',
      );

      if (keysPart) form.append('keys', keysPart);
      if (data !== undefined) form.append('data', String(data));

      return { method: 'POST', body: form };
    }),
  );

  await refusedApp(appId, response);

  if (!response.ok) throw await dojoStop(response, 'Dojo refused the upload');

  return ((await response.json()) as { deploymentId: string | number }).deploymentId;
}
