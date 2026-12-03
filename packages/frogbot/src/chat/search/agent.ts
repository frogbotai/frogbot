import type { AnyTool } from '../../tools/types.js';
import { CHAT_SEARCH_TOOL_SLUGS, chatSearchTools } from './tools.js';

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

  if (chatSearch !== true) {
    throw new Error(`[frogbot] Agent '${slug}' chatSearch must be true or false.`);
  }

  for (const tool of tools ?? []) {
    if ((CHAT_SEARCH_TOOL_SLUGS as readonly string[]).includes(tool.slug)) {
      throw new Error(`[frogbot] Tool slug '${tool.slug}' is reserved for agent chat search.`);
    }
  }

  return [...(tools ?? []), ...chatSearchTools];
}
