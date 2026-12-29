import { ValidationError } from 'payload';

import type { MapVectorField } from '../../database/types.js';
import { fromPayloadField, toPayloadField } from '../../seams/config.js';
import { validateVector } from '../validations.js';
import type { Field, JSONField, JSONSchemaTransform, VectorField } from './types.js';

type SanitizeVectorFieldArgs = {
  block?: string;
  collection?: string;
  field: VectorField;
  mapVectorField?: MapVectorField;
  owner: string;
  path: string;
};

export function sanitizeVectorField({
  block,
  collection,
  field,
  mapVectorField,
  owner,
  path,
}: SanitizeVectorFieldArgs): Field {
  const { dimensions, validate, ...rest } = field;

  if (!Number.isSafeInteger(dimensions) || dimensions <= 0) {
    throw new Error(
      `[frogbot] Vector field '${path}' in ${owner} requires positive integer dimensions.`,
    );
  }

  const existingCustom = field.custom ?? {};
  const frogbot = existingCustom.frogbot;

  const vectorValidate: JSONField['validate'] = async (value, options) => {
    const result = validateVector(value, dimensions, Boolean(options.required));

    if (result !== true) return result;

    return validate ? validate(value as number[] | null | undefined, options) : true;
  };

  const vectorSchema: JSONSchemaTransform = ({ jsonSchema }) => ({
    ...jsonSchema,
    type: field.required ? 'array' : ['array', 'null'],
    items: { type: 'number' },
  });

  const validateStoredVector: NonNullable<
    NonNullable<JSONField['hooks']>['beforeChange']
  >[number] = ({ path: fieldPath, value }) => {
    const result = validateVector(value, dimensions, false);

    if (result !== true) {
      throw new ValidationError({
        ...(collection ? { collection } : {}),
        errors: [{ message: result, path: fieldPath.join('.') }],
      });
    }
  };

  const lowered: JSONField = {
    ...rest,
    type: 'json',
    validate: vectorValidate,
    custom: {
      ...existingCustom,
      frogbot: {
        ...(frogbot && typeof frogbot === 'object' ? frogbot : {}),
        vector: { dimensions },
      },
    },
    hooks: {
      ...field.hooks,
      beforeChange: [...(field.hooks?.beforeChange ?? []), validateStoredVector],
    },
    jsonSchema: [...(field.jsonSchema ?? []), vectorSchema],
  };

  if (!mapVectorField) return lowered;

  return fromPayloadField(
    mapVectorField({ collection, block, dimensions, field: toPayloadField(lowered), path }),
  );
}
