import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import type { DocID, FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';

/** Where this suite stores uploads, so names never collide with another suite's or run's. */
export const staticDir = path.join(os.tmpdir(), `frogbot-drive-int-${randomUUID()}`);

export type DriveUser = {
  id: DocID;
  email: string;
  headers: Record<string, string>;
  doc: Doc;
};

export type Doc = Record<string, unknown> & { id: DocID };

export async function signUp(booted: BootedFrogBot, name: string): Promise<DriveUser> {
  const credentials = { email: `${name}@frogbot.local`, password: `${name}-password` };
  const created = await booted.restClient.post<{ doc: Doc }>('/api/users', credentials);

  const login = await booted.restClient.post<{ token: string }>('/api/users/login', credentials);

  return {
    id: created.body.doc.id,
    email: credentials.email,
    headers: { Authorization: `JWT ${login.body.token}` },
    doc: { ...created.body.doc, collection: 'users' },
  };
}

export async function folder(
  booted: BootedFrogBot,
  as: DriveUser,
  name: string,
  parent?: DocID,
): Promise<Doc> {
  return booted.frogbot.create({
    collection: 'folders',
    data: { name, ...(parent === undefined ? {} : { _h_folders: parent }) },
    user: as.doc,
    overrideAccess: false,
  });
}

export async function file(
  booted: BootedFrogBot,
  as: DriveUser,
  {
    name = 'notes.txt',
    text = 'hello',
    bytes,
    mimetype = 'text/plain',
    parent,
  }: { name?: string; text?: string; bytes?: Uint8Array; mimetype?: string; parent?: DocID } = {},
): Promise<Doc> {
  const data = Buffer.from(bytes ?? new TextEncoder().encode(text));

  return booted.frogbot.create({
    collection: 'files',
    data: parent === undefined ? {} : { _h_folders: parent },
    file: { data, mimetype, name, size: data.byteLength },
    user: as.doc,
    overrideAccess: false,
  });
}

export async function canRead(
  booted: BootedFrogBot,
  as: DriveUser,
  collection: 'files' | 'folders',
  id: DocID,
): Promise<boolean> {
  const counted = await booted.frogbot
    .count({ collection, where: { id: { equals: id } }, user: as.doc, overrideAccess: false })
    .catch((error: unknown) => {
      if ((error as { status?: number }).status === 403) return { totalDocs: 0 };

      throw error;
    });

  return counted.totalDocs === 1;
}

export async function share(
  booted: BootedFrogBot,
  as: DriveUser,
  item: { kind: 'file' | 'folder'; id: DocID },
  {
    viewers = [],
    editors = [],
    everyone = null,
  }: { viewers?: DocID[]; editors?: DocID[]; everyone?: 'view' | 'edit' | null },
) {
  return booted.restClient.post<{
    viewers?: DocID[];
    editors?: DocID[];
    everyone?: string | null;
    code?: string;
  }>('/api/drive/share', { item, viewers, editors, everyone }, { headers: as.headers });
}

export async function runJobs(booted: BootedFrogBot, req?: FrogBotRequest): Promise<void> {
  await booted.frogbot.jobs.run({ queue: FROGBOT_QUEUE, limit: 50, overrideAccess: true, req });
}
