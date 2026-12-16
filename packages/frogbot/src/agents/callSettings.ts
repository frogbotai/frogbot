import type { generateText } from 'ai';

import { toProviderOptions } from '../ai/operations/options.js';
import { resolveModelOutputLimit, resolveThinkingNamespace } from '../ai/reasoning.js';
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

function deepMerge(under: unknown, over: unknown): unknown {
  if (!isRecord(under) || !isRecord(over)) return over === undefined ? under : over;

  return Object.fromEntries(
    [...new Set([...Object.keys(under), ...Object.keys(over)])].map((key) => [
      key,
      deepMerge(under[key], over[key]),
    ]),
  );
}

function mergeProviderOptions(...layers: ProviderOptions[]): ProviderOptions {
  return layers.reduce<ProviderOptions>(
    (merged, layer) => deepMerge(merged, layer) as ProviderOptions,
    {},
  );
}

function withoutAmazonBedrock(options: ProviderOptions): ProviderOptions {
  const { amazonBedrock, ...rest } = options;

  if (amazonBedrock === undefined) return options;

  return { ...rest, bedrock: deepMerge(rest.bedrock, amazonBedrock) as ProviderOptions[string] };
}

function thinkingBudget(value: unknown): number {
  return isRecord(value) && value.type !== 'disabled' && typeof value.budgetTokens === 'number'
    ? value.budgetTokens
    : 0;
}

/**
 * The call settings for one step of an agent's run: the agent's own settings, with
 * `maxOutputTokens` lowered so that it and the thinking budget the picked model reads fit the
 * model's output limit. The agent's `providerOptions` (with `amazonBedrock` folded into
 * `bedrock`) go over the model's default reasoning and under the step's built options, deep
 * merged so the later layer wins per leaf key.
 */
export function agentCallSettings({
  agent,
  config,
  model,
  defaults = {},
  providerOptions,
}: {
  agent: AgentCallSettings;
  config: SanitizedAIConfig;
  model: string;
  /** Options the agent's own override: the model's default reasoning when none was picked. */
  defaults?: ProviderOptions;
  /** Options that override the agent's own: the picked reasoning and the prompt cache key. */
  providerOptions: ProviderOptions;
}): StepCallSettings {
  const own = withoutAmazonBedrock(toProviderOptions(agent.providerOptions) ?? {});
  const merged = mergeProviderOptions(defaults, own, providerOptions);

  const limit =
    agent.maxOutputTokens === undefined ? undefined : resolveModelOutputLimit({ config, model });

  const namespace = resolveThinkingNamespace({ config, model });
  const budget =
    namespace === 'anthropic'
      ? thinkingBudget(merged.anthropic?.thinking)
      : namespace === 'bedrock'
        ? thinkingBudget(merged.bedrock?.reasoningConfig)
        : 0;

  const cap = limit === undefined ? undefined : limit - budget > 0 ? limit - budget : limit;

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
