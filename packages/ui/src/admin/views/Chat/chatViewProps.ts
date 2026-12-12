import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import { type ChatFileViewerConfig, messagesToUIMessages } from 'frogbot';
import type { DocumentViewServerProps, PayloadComponent } from 'payload';
import { getFromImportMap } from 'payload/shared';
import type { ComponentType } from 'react';

import type { ChatDocument } from '../../../chat/adapter.js';
import type { ArtifactKinds, ArtifactViewProps } from '../../../chat/artifacts/types.js';
import type { ChatProps, MessageActionsSlotProps } from '../../../chat/chat.js';
import type { GreetingProps } from '../../../chat/greeting.js';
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
    adminComponents as typeof adminComponents & {
      chat?: {
        AddMenu?: PayloadComponent;
        afterAddMenu?: PayloadComponent[];
        AgentPicker?: PayloadComponent;
        artifactKinds?: Record<string, { Component: PayloadComponent }>;
        AssistantMessageActions?: PayloadComponent;
        beforeModelPicker?: PayloadComponent[];
        Chat?: PayloadComponent;
        ChatTitle?: PayloadComponent;
        composerMenuItems?: PayloadComponent[];
        MicButton?: PayloadComponent;
        ModelPicker?: PayloadComponent;
        SendButton?: PayloadComponent;
        fileViewers?: ChatFileViewerConfig[];
        Greeting?: PayloadComponent;
        toolComponents?: Record<string, Record<string, PayloadComponent>>;
        toolPanels?: Record<string, Record<string, true | 'auto'>>;
        UserMessageActions?: PayloadComponent;
      };
    }
  )?.chat;

  const resolveChatComponent = <TProps extends object>(
    component: NonNullable<typeof chatComponents>['Chat'],
  ) =>
    component
      ? getFromImportMap<ComponentType<TProps>>({
          importMap: payload.importMap,
          PayloadComponent: component,
          schemaPath: '',
        })
      : undefined;

  const ChatComponent = resolveChatComponent<ChatProps>(chatComponents?.Chat);
  const GreetingComponent = resolveChatComponent<GreetingProps>(chatComponents?.Greeting);
  const UserMessageActions = resolveChatComponent<MessageActionsSlotProps>(
    chatComponents?.UserMessageActions,
  );

  const AssistantMessageActions = resolveChatComponent<MessageActionsSlotProps>(
    chatComponents?.AssistantMessageActions,
  );

  const toolRenderersByAgent = Object.fromEntries(
    Object.entries(chatComponents?.toolComponents ?? {}).map(([agent, components]) => [
      agent,
      Object.entries(components).map(([kind, component]) => {
        const panel = chatComponents?.toolPanels?.[agent]?.[kind];

        return {
          kind,
          render: resolveChatComponent<ToolRendererProps>(component),
          ...(panel ? { panel } : {}),
        };
      }) as ToolRenderer[],
    ]),
  );

  const fileViewers = (chatComponents?.fileViewers ?? []).flatMap(
    ({ caps, Component, mime }): FileViewer[] => {
      const component = resolveChatComponent<FileViewerProps>(Component);

      if (!component) {
        payload.logger.warn(
          `[frogbot] The chat file viewer for ${String(mime)} isn't in the import map, so it's left out. Run \`frogbot generate:importmap\`.`,
        );
      }

      return component ? [{ ...(caps ? { caps } : {}), component, mime }] : [];
    },
  );

  const artifactKinds: ArtifactKinds = Object.fromEntries(
    Object.entries(chatComponents?.artifactKinds ?? {}).flatMap(([slug, { Component }]) => {
      const component = resolveChatComponent<ArtifactViewProps<never>>(Component);

      return component ? [[slug, component]] : [];
    }),
  );

  const clientProps = (component: NonNullable<typeof chatComponents>['Chat']) =>
    component && typeof component === 'object' ? component.clientProps : undefined;

  const faviconUrl = (
    payload.config?.admin as { chat?: { faviconUrl?: string | false } } | undefined
  )?.chat?.faviconUrl;

  const graphicsIcon = adminComponents?.graphics?.Icon;
  const graphicsLogo = adminComponents?.graphics?.Logo;
  const chatUser = user as { firstName?: unknown; name?: unknown } | undefined;
  const chatComponentProps = clientProps(chatComponents?.Chat);
  const greetingProps = clientProps(chatComponents?.Greeting);
  const userMessageActionsProps = clientProps(chatComponents?.UserMessageActions);
  const assistantMessageActionsProps = clientProps(chatComponents?.AssistantMessageActions);

  const slot = <TProps extends object>(
    component: PayloadComponent | undefined,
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

    const props = clientProps(component);

    return props ? { Component, clientProps: props } : { Component };
  };

  const slotList = (components: PayloadComponent[] | undefined, name: string) =>
    (components ?? []).flatMap((component) => {
      const resolved = slot(component, name);

      return resolved ? [resolved] : [];
    });

  const slots: ChatViewSlots = Object.fromEntries(
    Object.entries({
      AddMenu: slot(chatComponents?.AddMenu, 'AddMenu'),
      afterAddMenu: slotList(chatComponents?.afterAddMenu, 'afterAddMenu'),
      AgentPicker: slot(chatComponents?.AgentPicker, 'AgentPicker'),
      beforeModelPicker: slotList(chatComponents?.beforeModelPicker, 'beforeModelPicker'),
      ChatTitle: slot(chatComponents?.ChatTitle, 'ChatTitle'),
      composerMenuItems: slotList(chatComponents?.composerMenuItems, 'composerMenuItems'),
      MicButton: slot(chatComponents?.MicButton, 'MicButton'),
      ModelPicker: slot(chatComponents?.ModelPicker, 'ModelPicker'),
      SendButton: slot(chatComponents?.SendButton, 'SendButton'),
    }).filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value !== undefined)),
  );

  const componentProps = {
    ...(ChatComponent ? { ChatComponent } : {}),
    ...(GreetingComponent ? { GreetingComponent } : {}),
    ...(faviconUrl === false ? {} : { faviconTemplate: faviconUrl ?? DEFAULT_FAVICON_URL }),
    ...(fileViewers.length > 0 ? { fileViewers } : {}),
    ...(Object.keys(artifactKinds).length > 0 ? { artifactKinds } : {}),
    ...(UserMessageActions ? { UserMessageActions } : {}),
    ...(AssistantMessageActions ? { AssistantMessageActions } : {}),
    ...(Object.keys(toolRenderersByAgent).length > 0 ? { toolRenderersByAgent } : {}),
    ...(chatComponentProps ? { chatComponentProps } : {}),
    ...(greetingProps ? { greetingProps } : {}),
    ...(graphicsIcon
      ? { icon: RenderServerComponent({ Component: graphicsIcon, importMap: payload.importMap }) }
      : {}),
    ...(graphicsLogo
      ? { logo: RenderServerComponent({ Component: graphicsLogo, importMap: payload.importMap }) }
      : {}),
    ...(userMessageActionsProps ? { userMessageActionsProps } : {}),
    ...(typeof chatUser?.name === 'string'
      ? { userName: chatUser.name }
      : typeof chatUser?.firstName === 'string'
        ? { userName: chatUser.firstName }
        : {}),
    ...(assistantMessageActionsProps ? { assistantMessageActionsProps } : {}),
    ...(Object.keys(slots).length > 0 ? { slots } : {}),
  };

  return componentProps satisfies Partial<ChatViewClientProps>;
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
