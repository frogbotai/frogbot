import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import { type FrogBotComponent, messagesToUIMessages, type RootAdminConfig } from 'frogbot';
import type { BuiltChatComponents } from 'frogbot/internal';
import type { DocumentViewServerProps } from 'payload';
import { getFromImportMap } from 'payload/shared';
import type { ComponentType } from 'react';

import type { ChatDocument } from '../../../chat/adapter.js';
import type { ArtifactKinds, ArtifactViewProps } from '../../../chat/artifacts/types.js';
import { messageSummaries } from '../../../chat/messages.js';
import type { FileViewer, FileViewerProps } from '../../../chat/panel/file-viewers.js';
import type { ToolRenderer, ToolRendererProps } from '../../../chat/tool-registry.js';
import type {
  ChatViewClientProps,
  ChatViewSelection,
  ChatViewSlot,
  ChatViewSlots,
} from './ChatView.client.js';

const DEFAULT_FAVICON_URL = 'https://www.google.com/s2/favicons?domain={host}&sz=32';

export function toInitialChat({
  doc,
  id,
}: {
  doc: DocumentViewServerProps['doc'];
  id: string;
}): ChatDocument {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);

  return {
    id,
    agent: text(doc.agent) ?? '',
    title: text(doc.title),
    channel: text(doc.channel),
    channelLabel: text(doc.channelLabel),
  };
}

type ChatViewPropsArgs = Pick<DocumentViewServerProps, 'payload' | 'user'>;

/** The admin chat's components and slots from `admin.components.chat`, for `ChatViewClient`. */
export function buildChatViewProps({ payload, user }: ChatViewPropsArgs) {
  const adminComponents = payload.config?.admin?.components;
  const chatComponents = (
    adminComponents as typeof adminComponents & { chat?: BuiltChatComponents }
  )?.chat;

  const resolveChatComponent = <TProps extends object>(component: FrogBotComponent | undefined) =>
    component
      ? getFromImportMap<ComponentType<TProps>>({
          importMap: payload.importMap,
          PayloadComponent: component,
          schemaPath: '',
        })
      : undefined;

  const toolRenderersByAgent =
    chatComponents?.toolComponents &&
    Object.fromEntries(
      Object.entries(chatComponents.toolComponents).map(([agent, components]) => [
        agent,
        Object.entries(components).map(([kind, component]) => ({
          kind,
          panel: chatComponents.toolPanels?.[agent]?.[kind],
          render: resolveChatComponent<ToolRendererProps>(component),
        })) as ToolRenderer[],
      ]),
    );

  const fileViewers = chatComponents?.fileViewers?.flatMap(
    ({ caps, Component, mime }): FileViewer[] => {
      const component = resolveChatComponent<FileViewerProps>(Component);

      if (!component) {
        payload.logger.warn(
          `[frogbot] The chat file viewer for ${String(mime)} isn't in the import map, so it's left out. Run \`frogbot generate:importmap\`.`,
        );
      }

      return component ? [{ caps, component, mime }] : [];
    },
  );

  const artifactKinds: ArtifactKinds | undefined =
    chatComponents?.artifactKinds &&
    Object.fromEntries(
      Object.entries(chatComponents.artifactKinds).flatMap(([slug, { Component }]) => {
        const component = resolveChatComponent<ArtifactViewProps<never>>(Component);

        return component ? [[slug, component]] : [];
      }),
    );

  const slot = <TProps extends object>(
    component: FrogBotComponent | undefined,
    name: string,
  ): ChatViewSlot<TProps> | undefined => {
    if (!component) return undefined;

    const Component = resolveChatComponent<TProps>(component);

    if (!Component) {
      payload.logger.warn(
        `[frogbot] admin.components.chat.${name} isn't in the import map, so it's left out. Run \`frogbot generate:importmap\`.`,
      );

      return undefined;
    }

    return {
      Component,
      clientProps: typeof component === 'object' ? component.clientProps : undefined,
    };
  };

  const slotList = (components: FrogBotComponent[] | undefined, name: string) =>
    (components ?? []).flatMap((component) => {
      const resolved = slot(component, name);

      return resolved ? [resolved] : [];
    });

  const slots: ChatViewSlots | undefined = chatComponents && {
    AddMenu: slot(chatComponents.AddMenu, 'AddMenu'),
    afterAddMenu: slotList(chatComponents.afterAddMenu, 'afterAddMenu'),
    AgentPicker: slot(chatComponents.AgentPicker, 'AgentPicker'),
    AssistantMessageActions: slot(
      chatComponents.AssistantMessageActions,
      'AssistantMessageActions',
    ),
    beforeModelPicker: slotList(chatComponents.beforeModelPicker, 'beforeModelPicker'),
    Chat: slot(chatComponents.Chat, 'Chat'),
    ChatTitle: slot(chatComponents.ChatTitle, 'ChatTitle'),
    composerMenuItems: slotList(chatComponents.composerMenuItems, 'composerMenuItems'),
    Greeting: slot(chatComponents.Greeting, 'Greeting'),
    MicButton: slot(chatComponents.MicButton, 'MicButton'),
    ModelPicker: slot(chatComponents.ModelPicker, 'ModelPicker'),
    SendButton: slot(chatComponents.SendButton, 'SendButton'),
    UserMessageActions: slot(chatComponents.UserMessageActions, 'UserMessageActions'),
  };

  const faviconUrl = (payload.config?.admin as RootAdminConfig | undefined)?.chat?.faviconUrl;
  const graphicsIcon = adminComponents?.graphics?.Icon;
  const graphicsLogo = adminComponents?.graphics?.Logo;
  const chatUser = user as { firstName?: unknown; name?: unknown } | undefined;

  return {
    artifactKinds,
    faviconTemplate: faviconUrl === false ? undefined : (faviconUrl ?? DEFAULT_FAVICON_URL),
    fileViewers,
    icon:
      graphicsIcon &&
      RenderServerComponent({ Component: graphicsIcon, importMap: payload.importMap }),
    logo:
      graphicsLogo &&
      RenderServerComponent({ Component: graphicsLogo, importMap: payload.importMap }),
    slots,
    toolRenderersByAgent,
    userName: [chatUser?.name, chatUser?.firstName].find((name) => typeof name === 'string'),
  } satisfies Partial<ChatViewClientProps>;
}

