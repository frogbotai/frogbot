import type { ArrayFieldServerProps, FrogBotRequest } from 'frogbot';

import { FORMS_SLUG, RUNTIME_KEY } from '../collection.js';
import type { FormFieldInfo } from '../definition.js';
import type { FormsRuntime } from '../lookup.js';
import { listQuestionFields } from '../questions.js';
import { FormBuilder } from './FormBuilder.js';

/** Each target collection's question fields, as the save check sees them for this request. */
export async function builderFields(req: FrogBotRequest): Promise<Record<string, FormFieldInfo[]>> {
  const runtime = req.frogbot.collections[FORMS_SLUG]?.config.custom?.[RUNTIME_KEY] as
    FormsRuntime | undefined;

  if (!runtime) return {};

  const lists = await Promise.all(
    [...runtime.targets.values()].map(
      async (target) =>
        [target.slug, await listQuestionFields({ target, targets: runtime.targets, req })] as const,
    ),
  );

  return Object.fromEntries(lists);
}

/** The builder on `forms.steps`: lists each target's question fields and renders the client part. */
export async function FormBuilderField(props: ArrayFieldServerProps) {
  const { clientField, path, permissions, readOnly, schemaPath } = props;

  return (
    <FormBuilder
      field={clientField}
      fields={await builderFields(props.req)}
      path={path}
      permissions={permissions}
      readOnly={readOnly}
      schemaPath={schemaPath}
    />
  );
}
