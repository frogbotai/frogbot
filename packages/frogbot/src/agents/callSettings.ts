import type { generateText } from 'ai';

import { toProviderOptions } from '../ai/operations/options.js';
import { resolveModelOutputLimit } from '../ai/reasoning.js';
import type { SanitizedAIConfig } from '../ai/types.js';
import { isRecord } from '../utilities/isRecord.js';
import type { AgentConfig } from './types.js';

type ProviderOptions = NonNullable<Parameters<typeof generateText>[0]['providerOptions']>;

/** The model call settings an agent sends on every step, flat beside `model`. */
export type AgentCallSettings = Pick<
  AgentConfig,
  'maxOutputTokens' | 'temperature' | 'topP' | 'stopSequences' | 'providerOptions'
>;

type StepCallSettings = Omit<AgentCallSettings, 'providerOptions'> & {
  providerOptions: ProviderOptions;
};

function isNumberAtLeastZero(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function assertAgentCallSettings(agent: AgentConfig): void {
  const fail = (rule: string) => {
    throw new Error(`[frogbot] Agent '${agent.slug}' ${rule}.`);
  };

  const { maxOutputTokens, temperature, topP, stopSequences, providerOptions } = agent;

  if (
    maxOutputTokens !== undefined &&
    !(Number.isInteger(maxOutputTokens) && maxOutputTokens > 0)
  ) {
    fail('maxOutputTokens must be a positive integer');
  }

  if (temperature !== undefined && !isNumberAtLeastZero(temperature)) {
    fail('temperature must be a finite number at or above 0');
  }

  if (topP !== undefined && !(isNumberAtLeastZero(topP) && topP <= 1)) {
    fail('topP must be a number from 0 to 1');
  }

  if (
    stopSequences !== undefined &&
    (!Array.isArray(stopSequences) ||
      stopSequences.length === 0 ||
      stopSequences.some((sequence) => typeof sequence !== 'string' || sequence === ''))
  ) {
    fail('stopSequences must hold at least one non-empty string');
  }

  if (providerOptions !== undefined) {
    const proto: unknown =
      typeof providerOptions === 'object' && providerOptions !== null
        ? Object.getPrototypeOf(providerOptions)
        : undefined;

    if (proto !== Object.prototype && proto !== null) {
      fail('providerOptions must be a plain object');
    }

    try {
      toProviderOptions(providerOptions);
    } catch (error) {
      fail(error instanceof Error ? error.message.replace('[frogbot] ', '') : String(error));
    }
  }
}

function budgetOf(value: unknown): number {
  return isRecord(value) && typeof value.budgetTokens === 'number' ? value.budgetTokens : 0;
}

function thinkingBudget(providerOptions: ProviderOptions): number {
  return Math.max(
    budgetOf(providerOptions.anthropic?.thinking),
    budgetOf(providerOptions.bedrock?.reasoningConfig),
  );
}

/**
 * The call settings for one step of an agent's run: the agent's own settings, with
 * `maxOutputTokens` lowered so that it and any thinking budget fit the picked model's output
 * limit, and the agent's
 * `providerOptions` under the step's built ones, which win per key.
 */
export function agentCallSettings({
  agent,
  config,
  model,
  providerOptions,
}: {
  agent: AgentCallSettings;
  config: SanitizedAIConfig;
  model: string;
  providerOptions: ProviderOptions;
}): StepCallSettings {
  const own = toProviderOptions(agent.providerOptions) ?? {};
  const merged = Object.fromEntries(
    [...new Set([...Object.keys(own), ...Object.keys(providerOptions)])].map((provider) => [
      provider,
      { ...own[provider], ...providerOptions[provider] },
    ]),
  );

  const limit =
    agent.maxOutputTokens === undefined ? undefined : resolveModelOutputLimit({ config, model });

  const cap = limit === undefined ? undefined : Math.max(1, limit - thinkingBudget(merged));

  return {
    ...(agent.maxOutputTokens !== undefined && {
      maxOutputTokens:
        cap === undefined ? agent.maxOutputTokens : Math.min(agent.maxOutputTokens, cap),
    }),
    ...(agent.temperature !== undefined && { temperature: agent.temperature }),
    ...(agent.topP !== undefined && { topP: agent.topP }),
    ...(agent.stopSequences !== undefined && { stopSequences: agent.stopSequences }),
    providerOptions: merged,
  };
}
