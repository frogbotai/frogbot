import { ValidationError } from 'payload';
import { json as validateJSON } from 'payload/shared';

import type { MapVectorField } from '../../database/types.js';
import { fromPayloadField, toPayloadField } from '../../seams/config.js';
import { validateVector } from '../validations.js';
import { sanitizeDescriptionAppearance } from './sanitizeDescriptionAppearance.js';
import { FIELD_CELL_PATH, sanitizeOptionColors } from './sanitizeOptionColors.js';
import {
  getSystemKind,
  type OnAutonumber,
  type OnAutonumberKey,
  sanitizeSystemKind,
} from './sanitizeSystemKinds.js';
import type { Field, JSONField, JSONSchemaTransform, UploadField, VectorField } from './types.js';

type VectorOwner =
  { block?: undefined; collection: string } | { block: string; collection?: undefined };

type SanitizeVectorFieldsArgs = VectorOwner & {
  fields: readonly Field[];
  inputsOnly?: boolean;
  mapVectorField?: MapVectorField;
  onAutonumber?: OnAutonumber;
  onAutonumberKey?: OnAutonumberKey;
};

type SanitizeVectorFieldArgs = VectorOwner & {
  field: VectorField;
  mapVectorField?: MapVectorField;
  path: string;
};

function joinPath(parent: string, name: string): string {
  return [parent, name].filter(Boolean).join('.');
}

