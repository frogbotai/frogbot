import type { ErrorDefinition } from './FrogBotError.js';

export const aiErrors = {
  'ai.access-denied': {
    status: 403,
    title: 'This user may not use this kind of AI call.',
    hint: "The app's `ai.access` rule refused it. Use an account it allows.",
    docs: '/ai/overview#control-access',
  },
  'ai.context-overflow': {
    status: 400,
    title: 'This chat is too long for the model.',
    hint: 'Compact the chat, start a new one, or pick a model with a larger context window.',
    docs: '/chat/turns#compaction',
    causes: [
      "A long chat, large tool results or big attachments filled the model's context window.",
    ],
    fix: ['Compact the chat, or start a new one.', 'Pick a model with a larger context window.'],
  },
  'ai.key-rejected': {
    status: 502,
    title: 'The AI provider rejected the API key.',
    hint: "Check the provider's API key.",
    docs: '/ai/overview#configure-providers',
    causes: [
      "The provider's API key is wrong, expired or revoked.",
      'The key belongs to another provider or project.',
    ],
    fix: [
      "Create a new key in the provider's dashboard.",
      "Set it in the app's environment, then restart the app.",
    ],
  },
  'ai.no-credential': {
    status: 401,
    title: 'This AI provider has no usable credential.',
    hint: '`detail` names the key to set or the account to link.',
    docs: '/connections/overview#run-ai-on-users-keys',
    causes: [
      "The provider's API key isn't set.",
      "The provider runs on each user's own key, and this user hasn't linked one.",
    ],
    fix: ['Set the key `detail` names, or link the account in Settings \u2192 Linked accounts.'],
  },
  'ai.out-of-credit': {
    status: 502,
    title: 'The AI provider account is out of credit.',
    hint: "Add credit or raise the limit in the provider's billing settings.",
    docs: '/ai/overview#configure-providers',
  },
  'ai.budget-spent': {
    status: 403,
    title: "This user's monthly AI budget is spent.",
    hint: 'Raise the budget on the user, or wait for spend to reset next month.',
    docs: '/plugins/ai-policy#enforcement',
  },
  'ai.rate-limited': {
    status: 429,
    title: 'The AI provider is rate limiting requests.',
    hint: 'Try again shortly, or check your plan and billing.',
    retryable: true,
    docs: '/ai/overview#configure-providers',
    causes: [
      "The provider account's plan allows fewer requests than were sent.",
      'Several agents or jobs share one key.',
    ],
    fix: ['Wait, then retry.', "Raise the plan's limits, or spread the work out over time."],
  },
  'ai.model-unavailable': {
    status: 502,
    title: "The model isn't available from the AI provider.",
    hint: 'Check the model ID and your provider account.',
    docs: '/ai/overview#configure-providers',
  },
  'ai.unreachable': {
    status: 502,
    title: "FrogBot couldn't reach the AI provider.",
    hint: 'Check the network connection and try again.',
    retryable: true,
    docs: '/ai/overview#configure-providers',
  },
  'ai.provider-down': {
    status: 502,
    title: 'The AI provider is unavailable.',
    hint: 'Try again in a moment.',
    retryable: true,
    docs: '/ai/overview#configure-providers',
  },
  'ai.provider-error': {
    status: 502,
    title: 'The AI provider returned an error.',
    hint: 'Check the server log for details.',
    docs: '/ai/overview#configure-providers',
  },
  'ai.request-rejected': {
    status: 400,
    title: 'The AI gateway rejected the request.',
    hint: '`detail` says why, and `data.gatewayCode` names the gateway rule.',
    docs: '/ai/overview#configure-providers',
  },
} satisfies Record<string, ErrorDefinition>;

