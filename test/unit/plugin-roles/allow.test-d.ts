import type { Access, AgentAccess, FieldAccess, FrogBotRequest, ToolAccess } from 'frogbot';
import type { Where } from 'payload';
import { expectTypeOf } from 'vitest';

import {
  allow,
  getRoles,
  type RoleResolver,
  type RoleSlug,
} from '../../../packages/plugins/plugin-roles/src/index.js';

const booleanAccess = allow('member', ({ data, id, req }) => Boolean(data || id || req.user));
const ownAccess = allow({ role: 'member', own: 'owner' });
const whereAccess = allow((): Where => ({ owner: { exists: true } }));

expectTypeOf(booleanAccess).toMatchTypeOf<Access>();
expectTypeOf(booleanAccess).toMatchTypeOf<FieldAccess>();
expectTypeOf(booleanAccess).toMatchTypeOf<AgentAccess>();
expectTypeOf(booleanAccess).toMatchTypeOf<ToolAccess>();

const agentAccess: AgentAccess = allow('member');
const toolAccess: ToolAccess = allow('member', ({ req }) => Boolean(req.user));
const asyncResolver: RoleResolver = () => Promise.resolve(['member']);
const syncResolver: RoleResolver = () => ['member'];

expectTypeOf(agentAccess).toEqualTypeOf<AgentAccess>();
expectTypeOf(toolAccess).toEqualTypeOf<ToolAccess>();
expectTypeOf(asyncResolver).toEqualTypeOf<RoleResolver>();
expectTypeOf(syncResolver).toEqualTypeOf<RoleResolver>();
expectTypeOf(getRoles).returns.resolves.toEqualTypeOf<readonly RoleSlug[]>();
expectTypeOf(ownAccess).toMatchTypeOf<Access>();
expectTypeOf(whereAccess).toMatchTypeOf<Access>();

// @ts-expect-error Where results are invalid for field access.
const ownField: FieldAccess = ownAccess;
// @ts-expect-error Where results are invalid for agent access.
const ownAgent: AgentAccess = ownAccess;
// @ts-expect-error Where-returning functions are invalid for field access.
const whereField: FieldAccess = whereAccess;
// @ts-expect-error Where-returning functions are invalid for agent access.
const whereAgent: AgentAccess = whereAccess;
// @ts-expect-error Where results are invalid for tool access.
const ownTool: ToolAccess = ownAccess;

expectTypeOf(ownField).toEqualTypeOf<FieldAccess>();
expectTypeOf(ownAgent).toEqualTypeOf<AgentAccess>();
expectTypeOf(whereField).toEqualTypeOf<FieldAccess>();
expectTypeOf(whereAgent).toEqualTypeOf<AgentAccess>();
expectTypeOf(ownTool).toEqualTypeOf<ToolAccess>();
expectTypeOf<FrogBotRequest>().toMatchTypeOf<Parameters<typeof booleanAccess>[0]['req']>();
