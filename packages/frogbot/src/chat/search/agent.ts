import type { AnyTool } from '../../tools/types.js';
import type { ChatSearchScope } from './shared.js';
import { CHAT_SEARCH_TOOL_SLUGS, chatSearchTools } from './tools.js';

function scopeOf(chatSearch: unknown): ChatSearchScope | undefined {
  if (chatSearch === true) return 'all';

  if (typeof chatSearch !== 'object' || chatSearch === null) return undefined;

  const keys = Object.keys(chatSearch);
  const { chats } = chatSearch as { chats?: unknown };

  return keys.length === 1 && (chats === 'all' || chats === 'agent') ? chats : undefined;
}

/** Checks an agent's `chatSearch` option and returns its tools with the chat search tools appended. */
export function withChatSearchTools({
  chatSearch,
  slug,
  tools,
}: {
  chatSearch: unknown;
  slug: string;
  tools: AnyTool[] | undefined;
}): AnyTool[] | undefined {
  if (chatSearch === undefined || chatSearch === false) return tools;

  const chats = scopeOf(chatSearch);

  if (!chats) {
    throw new Error(
      `[frogbot] Agent '${slug}' chatSearch must be true, false, or { chats: 'all' | 'agent' }.`,
    );
  }

  for (const tool of tools ?? []) {
    if ((CHAT_SEARCH_TOOL_SLUGS as readonly string[]).includes(tool.slug)) {
      throw new Error(`[frogbot] Tool slug '${tool.slug}' is reserved for agent chat search.`);
    }
  }

  return [...(tools ?? []), ...chatSearchTools(chats)];
}
