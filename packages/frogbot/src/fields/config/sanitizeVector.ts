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
import { assertNoTypescriptSchema } from './sanitizeTypescriptSchema.js';
import type { Field, JSONField, JSONSchemaTransform, UploadField, VectorField } from './types.js';

type VectorOwner =
  { block?: undefined; collection: string } | { block: string; collection?: undefined };

type SanitizeVectorFieldsArgs = VectorOwner & {
  fields: readonly Field[];
  locked?: boolean;
  partlyLocked?: boolean;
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

function ownReadOnly(field: Field): boolean | undefined {
  return ('admin' in field ? (field.admin as ReadOnlyAdmin | undefined) : undefined)?.readOnly;
}

function isLocked(field: Field, lockedParent: boolean): boolean {
  const readOnly = ownReadOnly(field);

  return readOnly === false ? false : lockedParent || readOnly === true;
}

function withReadOnlyField(field: Field, lockedParent: boolean, args: SanitizeVectorFieldsArgs) {
  if (!READ_ONLY_FIELD_TYPES.has(field.type)) return field;

  if (args.partlyLocked && ownReadOnly(field) === undefined) return field;

  const admin = ('admin' in field ? field.admin : undefined) as ReadOnlyAdmin | undefined;

  if (admin?.components?.Field !== undefined) return field;

  const custom = admin?.custom ?? {};
  const frogbot = custom.frogbot;
  const lockedByParent = lockedParent && ownReadOnly(field) === undefined;

  return {
    ...field,
    admin: {
      ...admin,
      components: { ...admin?.components, Field: READ_ONLY_FIELD_PATH },
      custom: {
        ...custom,
        frogbot: {
          ...(frogbot && typeof frogbot === 'object' ? frogbot : {}),
          ...(lockedByParent ? { lockedByParent: true } : {}),
          readOnlyField: true,
        },
      },
    },
  } as Field;
}

export const LARGE_PREVIEW_CLASS = 'fb-upload-preview--large';

function sanitizeUploadPreview(field: UploadField): Field {
  const { cellTitle, preview, ...rest } = field;

  if (preview !== 'large' && cellTitle !== false) return rest;

  const admin: NonNullable<UploadField['admin']> = { ...rest.admin };

  if (preview === 'large') {
    admin.className = [admin.className, LARGE_PREVIEW_CLASS].filter(Boolean).join(' ');
  }

  if (cellTitle === false) {
    const frogbot = admin.custom?.frogbot;

    admin.custom = {
      ...admin.custom,
      frogbot: { ...(frogbot && typeof frogbot === 'object' ? frogbot : {}), cellTitle: false },
    };
  }

  return { ...rest, admin } as Field;
}

function sanitizeFields(
  args: SanitizeVectorFieldsArgs,
  parent: string,
  repeated: boolean,
  lockedParent = false,
): Field[] {
  return args.fields.map((input) => {
    const path = 'name' in input ? joinPath(parent, input.name) : parent;

    assertNoTypescriptSchema({ ...args, field: input, path });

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
      return withReadOnlyField(sanitizeOptionColors({ ...args, field, path }), lockedParent, args);
    }

    if (field.type === 'json') return sanitizeJSONSchemaTransforms(field);

    if (field.type === 'checkbox' || field.type === 'date') {
      return withReadOnlyField(withFieldCell(field), lockedParent, args);
    }

    if (field.type === 'upload') return withFieldCell(sanitizeUploadPreview(field));

    if (field.type === 'relationship') {
      return withReadOnlyField(withFieldCell(field), lockedParent, args);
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
        tabs: field.tabs.map((tab) => {
          const name = 'name' in tab && tab.name ? tab.name : '';
          const label = typeof tab.label === 'string' ? tab.label : 'tab';

          assertNoTypescriptSchema({ ...args, field: tab, path: joinPath(parent, name || label) });

          return {
            ...tab,
            fields: sanitizeFields(
              { ...args, fields: tab.fields },
              joinPath(parent, name),
              repeated,
              isLocked(field, lockedParent),
            ),
          };
        }),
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

    return withReadOnlyField(field, lockedParent, args);
  });
}

export function sanitizeVectorFields(args: SanitizeVectorFieldsArgs): Field[] {
  return sanitizeFields(args, '', args.block !== undefined, args.locked === true);
}

type BlockUse = { editable: boolean; locked: boolean };

function collectBlockUses(
  fields: readonly Field[],
  lockedParent: boolean,
  visit: (slug: string, locked: boolean) => void,
) {
  for (const field of fields) {
    const locked = isLocked(field, lockedParent);

    if ('fields' in field && Array.isArray(field.fields)) {
      collectBlockUses(field.fields, locked, visit);
    }

    if (field.type === 'tabs') {
      for (const tab of field.tabs) collectBlockUses(tab.fields, locked, visit);
    }

    if (field.type === 'blocks') {
      for (const block of field.blocks) {
        if (typeof block === 'string') visit(block, locked);
        else collectBlockUses(block.fields, locked, visit);
      }
    }
  }
}

/**
 * Where each config block is used: under a read-only container, outside one, or both. Payload hands
 * a block's fields no read-only flag from the parent, so a block locked everywhere carries the lock
 * as a marker, and one locked in some places only keeps Payload's own inputs, which take the flag
 * in the browser.
 */
export function getBlockUses({
  blocks = [],
  fieldLists,
}: {
  blocks?: readonly { fields: readonly Field[]; slug: string }[];
  fieldLists: readonly (readonly Field[])[];
}): Map<string, BlockUse> {
  const uses = new Map<string, BlockUse>();
  const fieldsOf = new Map(blocks.map((block) => [block.slug, block.fields]));

  const visit = (slug: string, locked: boolean) => {
    const use = uses.get(slug) ?? { editable: false, locked: false };
    const key = locked ? 'locked' : 'editable';

    if (use[key]) return;

    uses.set(slug, { ...use, [key]: true });

    const fields = fieldsOf.get(slug);

    if (fields) collectBlockUses(fields, locked, visit);
  };

  for (const fields of fieldLists) collectBlockUses(fields, false, visit);

  return uses;
}
