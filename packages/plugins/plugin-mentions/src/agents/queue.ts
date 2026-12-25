import type { FrogBotRequest } from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';

import type { FreshMention, Origin } from '../indexing/sync.js';
import type { MentionsConfig } from '../types.js';
import { answerBody, WORKING_TEXT } from './text.js';

type Id = number | string;

/** Set in `context` by the chat turns the plugin starts: their saves wake no agent (req 24). */
export const MENTIONS_RUN = 'mentionsRun';

/** The wake job's task slug. */
export const WAKE_TASK = 'mentionsWakeAgent';

/** What the wake job needs: who asked, which chip, where it is, and the answer comment if any. */
export type WakeInput = {
  agent: string;
  /** The comment the agent answers with, for a chip in a comment. */
  answer?: Id;
  chipId: string;
  /** The comment holding the chip, when it's in one. */
  comment?: Id;
  fieldPath: string;
  locale?: string;
  source: { relationTo: string; value: Id };
  user: { collection: string; id: Id };
  /** How they signed in, such as an API key and its limits, so the run is narrowed as the save was. */
  credential: Record<string, unknown>;
};

const CREDENTIAL_FIELDS = ['_strategy', 'apiKeyId', 'apiKey'];

type Agent = { config: { mode?: string; profile?: { name?: string } } };

/** The agent `slug`, when it can hold a chat: it exists and isn't a subagent. */
export function chatAgent(req: FrogBotRequest, slug: string): Agent | undefined {
  const agent = (req.frogbot.agents as Record<string, Agent | undefined>)[slug];

  return agent && agent.config.mode !== 'subagent' ? agent : undefined;
}

/** The agent's display name: its profile name, else the chip's label, else its slug. */
export function agentName(req: FrogBotRequest, slug: string, label?: string): string {
  return chatAgent(req, slug)?.config.profile?.name?.trim() || label?.trim() || slug;
}

/**
 * Queues one chat turn per agent chip this save added, as the person who saved. A chip in a
 * comment also gets its answer comment now, in the save's transaction, so the thread shows the
 * agent working before the job starts. Saves inside a turn the plugin started wake nothing.
 */
export async function queueWakes(args: {
  config: MentionsConfig;
  context?: Record<string, unknown>;
  fresh: FreshMention[];
  locale: null | string;
  origin: Origin;
  req: FrogBotRequest;
}): Promise<void> {
  const { config, fresh, locale, origin, req } = args;
  const user = req.user;

  if (args.context?.[MENTIONS_RUN] || req.context?.[MENTIONS_RUN] || !user?.collection) return;

  const credential = Object.fromEntries(
    Object.entries(user).filter(([field]) => CREDENTIAL_FIELDS.includes(field)),
  );

  const woken = new Set<string>();

  for (const mention of fresh) {
    if (!mention.agent || !chatAgent(req, mention.agent)) continue;

    if (origin.comment !== undefined && woken.has(mention.agent)) continue;

    woken.add(mention.agent);

    let answer: Id | undefined;

    if (origin.comment !== undefined && config.commentsSlug) {
      const created = await req.frogbot.create({
        collection: config.commentsSlug,
        data: {
          agent: {
            name: agentName(req, mention.agent, mention.label),
            slug: mention.agent,
            status: 'working',
          },
          body: answerBody(WORKING_TEXT),
          collection: origin.source.relationTo,
          documentId: String(origin.source.value),
        },
        depth: 0,
        overrideAccess: true,
        req,
      });

      answer = created.id;
    }

    const input: WakeInput = {
      agent: mention.agent,
      ...(answer !== undefined ? { answer } : {}),
      chipId: mention.chipId,
      ...(origin.comment !== undefined ? { comment: origin.comment } : {}),
      fieldPath: mention.fieldPath,
      ...(locale ? { locale } : {}),
      source: origin.source,
      user: { collection: String(user.collection), id: user.id },
      credential,
    };

    await req.frogbot.jobs.queue({
      input,
      overrideAccess: true,
      queue: FROGBOT_QUEUE,
      req,
      task: WAKE_TASK,
    });
  }
}