function sanitizeVectorField({
  block,
  collection,
  field,
  mapVectorField,
  path,
}: SanitizeVectorFieldArgs): Field {
  const { dimensions, validate, ...rest } = field;

  if (!Number.isSafeInteger(dimensions) || dimensions <= 0) {
    const owner = collection ? `collection '${collection}'` : `block '${block}'`;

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

type JSONValidate = (value: unknown, options: object) => Promise<string | true> | string | true;

function sanitizeJSONSchemaTransforms(field: JSONField): JSONField {
  if (!Array.isArray(field.jsonSchema)) return field;

  const validate = (field.validate ?? validateJSON) as JSONValidate;

  return {
    ...field,
    validate: (value, options) => validate(value, { ...options, jsonSchema: undefined }),
  };
}

function sanitizeVirtualPath(field: Field): Field {
  if (!('virtual' in field) || typeof field.virtual !== 'string') return field;

  return withFieldCell(field);
}

function withFieldCell<T extends Field>(field: T): T {
  const admin = ('admin' in field ? field.admin : undefined) as
    { components?: { Cell?: unknown } } | undefined;

  if (admin?.components?.Cell) return field;

  return {
    ...field,
    admin: { ...admin, components: { ...admin?.components, Cell: FIELD_CELL_PATH } },
  };
}

export const READ_ONLY_FIELD_PATH = '@frogbotai/ui/admin#ReadOnlyField';

const READ_ONLY_FIELD_TYPES = new Set<Field['type']>([
  'checkbox',
  'date',
  'email',
  'number',
  'radio',
  'relationship',
  'select',
  'text',
  'textarea',
]);

type ReadOnlyAdmin = {
  components?: { Field?: unknown };
  custom?: Record<string, unknown>;
  readOnly?: boolean;
};

function isLocked(field: Field, lockedParent: boolean): boolean {
  const readOnly = ('admin' in field ? (field.admin as ReadOnlyAdmin | undefined) : undefined)
    ?.readOnly;

  return readOnly === false ? false : lockedParent || readOnly === true;
}

function withReadOnlyField(field: Field, lockedParent: boolean, inputsOnly?: boolean): Field {
  if (inputsOnly || !READ_ONLY_FIELD_TYPES.has(field.type)) return field;

  const admin = ('admin' in field ? field.admin : undefined) as ReadOnlyAdmin | undefined;

  if (admin?.components?.Field !== undefined) return field;

  const custom = admin?.custom ?? {};
  const frogbot = custom.frogbot;

  return {
    ...field,
    admin: {
      ...admin,
      ...(isLocked(field, lockedParent) ? { readOnly: true } : {}),
      components: { ...admin?.components, Field: READ_ONLY_FIELD_PATH },
      custom: {
        ...custom,
        frogbot: {
          ...(frogbot && typeof frogbot === 'object' ? frogbot : {}),
          readOnlyField: true,
        },
      },
    },
  } as Field;
}

export const LARGE_PREVIEW_CLASS = 'fb-upload-preview--large';

function sanitizeUploadPreview(field: UploadField): Field {
  const { preview, ...rest } = field;

  if (preview !== 'large') return rest;

  const className = [rest.admin?.className, LARGE_PREVIEW_CLASS].filter(Boolean).join(' ');

  return { ...rest, admin: { ...rest.admin, className } } as Field;
}

function sanitizeFields(
  args: SanitizeVectorFieldsArgs,
  parent: string,
  repeated: boolean,
  lockedParent = false,
): Field[] {
  return args.fields.map((input) => {
    const path = 'name' in input ? joinPath(parent, input.name) : parent;
    const field = sanitizeDescriptionAppearance({
      ...args,
      field: sanitizeVirtualPath(input),
      path,
    });

    const systemKind = getSystemKind(field);

    if (systemKind) {
      return sanitizeSystemKind({ ...args, ...systemKind, field, parent, path, repeated });
    }

    if (field.type === 'vector') {
      return sanitizeVectorField({ ...args, field, path });
    }

    if (field.type === 'select' || field.type === 'radio') {
      return withReadOnlyField(
        sanitizeOptionColors({ ...args, field, path }),
        lockedParent,
        args.inputsOnly,
      );
    }

    if (field.type === 'json') return sanitizeJSONSchemaTransforms(field);

    if (field.type === 'checkbox' || field.type === 'date') {
      return withReadOnlyField(withFieldCell(field), lockedParent, args.inputsOnly);
    }

    if (field.type === 'upload') return withFieldCell(sanitizeUploadPreview(field));

    if (field.type === 'relationship') {
      return withReadOnlyField(withFieldCell(field), lockedParent, args.inputsOnly);
    }

    if (field.type === 'join') return withFieldCell(field);

    if ('fields' in field && Array.isArray(field.fields)) {
      return {
        ...field,
        fields: sanitizeFields(
          { ...args, fields: field.fields },
          path,
          repeated || field.type === 'array',
          isLocked(field, lockedParent),
        ),
      };
    }

    if (field.type === 'tabs') {
      return {
        ...field,
        tabs: field.tabs.map((tab) => ({
          ...tab,
          fields: sanitizeFields(
            { ...args, fields: tab.fields },
            joinPath(parent, 'name' in tab && tab.name ? tab.name : ''),
            repeated,
            isLocked(field, lockedParent),
          ),
        })),
      };
    }

    if (field.type === 'blocks') {
      const sanitizeBlock = <T extends { fields: Field[]; slug: string }>(block: T): T => ({
        ...block,
        fields: sanitizeFields(
          { ...args, fields: block.fields },
          joinPath(path, block.slug),
          true,
          isLocked(field, lockedParent),
        ),
      });

      return {
        ...field,
        blocks: field.blocks.map((block) =>
          typeof block === 'string' ? block : sanitizeBlock(block),
        ),
      };
    }

    return withReadOnlyField(field, lockedParent, args.inputsOnly);
  });
}

export function sanitizeVectorFields(args: SanitizeVectorFieldsArgs): Field[] {
  return sanitizeFields(args, '', args.block !== undefined);
}

function collectLockedBlocks(fields: readonly Field[], lockedParent: boolean, slugs: Set<string>) {
  for (const field of fields) {
    const locked = isLocked(field, lockedParent);

    if ('fields' in field && Array.isArray(field.fields)) {
      collectLockedBlocks(field.fields, locked, slugs);
    }

    if (field.type === 'tabs') {
      for (const tab of field.tabs) collectLockedBlocks(tab.fields, locked, slugs);
    }

    if (field.type === 'blocks') {
      for (const block of field.blocks) {
        if (typeof block === 'string') {
          if (locked) slugs.add(block);
        } else {
          collectLockedBlocks(block.fields, locked, slugs);
        }
      }
    }
  }
}

/**
 * The config blocks a read-only blocks field names by slug. Payload hands their fields no read-only
 * flag from the parent, so they keep Payload's own inputs, which take it in the browser.
 */
export function getLockedBlockSlugs({
  blocks = [],
  fieldLists,
}: {
  blocks?: readonly { fields: readonly Field[]; slug: string }[];
  fieldLists: readonly (readonly Field[])[];
}): Set<string> {
  const slugs = new Set<string>();

  for (const fields of fieldLists) collectLockedBlocks(fields, false, slugs);

  for (const block of blocks) collectLockedBlocks(block.fields, false, slugs);

  let size = -1;

  while (size !== slugs.size) {
    size = slugs.size;

    for (const block of blocks) {
      if (slugs.has(block.slug)) collectLockedBlocks(block.fields, true, slugs);
    }
  }

  return slugs;
}
