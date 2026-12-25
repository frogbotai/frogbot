import type { Problem } from '@frogbotai/protocol';

import { isFiles } from './files.js';
import type { FormDefinition, FormFieldError, FormSubmitResponse, FormValue } from './types.js';

export const FAILED = 'Something went wrong. Try again.';

function readParams(names: string[]): Record<string, string> {
  if (typeof window === 'undefined') return {};

  const search = new URLSearchParams(window.location.search);

  return Object.fromEntries(
    names.flatMap((name) => {
      const value = search.get(name);

      return value ? [[name, value]] : [];
    }),
  );
}

async function post(
  url: string,
  body: unknown,
  files: [string, File[]][],
): Promise<FormSubmitResponse> {
  let init: RequestInit;

  if (files.length) {
    const form = new FormData();

    form.set('_payload', JSON.stringify(body));

    for (const [key, list] of files) for (const file of list) form.append(key, file);

    init = { method: 'POST', body: form };
  } else {
    init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
  }

  const response = await fetch(url, init);

  return (
    ((await response.json().catch(() => undefined)) as FormSubmitResponse | undefined) ?? {
      code: 'internal',
      title: FAILED,
      status: response.status,
      detail: FAILED,
      retryable: false,
      type: '',
      errors: [],
    }
  );
}

/** Posts the shown answers, as form data when files are attached. A reply that isn't JSON becomes a problem. */
export function sendAnswers({
  definition,
  shown,
  trap,
  turnstile,
  url,
  values,
}: {
  definition: FormDefinition;
  shown: Set<string>;
  trap: string;
  turnstile?: string;
  url: string;
  values: Record<string, FormValue>;
}): Promise<FormSubmitResponse> {
  const questions = definition.steps.flatMap((step) => step.questions);
  const uploads = new Set(questions.filter(({ type }) => type === 'upload').map(({ key }) => key));
  const answers = Object.entries(values).filter(([key]) => shown.has(key));
  const files = answers.flatMap(([key, value]): [string, File[]][] =>
    uploads.has(key) && isFiles(value) ? [[key, value]] : [],
  );

  return post(
    url,
    {
      data: Object.fromEntries(answers.filter(([key]) => !uploads.has(key))),
      params: readParams(definition.hiddenParams),
      ...(trap ? { honeypot: trap } : {}),
      ...(definition.turnstile ? { turnstile } : {}),
    },
    files,
  );
}

/** The field errors a refused submission carries. */
export function problemFields(problem: Problem): FormFieldError[] {
  return problem.errors.flatMap(
    (entry) =>
      entry.data?.errors?.map(({ path, message }) => ({
        ...(path ? { field: path } : {}),
        message,
      })) ?? [],
  );
}
