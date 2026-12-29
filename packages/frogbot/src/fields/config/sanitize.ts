import { json as validateJSON } from 'payload/shared';

import type { MapVectorField } from '../../database/types.js';
import {
  checkAutonumber,
  getAutonumberKind,
  type OnAutonumber,
  type OnAutonumberKey,
} from './checkAutonumber.js';
import { withFieldCell } from './fieldCell.js';
import { joinPath } from './joinPath.js';
import { type BlockLock, isLocked, withReadOnlyField } from './readOnly.js';
import { sanitizeDescriptionAppearance } from './sanitizeDescriptionAppearance.js';
import { sanitizeOptionColors } from './sanitizeOptionColors.js';
import { assertNoTypescriptSchema } from './sanitizeTypescriptSchema.js';
import { sanitizeVectorField } from './sanitizeVector.js';
import type { Field, JSONField, UploadField } from './types.js';

type SanitizeFieldsArgs = (
  { block?: undefined; collection: string } | { block: string; collection?: undefined }
) & {
  fields: readonly Field[];
  lock?: BlockLock;
  mapVectorField?: MapVectorField;
  onAutonumber?: OnAutonumber;
  onAutonumberKey?: OnAutonumberKey;
};

type WalkFieldsArgs = SanitizeFieldsArgs & { owner: string };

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

const LARGE_PREVIEW_CLASS = 'fb-upload-preview--large';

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

function walkFields(
  args: WalkFieldsArgs,
  parent: string,
  repeated: boolean,
  lockedParent = false,
): Field[] {
  const lock = { lock: args.lock, lockedParent };

  return args.fields.map((input) => {
    const path = 'name' in input ? joinPath(parent, input.name) : parent;

    assertNoTypescriptSchema({ ...args, field: input, path });

    const field = sanitizeDescriptionAppearance({
      ...args,
      field: sanitizeVirtualPath(input),
      path,
    });

    const autonumber = getAutonumberKind(field);

    if (autonumber) {
      checkAutonumber({ ...args, kind: autonumber, parent, path, repeated });

      return field;
    }

    if (field.type === 'vector') {
      return sanitizeVectorField({ ...args, field, path });
    }

    if (field.type === 'select' || field.type === 'radio') {
      return withReadOnlyField(sanitizeOptionColors({ ...args, field, path }), lock);
    }

    if (field.type === 'json') return sanitizeJSONSchemaTransforms(field);

    if (field.type === 'checkbox' || field.type === 'date') {
      return withReadOnlyField(withFieldCell(field), lock);
    }

    if (field.type === 'upload') return withFieldCell(sanitizeUploadPreview(field));

    if (field.type === 'relationship') {
      return withReadOnlyField(withFieldCell(field), lock);
    }

    if (field.type === 'join') return withFieldCell(field);

    if ('fields' in field && Array.isArray(field.fields)) {
      return {
        ...field,
        fields: walkFields(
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
            fields: walkFields(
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
        fields: walkFields(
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

    return withReadOnlyField(field, lock);
  });
}

export function sanitizeFields(args: SanitizeFieldsArgs): Field[] {
  const owner = args.collection ? `collection '${args.collection}'` : `block '${args.block}'`;

  return walkFields({ ...args, owner }, '', args.block !== undefined, args.lock === 'all');
}
