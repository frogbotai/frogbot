import type { AdminViewServerProps } from 'frogbot';

import { builderFields } from '../builder/FormBuilderField.js';
import { FORMS_SLUG, RUNTIME_KEY } from '../collection.js';
import { DEFAULT_UPLOAD_LIMITS } from '../definition.js';
import type { FormsRuntime } from '../lookup.js';
import { FormPreview } from './FormPreview.js';

/**
 * The Live Preview frame of `forms` at `/forms-preview`, without the admin's chrome. It is not
 * found for anyone who can't create or update forms, since it lists the target collections' fields.
 */
export async function FormPreviewView(props: AdminViewServerProps) {
  const { initPageResult } = props;
  const access = initPageResult.permissions?.collections?.[FORMS_SLUG];

  if (!access?.create && !access?.update) return props.server.notFound();

  const { req } = initPageResult;
  const runtime = req.frogbot.collections[FORMS_SLUG]?.config.custom?.[RUNTIME_KEY] as
    FormsRuntime | undefined;

  return (
    <FormPreview
      fields={await builderFields(req)}
      limits={runtime?.uploads ?? DEFAULT_UPLOAD_LIMITS}
    />
  );
}
