import type { SanitizedCollectionConfig, Where } from 'payload';
import { executeAccess, Forbidden } from 'payload';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';
import { describeSearchIndex, searchFilterUnsupported } from './errors.js';
import type { SearchIndexDescriptor } from './types.js';

const operators = new Set([
  'equals',
  'not_equals',
  'in',
  'not_in',
  'exists',
  'greater_than',
  'greater_than_equal',
  'less_than',
  'less_than_equal',
]);

const manyOperators = new Set(['equals', 'in']);

function validValue(
  type: SearchIndexDescriptor['filterFields'][string]['type'],
  value: unknown,
): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value) && (type === 'number' || type === 'id');
  }

  if (typeof value === 'string') {
    return type === 'string' || type === 'date' || type === 'id';
  }

  return typeof value === 'boolean' && type === 'boolean';
}

function validateWhere(
  where: unknown,
  index: SearchIndexDescriptor,
  label: string,
  trusted: boolean,
): asserts where is Where {
  if (!where || typeof where !== 'object' || Array.isArray(where)) {
    throw searchFilterUnsupported(`${label} requires an object where predicate.`);
  }

  for (const [path, constraint] of Object.entries(where)) {
    if (path === 'and' || path === 'or') {
      if (!Array.isArray(constraint) || !constraint.length) {
        throw searchFilterUnsupported(`${label} requires a non-empty ${path} predicate.`);
      }

      for (const item of constraint) validateWhere(item, index, label, trusted);

      continue;
    }

    const field = Object.hasOwn(index.filterFields, path) ? index.filterFields[path] : undefined;

    if (!field || (field.hidden && !trusted)) {
      throw searchFilterUnsupported(`${label} cannot filter path '${path}'.`);
    }

    if (
      !constraint ||
      typeof constraint !== 'object' ||
      Array.isArray(constraint) ||
      !Object.keys(constraint).length
    ) {
      throw searchFilterUnsupported(`${label} requires operators on '${path}'.`);
    }

    for (const [operator, value] of Object.entries(constraint)) {
      const isList = operator === 'in' || operator === 'not_in';

      if (
        !(field.many ? manyOperators : operators).has(operator) ||
        (operator === 'exists' && typeof value !== 'boolean') ||
        (isList &&
          (!Array.isArray(value) ||
            !value.length ||
            value.some((item) => !validValue(field.type, item)))) ||
        (!isList && operator !== 'exists' && !validValue(field.type, value)) ||
        (operator.includes('than') && (field.type === 'boolean' || field.type === 'id'))
      ) {
        throw searchFilterUnsupported(`${label} cannot filter '${path}' with '${operator}'.`);
      }
    }
  }
}

/** Leaves out trashed documents, and drafts unless `draft` asks for them. */
export function visibilityClauses(collection: SanitizedCollectionConfig, draft: boolean): Where[] {
  return [
    ...(collection.trash ? [{ deletedAt: { exists: false } }] : []),
    ...(collection.versions?.drafts && !draft ? [{ _status: { equals: 'published' } }] : []),
  ];
}

export async function resolveSearchPredicate({
  collection,
  index,
  where,
  req,
  overrideAccess,
  draft,
}: {
  collection: SanitizedCollectionConfig;
  index: SearchIndexDescriptor;
  where?: Where;
  req: FrogBotRequest;
  overrideAccess: boolean;
  draft: boolean;
}): Promise<Where> {
  const access = overrideAccess
    ? true
    : await executeAccess(
        { req: toPayloadRequest(req), slug: collection.slug },
        collection.access.read,
      );

  if (!access) throw new Forbidden(req.t);

  const label = describeSearchIndex(collection.slug, index.name);
  const clauses: Where[] = [];

  if (where) {
    validateWhere(where, index, label, false);
    clauses.push(where);
  }

  if (typeof access === 'object') {
    validateWhere(access, index, label, true);
    clauses.push(access);
  }

  clauses.push(...visibilityClauses(collection, draft));

  return clauses.length ? { and: clauses } : {};
}
