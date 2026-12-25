# Chat UI

Docs: https://docs.frogbot.ai/chat/ui-installation, https://docs.frogbot.ai/chat/ui-provider, https://docs.frogbot.ai/chat/ui-chat, and https://docs.frogbot.ai/chat/ui-theming

Use `@frogbotai/ui/chat` to render FrogBot chat in a React application. Chat components that use hooks, browser APIs, or event handlers belong in a client component.

## Install

```bash
pnpm add @frogbotai/ui ai @ai-sdk/react react react-dom
```

Load the package styles from the application's global stylesheet or root layout:

```ts
import '@frogbotai/ui/styles.css';
```

## Render chat

`Chat` must be a descendant of `ChatProvider`. Create the adapter outside the component so renders do not replace the provider value.

```tsx
'use client';

import { Chat, ChatProvider } from '@frogbotai/ui/chat';
import { cookieFetch, createRestChatAdapter } from '@frogbotai/ui/chat/rest';

const adapter = createRestChatAdapter({ fetch: cookieFetch() });

export function SupportChat() {
  return (
    <ChatProvider adapter={adapter}>
      <div style={{ height: '100dvh' }}>
        <Chat agent="support" />
      </div>
    </ChatProvider>
  );
}
```

`createRestChatAdapter` connects the chat UI to a FrogBot server. `cookieFetch()` uses the current browser session. Use `bearerFetch(getToken)` when the host authenticates with a bearer token. Do not expose server credentials in either fetch.

A host without a FrogBot server passes its own `ChatPlatformAdapter`: `loadManifest`, `createTransport`, `listChats`, `getChat` and `loadMessages` are required, and each optional member, such as `renameChat`, `branchChat` or `uploadAttachment`, shows its feature only when present. The backend behind the transport stores each turn and calls `onChatId` for a new chat. See https://docs.frogbot.ai/chat/ui-provider#custom-adapter.

Keep components that call `useChatProvider()` under the same `ChatProvider`; adding a second provider creates a separate chat context.

## Control routing

Use `chatId` with `onChatIdChange` when the application owns the active route. Use `defaultChatId` for an internally managed initial selection.

```tsx
<Chat agent="support" chatId={chatId} onChatIdChange={setChatId} />
```

## Compose the shell

Use `chatTitle`, `afterAddMenu`, `beforeModelPicker`, `modelPicker`, and `panel` to add application UI without replacing the chat state or transport. `renderSidebar` receives the provider-backed chat list and selection actions.

```tsx
import { Chat, ChatHistory } from '@frogbotai/ui/chat';

// `adapter` is the one passed to `ChatProvider`; it adds the rename and delete row actions.

<Chat
  agent="support"
  renderSidebar={({ chats, activeChatId, selectChat }) => (
    <ChatHistory
      chats={chats}
      activeChatId={activeChatId}
      fallbackTitle="New chat"
      onChatChange={selectChat}
      adapter={adapter}
    />
  )}
/>;
```

`dockSlot` puts cards above the composer; wrap them in `ChatDock` (`header`, body, `footer`) and set `dockBlocking` to hide the composer while they wait. The composer stays mounted, so its draft survives. A waiting `question` or approval docks only when its tool sets `position: 'composer'` (the manifest's `composerTools`); its component then gets `placement: 'composer'` and the composer hides until it's answered. Otherwise it stays as a card in the conversation, the composer stays live with the placeholder "Answer above, or add a follow-up", a send queues and never answers it, Esc never declines, and the jump-to-latest button becomes a "Waiting for your answer" pill while the card is off screen.

Register `/` commands (`ComposerCommand`) and `@` mention sources (`MentionSource`) with `ChatProvider commands={…} mentionSources={…}`; `/id rest` runs a command that takes `arguments`, and a mention chip is sent as `@label` text plus a `data-mention` part. `onBeforeSubmit({ text, mentions, attachments })` runs before each send, except a send queued mid-turn or while a question or approval waits; return `true` to handle it yourself (text clears, attachments stay). Mid-turn, Enter or the **Queue message** button adds the prompt to a strip above the composer, with Edit and Remove; entries run one at a time after a normal turn end, and Stop, an error or a chat switch pauses them until **Send now**. Set `queue: true` on a command to queue it mid-turn as its `/` text; other commands run at once. An adapter with `steerMessage(chatId, message)` also gets **Steer**, which hands a queued message to the running turn; render the `data-steered` part it streams back with `SteeredPart` (`SteeredPartData`). Composer features (`ComposerFeature`, `defaultComposerFeatures`) are Lexical plugins; import Lexical from `@frogbotai/ui/lexical`. `ModelSelector` takes `open` and `onOpenChange` so a command can open it, and `matchesModelSearch`, `normalizeModelSearch` and `compactModelSearch` from `@frogbotai/ui/chat` match like its search.

`AgentSelector` reads available agents from `ChatProvider`. `ModelSelector` and `ToolSelector` only manage caller-supplied client state; they do not change the server model or server tool access.

## Lower-level components

Import public primitives from `@frogbotai/ui/chat`, including `ChatShell`, `Composer`, `MessageList`, `Message`, `MessagePart`, `Markdown`, and `ToolPart`. Prefer `Chat` unless the application needs to own message loading, transport, and composition.

Unregistered tools render as a closed row (name, input summary, status) that opens to the input and output, with MCP `{ type: 'image', data, mimeType }` content shown as images. Register `data-<kind>` part renderers with `ChatProvider dataRenderers={[{ kind, render }]}`; `CompactionPart` renders `data-compaction` (`CompactionPartData`) and is not registered by default.

Register custom tool and artifact rendering through the public `@frogbotai/ui/chat/tools` and `@frogbotai/ui/chat/artifacts` entry points. Keep registrations in the client graph that renders the conversation.
