'use client';

import { memo } from 'react';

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
