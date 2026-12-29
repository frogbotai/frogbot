import type { SelectFn, SelectIncludeType, SelectType } from 'payload';
import { getSelectMode } from 'payload/shared';

import type { Field } from '../../config/types.js';
import { getAIFields } from './hooks.js';
import { aiFieldPaths } from './state.js';

/**
 * Selects each selected AI field's status, error and inputs with it, so list cells keep their
 * state and can offer Generate.
 */
export function withAIFieldSelect(fields: Field[], select?: SelectFn): SelectFn | undefined {
  const aiFields = getAIFields(fields);

  if (!aiFields.length) return select;

  return (args) => {
    const chosen: SelectType | undefined = select?.(args) ?? args.select;

    if (!chosen || getSelectMode(chosen) !== 'include') return chosen;

    const include = chosen as SelectIncludeType;

    const siblings = aiFields
      .filter(({ name }) => include[name])
      .flatMap(({ kind, name }) => [...Object.values(aiFieldPaths(name)), ...kind.inputs]);

    return siblings.length
      ? { ...include, ...Object.fromEntries(siblings.map((path) => [path, true as const])) }
      : chosen;
  };
}