/** An open chat's messages, and the model and effort its latest turn used. */
export async function loadChatThread({
  chatId,
  messagesSlug,
  payload,
  user,
}: ChatViewPropsArgs & { chatId: string; messagesSlug: string }) {
  const [result, latest] = await Promise.all([
    payload.find({
      collection: messagesSlug,
      depth: 0,
      limit: 500,
      overrideAccess: false,
      sort: ['createdAt', 'id'],
      user,
      where: { chat: { equals: chatId } },
    }),
    payload.find({
      collection: messagesSlug,
      depth: 0,
      limit: 1,
      overrideAccess: false,
      sort: ['-createdAt', '-id'],
      user,
      where: {
        and: [
          { chat: { equals: chatId } },
          { role: { equals: 'user' } },
          { status: { not_equals: 'queued' } },
        ],
      },
    }),
  ]);

  const governing = latest.docs[0] as { model?: unknown; reasoning?: unknown } | undefined;

  const initialSelection: ChatViewSelection | undefined =
    typeof governing?.model === 'string'
      ? {
          model: governing.model,
          ...(typeof governing.reasoning === 'string' ? { reasoning: governing.reasoning } : {}),
        }
      : undefined;

  return {
    initialMessages: messagesToUIMessages(
      result.docs.map(({ id, metadata, parts, role }) => ({ id, metadata, parts, role })),
    ),
    initialSelection,
    initialSummaries: messageSummaries(
      result.docs as { summaries?: Record<string, string> | null }[],
    ),
  };
}
