import type { FrogBotRequest } from 'frogbot';
import type { Where } from 'payload';

import { assertListed } from './errors.js';
import { listedRolesForRequest, resolveRequestRoles, resolverForRequest } from './resolve.js';
import type {
  BooleanClause,
  Clause,
  ClauseFunction,
  OwnClause,
  RoleAccessArgs,
  RoleResolver,
} from './types.js';

export const compiledAccess = Symbol('frogbot.compiledAccess');

export type CompiledBinding = {
  booleanOnly?: boolean;
  operation?: string;
  polymorphicOwnFields: ReadonlySet<string>;
  resolver: RoleResolver;
  roles: ReadonlySet<string>;
};

export type CompiledAccess<
  TArgs extends RoleAccessArgs = RoleAccessArgs,
  TResult extends boolean | Where = boolean | Where,
> = ((args: TArgs) => Promise<TResult>) & {
  [compiledAccess]: {
    binding?: CompiledBinding;
    clauses: readonly Clause<TArgs>[];
  };
};

function isOwnClause<TArgs extends RoleAccessArgs>(clause: Clause<TArgs>): clause is OwnClause {
  return typeof clause === 'object';
}

function ownWhere(req: FrogBotRequest, field: string, polymorphic: boolean): Where {
  const user = req.user!;
  const value = polymorphic
    ? {
        relationTo:
          'collection' in user && typeof user.collection === 'string' ? user.collection : undefined,
        value: user.id,
      }
    : user.id;

  return { [field]: { equals: value } };
}

const booleanOnlyKeys = ['agent', 'call', 'model', 'scope', 'siblingData'];

function slugOf(value: unknown): string | undefined {
  const slug = (value as { slug?: unknown } | undefined)?.slug;

  return typeof slug === 'string' ? slug : undefined;
}

function unboundWhere(args: RoleAccessArgs): string {
  const tool = 'tool' in args ? slugOf(args.tool) : undefined;
  if (tool) return `tool '${tool}'`;
  const agent = 'agent' in args ? slugOf(args.agent) : undefined;
  if (agent) return `agent '${agent}'`;

  return 'an access function added after plugin-roles';
}

function requestBinding<TArgs extends RoleAccessArgs>(
  args: TArgs,
  clauses: readonly Clause<TArgs>[],
): CompiledBinding {
  const listed = listedRolesForRequest(args.req);
  if (listed) assertListed(clauses, unboundWhere(args), listed);

  return {
    booleanOnly: booleanOnlyKeys.some((key) => key in args),
    polymorphicOwnFields: new Set(),
    resolver: resolverForRequest(args.req),
    roles: listed ?? new Set(),
  };
}

function compile<TArgs extends RoleAccessArgs, TResult extends boolean | Where>(
  clauses: readonly Clause<TArgs>[],
  binding?: CompiledBinding,
): CompiledAccess<TArgs, TResult> {
  const access = async (args: TArgs): Promise<boolean | Where> => {
    const req = args.req;
    if (!req.user) return false;
    const bound = binding ?? requestBinding(args, clauses);
    const configured = bound.roles;
    let assigned: readonly string[];
    try {
      assigned = await resolveRequestRoles(req, bound.resolver);
    } catch {
      return false;
    }

    const wheres: Where[] = [];

    for (const clause of clauses) {
      if (typeof clause === 'string') {
        if (configured.has(clause) && assigned.includes(clause)) return true;
        continue;
      }

      if (isOwnClause(clause)) {
        if (!configured.has(clause.role) || !assigned.includes(clause.role)) continue;
        if (!binding) continue;
        if (bound.operation === 'create') return true;

        wheres.push(ownWhere(req, clause.own, bound.polymorphicOwnFields.has(clause.own)));

        continue;
      }

      const result = await (clause as ClauseFunction<TArgs>)(args);
      if (result === true) return true;
      if (result !== false && !bound.booleanOnly) wheres.push(result);
    }

    if (wheres.length === 0) return false;
    if (wheres.length === 1) return wheres[0];

    return { or: wheres };
  };

  const compiled = access as CompiledAccess<TArgs, TResult>;
  compiled[compiledAccess] = { binding, clauses };

  return compiled;
}

export function isCompiledAccess(value: unknown): value is CompiledAccess {
  return typeof value === 'function' && compiledAccess in value;
}

export function bindCompiledAccess(
  access: CompiledAccess,
  binding: CompiledBinding,
): CompiledAccess {
  return compile(access[compiledAccess].clauses, binding);
}

export function allow<TArgs extends RoleAccessArgs = RoleAccessArgs>(
  ...clauses: readonly BooleanClause<TArgs>[]
): CompiledAccess<TArgs, boolean>;
export function allow<TArgs extends RoleAccessArgs = RoleAccessArgs>(
  ...clauses: readonly Clause<TArgs>[]
): CompiledAccess<TArgs, boolean | Where>;
export function allow(...clauses: readonly Clause<RoleAccessArgs>[]): CompiledAccess {
  return compile(clauses);
}
