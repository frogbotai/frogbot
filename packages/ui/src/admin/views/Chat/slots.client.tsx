'use client';

import type { ComponentType, ReactNode } from 'react';

import type { AgentSelectorProps } from '../../../chat/agent-selector.js';
import type { ChatTitleProps } from '../../../chat/chat-title.js';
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
  beforeModelPicker?: readonly ChatViewSlot[];
  ChatTitle?: ChatViewSlot<ChatTitleProps>;
  composerMenuItems?: readonly ChatViewSlot[];
  MicButton?: ChatViewSlot;
  ModelPicker?: ChatViewSlot<ModelSelectorProps>;
  SendButton?: ChatViewSlot;
};

export function withProps<TProps extends object>(slot: ChatViewSlot<TProps> | undefined) {
  if (!slot) return undefined;

  const { Component, clientProps } = slot;

  return clientProps
    ? (props: TProps) => <Component {...(clientProps as Partial<TProps>)} {...props} />
    : Component;
}

export function renderSlots(slots: readonly ChatViewSlot[] | undefined) {
  if (!slots?.length) return undefined;

  return slots.map(({ Component, clientProps }, index) => (
    <Component key={index} {...clientProps} />
  ));
}
