import type { JobsConfig, PayloadRequest, TaskConfig } from 'payload';

import type { AgentConfig } from '../../agents/types.js';
import { compareAndSet } from '../../database/compareAndSet.js';
import type { FrogBot } from '../../frogbot.js';
import { getFrogBotInstance } from '../../instanceRegistry.js';
import { FROGBOT_QUEUE } from '../../jobs/autoRun.js';
import { messageText } from '../messageText.js';
import { usesChatSearch } from './indexes.js';

export const CHAT_SEARCH_BACKFILL_TASK_SLUG = 'frogbot-backfill-chat-search';

const PAGE = 500;
const PAGES_PER_JOB = 20;

type ID = number | string;

type BackfillTask = { input: { after?: ID }; output: Record<string, never> };

async function fillChatText(
  req: PayloadRequest,
  collection: string,
  from?: ID,
): Promise<{ after?: ID; filled: number }> {
  let after = from;
  let filled = 0;

  for (let page = 0; page < PAGES_PER_JOB; page++) {
    const { docs } = await req.payload.find({
      collection,
      where: {
        and: [
          { text: { exists: false } },
          ...(after === undefined ? [] : [{ id: { greater_than: after } }]),
        ],
      },
      select: { role: true, parts: true },
      sort: 'id',
      limit: PAGE,
      pagination: false,
      depth: 0,
      overrideAccess: true,
      req,
    });

    for (const doc of docs) {
      const set = await compareAndSet({
        req,
        collection,
        where: { and: [{ id: { equals: doc.id } }, { text: { exists: false } }] },
        data: { text: messageText({ role: doc.role, parts: doc.parts }) },
        touch: false,
      });

      if (set) filled++;
    }

    if (docs.length < PAGE) return { filled };

    after = docs[docs.length - 1].id;
  }

  return { after, filled };
}

/** Adds the job that fills message search text when an agent sets `chatSearch`. */
export function resolveChatSearchBackfillTask<T extends JobsConfig>({
  agents,
  jobs,
}: {
  agents?: readonly AgentConfig[];
  jobs: T;
}): T {
  if (!usesChatSearch(agents)) return jobs;

  if (jobs.tasks?.some(({ slug }) => slug === CHAT_SEARCH_BACKFILL_TASK_SLUG)) {
    throw new Error(
      `[frogbot] Job task slug '${CHAT_SEARCH_BACKFILL_TASK_SLUG}' is reserved for agent chat search.`,
    );
  }

  const task: TaskConfig<BackfillTask> = {
    slug: CHAT_SEARCH_BACKFILL_TASK_SLUG,
    interfaceName: 'TaskFrogBotBackfillChatSearch',
    concurrency: { key: () => CHAT_SEARCH_BACKFILL_TASK_SLUG, supersedes: true },
    handler: async ({ input, req }) => {
      const chat = getFrogBotInstance(req.payload)?.config.chat;

      if (!chat?.enabled) return { output: {} };

      const { after, filled } = await fillChatText(req, chat.messagesSlug, input.after);

      if (after === undefined && (filled > 0 || input.after !== undefined)) {
        req.payload.logger.info(
          '[frogbot] Chat search finished filling the text of older messages.',
        );
      }

      if (after !== undefined) {
        await req.payload.jobs.queue({
          task: CHAT_SEARCH_BACKFILL_TASK_SLUG,
          queue: FROGBOT_QUEUE,
          input: { after },
          req,
          overrideAccess: true,
        });
      }

      return { output: {} };
    },
  };

  return { ...jobs, tasks: [...(jobs.tasks ?? []), task] };
}

/**
 * Queues the backfill on boot when an agent sets `chatSearch`, so messages stored before their
 * search text existed become searchable without holding up startup.
 */
export async function queueChatSearchBackfill(frogbot: FrogBot): Promise<void> {
  if (!frogbot.config.chat.enabled || !usesChatSearch(frogbot.config.agents)) return;

  await frogbot.jobs
    .queue({
      task: CHAT_SEARCH_BACKFILL_TASK_SLUG,
      queue: FROGBOT_QUEUE,
      input: {},
      overrideAccess: true,
    })
    .catch((error: unknown) =>
      frogbot.logger.warn(
        `[frogbot] Chat search could not queue filling the text of older messages: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
}
