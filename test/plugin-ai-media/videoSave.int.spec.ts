import type { GenerateVideoResult, VideoJob } from '@frogbotai/plugin-ai-media';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  booted,
  call,
  createChat,
  idle,
  row,
  settled,
  setupVideoApp,
  starts,
} from './videoFixture.js';

describe('ai media plugin: saving a video', () => {
  setupVideoApp();

  const rerun = async (jobId: string) => {
    const id = await row(jobId);

    await booted.payload.update({
      collection: 'payload-jobs',
      id,
      data: { waitUntil: null },
      overrideAccess: true,
    });

    await booted.frogbot.jobs.runByID({ id, overrideAccess: true });
  };

  let restore: (() => void) | undefined;

  afterEach(() => {
    restore?.();
    restore = undefined;
  });

  it('a save that fails after the file is written does not save a second file on retry', async () => {
    const chatId = await createChat('ana');
    const kvSet = booted.frogbot.kv.set.bind(booted.frogbot.kv);
    let failed = false;

    restore = () => {
      booted.frogbot.kv.set = kvSet;
    };

    booted.frogbot.kv.set = (key, value, opts) => {
      if (!failed && (value as { status?: string }).status === 'done') {
        failed = true;

        return Promise.reject(new Error('kv down'));
      }

      return kvSet(key, value, opts);
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    await vi.waitFor(() => expect(failed).toBe(true), { timeout: 20_000 });
    await idle(started.jobId);
    await rerun(started.jobId);

    await expect(settled(started.jobId, ['done', 'failed'])).resolves.toMatchObject({
      status: 'done',
    });

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(starts).toHaveLength(1);
    expect(assets.totalDocs).toBe(1);
  });

  it('leaves a video that is being saved to finish, since it is already paid for', async () => {
    const chatId = await createChat('ana');
    const kvSet = booted.frogbot.kv.set.bind(booted.frogbot.kv);
    let answer: VideoJob | undefined;
    let jobId = '';

    restore = () => {
      booted.frogbot.kv.set = kvSet;
    };

    booted.frogbot.kv.set = async (key, value, opts) => {
      if (!answer && (value as { status?: string }).status === 'done') {
        answer = await call<VideoJob>('director', 'cancel_video', 'ana', { jobId });
      }

      return kvSet(key, value, opts);
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    jobId = started.jobId;

    await expect(settled(started.jobId, ['done', 'failed', 'cancelled'])).resolves.toMatchObject({
      status: 'done',
    });

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(answer?.status).toBe('saving');
    expect(assets.totalDocs).toBe(1);
  });

  it('reports a cancel that lands as the save starts as saving, then done, and keeps the clip', async () => {
    const chatId = await createChat('ana');
    const kvSet = booted.frogbot.kv.set.bind(booted.frogbot.kv);
    let answer: VideoJob | undefined;
    let jobId = '';

    restore = () => {
      booted.frogbot.kv.set = kvSet;
    };

    booted.frogbot.kv.set = async (key, value, opts) => {
      const result = await kvSet(key, value, opts);

      if (!answer && (value as { status?: string }).status === 'saving') {
        await booted.frogbot.jobs.cancelByID({ id: await row(jobId), overrideAccess: true });
        answer = await call<VideoJob>('director', 'video_status', 'ana', { jobId });
      }

      return result;
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    jobId = started.jobId;

    await expect(settled(started.jobId, ['done', 'failed', 'cancelled'])).resolves.toMatchObject({
      status: 'done',
    });

    const assets = await booted.frogbot.count({
      collection: 'frogbot-chat-assets',
      overrideAccess: true,
    });

    expect(answer?.status).toBe('saving');
    expect(assets.totalDocs).toBe(1);
  });

  it('a cancel that lands as the save starts, then a failed save, reports the job failed instead of saving forever', async () => {
    const chatId = await createChat('ana');
    const kvSet = booted.frogbot.kv.set.bind(booted.frogbot.kv);
    let cancelled = false;
    let failed = false;
    let jobId = '';

    restore = () => {
      booted.frogbot.kv.set = kvSet;
    };

    booted.frogbot.kv.set = async (key, value, opts) => {
      const status = (value as { status?: string }).status;

      if (!failed && status === 'done') {
        failed = true;

        return Promise.reject(new Error('kv down'));
      }

      const result = await kvSet(key, value, opts);

      if (!cancelled && status === 'saving') {
        cancelled = true;
        await booted.frogbot.jobs.cancelByID({ id: await row(jobId), overrideAccess: true });
      }

      return result;
    };

    const started = await call<GenerateVideoResult>(
      'director',
      'generate_video',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      chatId,
    );

    jobId = started.jobId;

    await vi.waitFor(() => expect(failed).toBe(true), { timeout: 20_000 });

    await expect(settled(started.jobId, ['done', 'failed', 'cancelled'])).resolves.toMatchObject({
      status: 'failed',
      error: expect.stringContaining("The video was made but couldn't be saved"),
    });
  });
});
