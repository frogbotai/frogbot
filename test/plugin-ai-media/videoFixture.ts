import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { VideoJob } from '@frogbotai/plugin-ai-media';
import type { GetVideoStatusResult } from 'frogbot';
import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { User } from './frogbot-types.js';
import { mediaSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export const VIDEO = Buffer.from('not really an mp4');

type Agent = 'director' | 'editor';

type Status = GetVideoStatusResult | Error;

export const done: GetVideoStatusResult = {
  status: 'completed',
  videos: [{ uint8Array: new Uint8Array(VIDEO), mediaType: 'video/mp4' }],
  warnings: [],
};

export let booted: BootedFrogBot;
export const users: Record<string, User> = {};
export const starts: Parameters<BootedFrogBot['frogbot']['startVideo']>[0][] = [];
let statuses: Status[] = [];

/** What the provider says each time a video is checked, in order. The last one repeats. */
export function answerWith(...next: Status[]) {
  statuses = next;
}

/** Boots the app with a fake video provider, and gives each test an empty database with two people. */
export function setupVideoApp() {
  beforeAll(async () => {
    booted = await bootFrogBot(dirname);

    booted.frogbot.startVideo = (opts) => {
      starts.push(opts);

      return Promise.resolve({ operation: { id: `op-${starts.length}` }, warnings: [] });
    };

    booted.frogbot.getVideoStatus = () => {
      const next = statuses.length > 1 ? statuses.shift()! : statuses[0];

      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    };
  });

  afterAll(async () => {
    await booted.shutdown();

    for (const slug of ['frogbot-chat-assets', mediaSlug]) {
      await fs.rm(path.resolve('files', slug), { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    starts.length = 0;
    answerWith(done);
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam']) {
      users[name] = await booted.frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: `${name}-password`, name },
        overrideAccess: true,
      });
    }
  });
}

export function tool(agent: Agent, slug: string) {
  const found = booted.frogbot.config.agents
    ?.find((entry) => entry.slug === agent)
    ?.tools?.find((entry) => 'slug' in entry && entry.slug === slug);

  if (!found || !('execute' in found) || !found.execute) throw new Error(`${slug} is missing.`);

  return found;
}

export async function call<T>(
  agent: Agent,
  slug: string,
  as: string,
  input: Record<string, unknown>,
  chatId?: number | string,
): Promise<T> {
  const req = await booted.frogbot.createRequest({
    user: { ...users[as], collection: 'users' },
  });

  const found = tool(agent, slug);

  return (await found.execute(found.inputSchema.parse(input), {
    req,
    agent: { slug: agent, runId: 'run-1', ...(chatId === undefined ? {} : { chatId }) },
    overrideAccess: false,
  })) as T;
}

export async function createChat(as: string): Promise<number | string> {
  const chat = await booted.frogbot.create({
    collection: 'chats',
    data: { user: users[as].id, agent: 'director' },
    overrideAccess: true,
  });

  return chat.id;
}

export const status = (jobId: string, as = 'ana') =>
  call<VideoJob>('director', 'video_status', as, { jobId });

export async function settled(jobId: string, until: VideoJob['status'][]): Promise<VideoJob> {
  let job: VideoJob | undefined;

  await vi.waitFor(
    async () => {
      job = await status(jobId);

      expect(until).toContain(job.status);
    },
    { timeout: 20_000, interval: 100 },
  );

  return job!;
}

export async function row(jobId: string): Promise<number | string> {
  const kept = (await booted.frogbot.kv.get(`ai-media:video:${jobId}`)) as { row: number };

  return kept.row;
}

export async function idle(jobId: string): Promise<void> {
  const id = await row(jobId);

  await vi.waitFor(
    async () => {
      const found = await booted.payload.find({
        collection: 'payload-jobs',
        where: { id: { equals: id } },
        depth: 0,
        overrideAccess: true,
      });

      const job = found.docs[0];
      const tried =
        job?.log?.some((entry: { state?: unknown }) => entry.state === 'failed') || job?.hasError;

      expect(job === undefined || (tried && !job.processingUntil)).toBe(true);
    },
    { timeout: 20_000, interval: 100 },
  );
}