export const memoryErrors = {
  'memory.invalid': {
    status: 400,
    title: 'The memory request is invalid.',
    hint: 'Fix the input `detail` names, then send it again.',
    docs: '/memory/overview#errors',
  },
  'memory.invalid-scope': {
    status: 400,
    title: "This memory scope can't be used here.",
    hint: "Use one of the scope words `detail` lists, such as 'me', 'agent' or 'team'.",
    docs: '/memory/overview#errors',
  },
  'memory.duplicate': {
    status: 409,
    title: 'A memory in this scope already says this.',
    hint: 'Update the existing memory instead of saving a new one.',
    docs: '/memory/overview#errors',
  },
  'memory.scope-full': {
    status: 409,
    title: 'This memory scope is full.',
    hint: 'Forget a memory in this scope, then save again.',
    docs: '/memory/overview#errors',
    causes: ['The scope already holds `maxPerScope` memories. `data` has the `scope` and `max`.'],
    fix: [
      "Forget a memory in that scope that's no longer needed, then save again.",
      'Or raise `maxPerScope`.',
    ],
  },
  'memory.pinned-budget': {
    status: 409,
    title: 'Pinned memories in this scope would exceed their budget.',
    hint: 'Shorten or merge pinned memories in this scope with `memory_update`, unpin one with `pinned: false`, or save this one without `pinned`.',
    docs: '/memory/overview#errors',
  },
  'memory.not-found': {
    status: 404,
    title: 'Memory not found.',
    hint: 'List or search memories in this scope to get a current ID.',
    docs: '/memory/overview#errors',
  },
  'memory.unavailable': {
    status: 503,
    title: 'Memory is unavailable right now.',
    hint: "Retry later. If it keeps failing, check the embedding model's provider.",
    retryable: true,
    docs: '/memory/overview#errors',
  },
} satisfies Record<string, ErrorDefinition>;

export const searchErrors = {
  'search.invalid': {
    status: 400,
    title: 'The search request is invalid.',
    hint: 'Fix the input `detail` names, then search again.',
    docs: '/search/overview#search-options',
  },
  'search.filter-unsupported': {
    status: 400,
    title: "This filter can't be used with this search.",
    hint: 'Remove the filter, or filter on a field the search index stores.',
    docs: '/database/mongodb#filters',
  },
  'search.not-ready': {
    status: 503,
    title: 'The search index is still being built.',
    hint: 'Try again in a moment.',
    retryable: true,
    docs: '/database/mongodb#search-indexes',
  },
  'search.engine-gap': {
    status: 501,
    title: "The database engine can't run this search.",
    hint: 'Use a database adapter that supports this search mode, or change the index.',
    docs: '/database/sqlite#d1-collection-search',
  },
  'search.not-implemented': {
    status: 501,
    title: "This database adapter doesn't implement this search.",
    hint: 'Use a database adapter that supports this search mode. For the `chat` index, turn off `chatSearch` on your agents.',
    docs: '/search/overview#database-support',
  },
  'search.missing-prerequisite': {
    status: 501,
    title: 'The database is missing something this search needs.',
    hint: 'Install what `detail` names, such as a database extension, then restart.',
    docs: '/database/sqlite#prerequisites',
  },
  'search.permission-denied': {
    status: 501,
    title: "The database user can't set up this search.",
    hint: 'Grant the database user the permission `detail` names, or set up the index by hand.',
    docs: '/search/overview#setup-checks',
  },
  'search.setup-failed': {
    status: 501,
    title: "The search index couldn't be set up.",
    hint: 'Read `detail` and the server log, fix the cause, then restart.',
    docs: '/search/overview#setup-checks',
  },
  'aggregate.invalid': {
    status: 400,
    title: 'The aggregate request is invalid.',
    hint: 'Fix the input `detail` names, then run it again.',
    docs: '/queries/aggregate#aggregate-options',
  },
  'aggregate.unsupported': {
    status: 501,
    title: "This database adapter can't aggregate.",
    hint: 'Use a database adapter that implements aggregate.',
    docs: '/queries/aggregate',
  },
} satisfies Record<string, ErrorDefinition>;

export const undoErrors = {
  'chat.undo-unavailable': {
    status: 404,
    title: 'This change is no longer available.',
    hint: "Its message, tool call or change is gone, so it can't be undone from the chat. Edit the record instead.",
    docs: '/chat/undo#no-longer-available',
  },
  'chat.undo-forged': {
    status: 400,
    title: "This change wasn't saved by the app, or was edited after it was saved.",
    hint: 'Undo only a change an agent made in this chat. A copied or edited change is refused.',
    docs: '/chat/undo#refused',
  },
  'chat.undo-refused': {
    status: 422,
    title: "The save didn't keep the field's earlier value, so Undo left it as it is.",
    hint: 'The user may not change this field, or a hook saved another value. The change stays undoable. Edit the record by hand to set the value you want.',
    docs: '/chat/undo#refused',
  },
  'chat.undo-conflict': {
    status: 409,
    title: 'The field changed since the agent edited it, so Undo left it as it is.',
    hint: '`data.reason` says why: `changed` (with `data.current`), `deleted` or `unreadable`. Edit the record by hand to set another value.',
    docs: '/chat/undo#conflicts',
    causes: [
      'Someone saved another value in the field after the agent did.',
      'The record was deleted.',
      "The signed-in user can't read the field any more.",
    ],
    fix: ['Open the record and set the value you want by hand.'],
  },
} satisfies Record<string, ErrorDefinition>;
