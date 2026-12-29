'use client';

import { type ComponentType, type ReactNode, useMemo } from 'react';

import type { AgentSelectorProps } from '../../../chat/agent-selector.js';
import type { ChatProps, MessageActionsSlotProps } from '../../../chat/chat.js';
import type { ChatTitleProps } from '../../../chat/chat-title.js';
import type { GreetingProps } from '../../../chat/greeting.js';
import type { ModelSelectorProps } from '../../../chat/model-selector.js';

/** A component from `admin.components.chat`, with the `clientProps` its config gave it. */
export type ChatViewSlot<TProps extends object = object> = {
  Component: ComponentType<TProps>;
  clientProps?: object;
};

/** The admin chat's component slots, from `admin.components.chat`. */
export type ChatViewSlots = {
  AddMenu?: ChatViewSlot<{ children?: ReactNode }>;
  afterAddMenu?: readonly ChatViewSlot[];
  AgentPicker?: ChatViewSlot<AgentSelectorProps>;
  AssistantMessageActions?: ChatViewSlot<MessageActionsSlotProps>;
  beforeModelPicker?: readonly ChatViewSlot[];
  Chat?: ChatViewSlot<ChatProps>;
  ChatTitle?: ChatViewSlot<ChatTitleProps>;
  composerMenuItems?: readonly ChatViewSlot[];
  Greeting?: ChatViewSlot<GreetingProps>;
  MicButton?: ChatViewSlot;
  ModelPicker?: ChatViewSlot<ModelSelectorProps>;
  SendButton?: ChatViewSlot;
  UserMessageActions?: ChatViewSlot<MessageActionsSlotProps>;
};

function withProps<TProps extends object>(slot: ChatViewSlot<TProps> | undefined) {
  if (!slot) return undefined;

  const { Component, clientProps } = slot;

  return clientProps
    ? (props: TProps) => <Component {...(clientProps as Partial<TProps>)} {...props} />
    : Component;
}

/**
 * The single slots as components with their `clientProps` set, the same ones on every render so
 * they keep their state.
 */
export function useChatSlots(slots?: ChatViewSlots) {
  return useMemo(
    () => ({
      AddMenu: withProps(slots?.AddMenu),
      AgentPicker: withProps(slots?.AgentPicker),
      AssistantMessageActions: withProps(slots?.AssistantMessageActions),
      ChatTitle: withProps(slots?.ChatTitle),
      Greeting: withProps(slots?.Greeting),
      MicButton: withProps(slots?.MicButton),
      ModelPicker: withProps(slots?.ModelPicker),
      SendButton: withProps(slots?.SendButton),
      UserMessageActions: withProps(slots?.UserMessageActions),
    }),
    [slots],
  );
}

export function renderSlots(slots: readonly ChatViewSlot[] | undefined) {
  if (!slots?.length) return undefined;

  return slots.map(({ Component, clientProps }, index) => (
    <Component key={index} {...clientProps} />
  ));
}
