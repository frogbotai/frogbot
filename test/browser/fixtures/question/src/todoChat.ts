import type { Endpoint, UIMessage } from 'frogbot';

import { agentSlug, chatsSlug, messagesSlug, todoChatPath, turnsSlug } from '../shared';

type Status = 'completed' | 'in_progress' | 'pending';

type Part = UIMessage['parts'][number];

const tasks = (statuses: Status[], names: string[]) =>
  statuses.map((status, index) => ({ content: names[index], status }));

const plan = ['Read the deploy log', 'Checking the preview', 'Redeploy staging'];

const long = [
  'Read the deploy log',
  'Find the failing step',
  'Clear the build cache',
  'Rotate the cache key',
  'Rebuild the image',
  'Checking the preview',
  'Redeploy staging',
  'Watch the error rate',
  'Tell the team',
];

const rtl = ['قراءة سجل النشر', 'فحص المعاينة', 'إعادة نشر بيئة الاختبار'];

const write = (id: string, todos: unknown, extra: Partial<Part> = {}): Part =>
  ({
    type: 'tool-write_todos',
    toolCallId: id,
    state: 'output-available',
    input: { todos },
    output: null,
    ...extra,
  }) as Part;

const text = (value: string): Part => ({ type: 'text', text: value, state: 'done' });

const working = (names: string[]) => [
  write('todo-1', tasks(['in_progress', 'pending', 'pending'], names)),
  write('todo-2', tasks(['completed', 'in_progress', 'pending'], names)),
];

const states: Record<string, { ask: string; parts: Part[] }> = {
  mid: {
    ask: 'Fix the staging deploy.',
    parts: [...working(plan), text('Checking the preview now.')],
  },
  long: {
    ask: 'Fix the staging deploy, end to end.',
    parts: [
      write(
        'todo-1',
        long.map((content, index) => ({
          content,
          status: index < 5 ? 'completed' : index === 5 ? 'in_progress' : 'pending',
        })),
      ),
      text('Five down, checking the preview next.'),
    ],
  },
  done: {
    ask: 'Fix the staging deploy.',
    parts: [
      ...working(plan),
      write('todo-3', tasks(['completed', 'completed', 'completed'], plan)),
      text('Staging is redeployed and healthy.'),
    ],
  },
  next: {
    ask: 'Fix the staging deploy, then draft the release note.',
    parts: [
      ...working(plan),
      write('todo-3', tasks(['completed', 'completed', 'completed'], plan)),
      text('Staging is healthy. Now the release note.'),
      write(
        'todo-4',
        tasks(['in_progress', 'pending'], ['Draft the release note', 'Send it to the team']),
      ),
      text('Drafting it now.'),
    ],
  },
  failed: {
    ask: 'Fix the staging deploy.',
    parts: [
      ...working(plan),
      write('todo-3', tasks(['completed', 'completed', 'completed'], plan), {
        state: 'output-error',
        errorText: 'The chat could not be saved.',
        output: undefined,
      }),
      text('I could not save the plan; the preview is still being checked.'),
    ],
  },
  rtl: {
    ask: 'أصلح نشر بيئة الاختبار.',
    parts: [...working(rtl), text('أفحص المعاينة الآن.')],
  },
};

/**
 * Creates a chat whose agent keeps a to-do list, in one of the states the plan row shows:
 * `?state=mid|long|done|next|failed|rtl`.
 */
export const todoChatEndpoint: Endpoint = {
  path: todoChatPath,
  method: 'post',
  handler: async (req) => {
    if (!req.user) return new Response(null, { status: 401 });

    const key = new URL(req.url ?? 'http://localhost').searchParams.get('state') ?? 'mid';
    const state = states[key];
    if (!state) return new Response(null, { status: 404 });

    const chat = await req.frogbot.create({
      collection: chatsSlug,
      data: { title: 'Staging deploy', user: req.user.id, agent: agentSlug },
      overrideAccess: true,
      req,
    });

    const messages: Array<Pick<UIMessage, 'id' | 'role' | 'parts'>> = [
      { id: `todo-user-${key}`, role: 'user', parts: [{ type: 'text', text: state.ask }] },
      { id: `todo-assistant-${key}`, role: 'assistant', parts: state.parts },
    ];

    for (const message of messages) {
      await req.frogbot.create({
        collection: messagesSlug,
        data: { ...message, chat: chat.id },
        overrideAccess: true,
        req,
      });
    }

    await req.frogbot.create({
      collection: turnsSlug,
      data: { id: String(chat.id), state: 'idle' },
      overrideAccess: true,
      req,
    });

    return Response.json({ chatId: chat.id });
  },
};
