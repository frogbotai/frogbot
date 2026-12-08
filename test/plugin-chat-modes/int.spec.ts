import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  APPROVE_PLAN,
  chatModesPlugin,
  PLAN_APPROVED,
  PLAN_CONTEXT,
  PLAN_DENIED,
  STILL_PLANNING,
} from '@frogbotai/plugin-chat-modes';
import type { FrogBotConfig } from 'frogbot';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { StubChatModel } from '../__helpers/shared/StubChatModel.js';
import { startStubChatModel } from '../__helpers/shared/StubChatModel.js';
import { agentSlug, modelPort, otherAgentSlug, toolRuns } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type AgentJSON = {
  status: string;
  chatId: number | string;
  code?: string;
  pending?: Array<{ toolCallId: string; toolName: string; approval?: Record<string, unknown> }>;
};

const call = (name: string, input: unknown = { path: 'a.ts' }) => ({
  id: `call-${name}`,
  name,
  input,
});

function toolResults(model: StubChatModel) {
  return model.requests
    .at(-1)!
    .messages.filter(({ role }) => role === 'tool')
    .map(({ content }) => content);
}

describe('plugin-chat-modes', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'plugin-chat-modes');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  afterEach(() => {
    model.reset();
    toolRuns.length = 0;
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  async function post(route: string, body: unknown) {
    const response = await fetch(`${booted.baseUrl}/api${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: (await response.json()) as AgentJSON };
  }

  const start = (mode: string, prompt = 'Rename the helper.') =>
    post(`/agents/${agentSlug}`, { prompt, mode });

  it('lists plan, build and auto, and gives the agent approve_plan', async () => {
    const response = await fetch(`${booted.baseUrl}/api/agents`);
    const manifest = (await response.json()) as { modes?: unknown };

    expect(manifest.modes).toEqual([
      { value: 'plan', label: 'Plan', icon: 'map' },
      { value: 'build', label: 'Build', icon: 'wrench' },
      { value: 'auto', label: 'Auto', icon: 'bolt' },
    ]);

    model.respond({ text: 'Hi.' });

    await start('build', 'Hello');

    expect(model.requests[0]?.tools?.map(({ function: tool }) => tool.name)).toContain(
      APPROVE_PLAN,
    );
  });

  it('plans with read tools only and the plan reminder, then switches to build on approval', async () => {
    model.respond({
      toolCalls: [call('read_file'), call('write_file'), call('delete_file')],
    });

    model.respond({ toolCalls: [call(APPROVE_PLAN, { plan: '1. Rename it.' })] });

    const paused = await start('plan');

    expect(JSON.stringify(model.requests[0]?.messages)).toContain(PLAN_CONTEXT);
    expect(toolResults(model)).toEqual([
      expect.stringContaining('read_file a.ts'),
      expect.stringContaining(PLAN_DENIED),
      expect.stringContaining(PLAN_DENIED),
    ]);
    expect(paused.body.status).toBe('awaiting-input');
    expect(paused.body.pending).toEqual([
      expect.objectContaining({
        toolName: APPROVE_PLAN,
        approval: { reason: 'Approve the plan and start building?', switchMode: 'build' },
      }),
    ]);

    model.respond({ toolCalls: [call('write_file')] });

    const building = await post(`/agents/${agentSlug}/chats/${paused.body.chatId}/settle`, {
      toolCallId: `call-${APPROVE_PLAN}`,
      approved: true,
      mode: 'build',
    });

    expect(building.body.status).toBe('awaiting-input');
    expect(building.body.pending?.map(({ toolName }) => toolName)).toEqual(['write_file']);
    expect(toolResults(model).at(-1)).toContain(PLAN_APPROVED);
    expect(toolRuns).toEqual([{ tool: 'read_file', mode: 'plan' }]);
  });

  it('keeps plan mode when the person approves without switching', async () => {
    model.respond({ toolCalls: [call(APPROVE_PLAN, { plan: '1. Rename it.' })] });

    const paused = await start('plan');

    model.respond({ text: 'Refining.' });

    const kept = await post(`/agents/${agentSlug}/chats/${paused.body.chatId}/settle`, {
      toolCallId: `call-${APPROVE_PLAN}`,
      approved: true,
    });

    expect(kept.body.status).toBe('completed');
    expect(toolResults(model).at(-1)).toContain(STILL_PLANNING);
  });

  it('runs tools that ask in auto, but never one marked required', async () => {
    model.respond({ toolCalls: [call('write_file')] }, { toolCalls: [call('delete_file')] });

    const paused = await start('auto');

    expect(toolRuns).toEqual([{ tool: 'write_file', mode: 'auto' }]);
    expect(paused.body.pending?.map(({ toolName }) => toolName)).toEqual(['delete_file']);
  });

  it('leaves tools as they are in build, where approve_plan runs unasked', async () => {
    model.respond(
      { toolCalls: [call(APPROVE_PLAN, { plan: '1. Go.' })] },
      { toolCalls: [call('write_file')] },
    );

    const paused = await start('build');

    expect(toolResults(model)).toEqual([expect.stringContaining(PLAN_APPROVED)]);
    expect(JSON.stringify(model.requests[0]?.messages)).not.toContain(PLAN_CONTEXT);
    expect(paused.body.pending?.map(({ toolName }) => toolName)).toEqual(['write_file']);
  });

  it('leaves agents outside its agents option alone in plan mode', async () => {
    model.respond({ toolCalls: [call('write_file')] }, { text: 'Written.' });

    const done = await post(`/agents/${otherAgentSlug}`, { prompt: 'Write it.', mode: 'plan' });

    expect(done.body.status).toBe('completed');
    expect(JSON.stringify(model.requests[0]?.messages)).not.toContain(PLAN_CONTEXT);
    expect(model.requests[0]?.tools?.map(({ function: tool }) => tool.name)).not.toContain(
      APPROVE_PLAN,
    );
    expect(toolRuns).toEqual([{ tool: 'write_file', mode: 'plan' }]);
  });

  it('refuses a mode clash, an unknown agent and a taken tool name at config time', () => {
    const base = {
      agents: [{ slug: 'a', tools: [] }],
      ai: { providers: {} },
      collections: [],
    } as unknown as FrogBotConfig;

    expect(() =>
      chatModesPlugin()({
        ...base,
        ai: { providers: {}, chat: { modes: [{ value: 'plan', label: 'P' }] } },
      }),
    ).toThrow("ai.chat.modes already has a 'plan' mode.");
    expect(() => chatModesPlugin()({ ...base, ai: undefined })).toThrow('needs `ai` configured');
    expect(() => chatModesPlugin({ agents: ['b'] })(base)).toThrow(
      'agents names "b", which isn\'t an agent.',
    );
    expect(() =>
      chatModesPlugin()({
        ...base,
        agents: [{ slug: 'a', tools: [{ slug: APPROVE_PLAN }] }],
      } as unknown as FrogBotConfig),
    ).toThrow(`agent "a" already has a tool named "${APPROVE_PLAN}".`);
  });
});
