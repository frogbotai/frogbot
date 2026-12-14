import type { DescriptionAppearance, Field } from './types.js';

export const FIELD_DESCRIPTION_LABEL_PATH = '@frogbotai/ui/admin/rsc#FieldDescriptionLabel';

export const NO_FIELD_DESCRIPTION_PATH = '@frogbotai/ui/admin/rsc#NoFieldDescription';

const appearances = new Set<unknown>(['inline', 'tooltip'] satisfies DescriptionAppearance[]);

const labelled = new Set<string>([
  'checkbox',
  'code',
  'date',
  'email',
  'json',
  'number',
  'point',
  'radio',
  'relationship',
  'richText',
  'select',
  'slug',
  'text',
  'textarea',
  'upload',
]);

type DescribedAdmin = {
  components?: Record<string, unknown>;
  description?: unknown;
  descriptionAppearance?: unknown;
};

/**
 * Removes `admin.descriptionAppearance`, which Payload doesn't know, and for `'tooltip'` fills the
 * field's empty `Label` and `Description` slots so the description shows beside the label.
 */
export function sanitizeDescriptionAppearance(field: Field, path: string): Field {
  const admin: DescribedAdmin | undefined = 'admin' in field ? field.admin : undefined;

  if (!admin || !('descriptionAppearance' in admin)) return field;

  const { descriptionAppearance, ...rest } = admin;

  if (descriptionAppearance !== undefined && !appearances.has(descriptionAppearance)) {
    throw new Error(
      `[frogbot] Field '${path}': unknown admin.descriptionAppearance '${String(descriptionAppearance)}'. Use 'inline' or 'tooltip'.`,
    );
  }

  if (descriptionAppearance !== 'tooltip' || !rest.description || !labelled.has(field.type)) {
    return { ...field, admin: rest } as Field;
  }

  return {
    ...field,
    admin: {
      ...rest,
      components: {
        Description: NO_FIELD_DESCRIPTION_PATH,
        Label: FIELD_DESCRIPTION_LABEL_PATH,
        ...rest.components,
      },
    },
  } as Field;
}
