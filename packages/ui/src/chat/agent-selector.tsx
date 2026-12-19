'use client';

import { memo } from 'react';

import BrandFrogBotIcon from '../icons/icons/BrandFrogBotIcon.js';
import { ComposerSelect } from './composer-select.js';
import { useChatProvider } from './provider.js';

export type AgentSelectorProps = {
  selectedAgent: string;
  onAgentChange: (slug: string) => void;
};

export const AgentSelector = memo(function AgentSelector({
  selectedAgent,
  onAgentChange,
}: AgentSelectorProps) {
  const agents = useChatProvider()?.manifest?.agents ?? [];

  return (
    <ComposerSelect
      className="fb-agent-selector"
      value={selectedAgent}
      options={agents
        .filter((agent) => !agent.hidden || agent.slug === selectedAgent)
        .map((agent) => ({
          value: agent.slug,
          label: agent.label,
          icon: 'brand-frog-bot',
          image: agent.profile?.avatar,
        }))}
      onChange={onAgentChange}
    />
  );
});

export type AgentLabelProps = {
  agent: string;
};

/** The agent's avatar and name as plain text, in place of the picker on a page locked to one agent. */
export function AgentLabel({ agent }: AgentLabelProps) {
  const entry = useChatProvider()?.manifest?.agents.find(({ slug }) => slug === agent);
  const avatar = entry?.profile?.avatar;

  return (
    <span className="fb-agent-label">
      {avatar ? (
        <img src={avatar} alt="" className="fb-agent-label__icon fb-agent-label__image" />
      ) : (
        <BrandFrogBotIcon className="fb-agent-label__icon" aria-hidden="true" />
      )}
      <span className="fb-agent-label__name">{entry?.label ?? agent}</span>
    </span>
  );
}
