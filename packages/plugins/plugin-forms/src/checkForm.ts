import { RULE_OPERATORS } from '@frogbotai/ui/forms/rules';
import type { FrogBotRequest } from 'frogbot';

import {
  DEFAULT_UPLOAD_LIMITS,
  fieldRefusal,
  type FormFieldInfo,
  missingRequired,
  type UploadLimits,
  type UploadRules,
  uploadRules,
} from './definition.js';
import { type FormTarget, listQuestionFields } from './questions.js';
import type { FormDocument, FormQuestionConfig, FormQuestionType } from './types.js';
import { checkUploadQuestion, checkUploadTotals } from './uploads.js';

export type FormError = { path: string; message: string };

const PARAM_TYPES = new Set<FormQuestionType>(['email', 'text', 'textarea']);

function isSafeRedirect(url: string): boolean {
  if (url.startsWith('/')) return !url.startsWith('//') && !url.startsWith('/\\');

  return /^https?:\/\/[^\s]+$/i.test(url);
}

function checkRules({
  path,
  question,
  info,
  earlier,
  later,
}: {
  path: string;
  question: FormQuestionConfig;
  info: FormFieldInfo | undefined;
  earlier: Map<string, string>;
  later: Set<string>;
}): FormError[] {
  const rules = question.rules ?? [];
  const errors: FormError[] = [];

  if (question.match && question.match !== 'all' && question.match !== 'any') {
    errors.push({ path: `${path}.match`, message: 'Use all or any.' });
  }

  if (!rules.length) return errors;

  if (info?.required) {
    errors.push({
      path: `${path}.rules`,
      message: `"${question.field}" is required, so it can't have rules: a hidden question would block submit.`,
    });

    return errors;
  }

  for (const [index, { question: source, operator, value }] of rules.entries()) {
    const rulePath = `${path}.rules.${index}`;
    const type = earlier.get(source);

    if (source === question.field) {
      errors.push({ path: `${rulePath}.question`, message: "A question can't depend on itself." });
    } else if (later.has(source)) {
      errors.push({
        path: `${rulePath}.question`,
        message: `"${source}" comes later in the form. A rule can only check an earlier question.`,
      });
    } else if (type === undefined) {
      errors.push({ path: `${rulePath}.question`, message: `"${source}" isn't on this form.` });
    } else if (type === 'upload') {
      errors.push({
        path: `${rulePath}.question`,
        message: `"${source}" is a file question, which rules can't check.`,
      });
    }

    if (!RULE_OPERATORS.includes(operator)) {
      errors.push({ path: `${rulePath}.operator`, message: 'Use equals, notEquals or hasValue.' });
    } else if (operator !== 'hasValue' && !value) {
      errors.push({ path: `${rulePath}.value`, message: 'Enter the answer to compare with.' });
    }
  }

  return errors;
}

/**
 * The reasons a form can't be saved, each with the path of the form field at fault. A closed
 * form skips the question checks, so it can always be closed, or drafted before it opens.
 * Creating forms must be able to create a record; editing forms (`update`, `both`) must be able
 * to read and update each question's field through a link.
 */
export async function checkForm({
  form,
  targets,
  req,
  limits = DEFAULT_UPLOAD_LIMITS,
}: {
  form: Partial<FormDocument>;
  targets: Map<string, FormTarget>;
  req: FrogBotRequest;
  /** The app's upload limits, which file questions must fit in. */
  limits?: UploadLimits;
}): Promise<FormError[]> {
  const errors: FormError[] = [];

  if (form.slug !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug)) {
    errors.push({
      path: 'slug',
      message: 'Use lowercase letters, numbers and single hyphens, like "contact-us".',
    });
  }

  if (form.confirmation?.type === 'redirect') {
    const url = form.confirmation.redirect ?? '';

    if (!isSafeRedirect(url)) {
      errors.push({
        path: 'confirmation.redirect',
        message: 'Use a path starting with "/" or an http(s) URL.',
      });
    }
  }

  const target = form.collection ? targets.get(form.collection) : undefined;

  if (!target) {
    errors.push({
      path: 'collection',
      message: `"${form.collection ?? ''}" isn't a collection forms can create records in.`,
    });

    return errors;
  }

  if (form.status === 'closed') return errors;

  const mode = form.mode ?? 'create';
  const creates = mode !== 'update';

  if (mode !== 'create' && target.drafts) {
    errors.push({
      path: 'mode',
      message: `${target.slug} keeps drafts, which edit links can't save yet. Use the create mode.`,
    });
  }

  const list = await listQuestionFields({ target, targets, req, form });
  const fields = new Map(list.map((info) => [info.name, info]));
  const used = new Set<string>();

  const usable = (path: string, name: string, types?: Set<FormQuestionType>): boolean => {
    const info = fields.get(name);

    if (!info) {
      errors.push({ path, message: `"${name}" isn't a top-level field of ${target.slug}.` });

      return false;
    }

    if (used.has(name)) {
      errors.push({ path, message: `"${name}" is already on this form.` });

      return false;
    }

    used.add(name);

    if (types && !('refusal' in info) && !types.has(info.type)) {
      errors.push({ path, message: `"${name}" must be a text, textarea or email field.` });

      return false;
    }

    const reason = fieldRefusal(info, types ? 'create' : mode);

    if (reason) {
      errors.push({ path, message: `"${name}" ${reason}.` });

      return false;
    }

    return true;
  };

  const files: { name: string; rules: UploadRules }[] = [];
  const later = new Set(
    (form.steps ?? []).flatMap((step) => (step.questions ?? []).map(({ field }) => field)),
  );

  const earlier = new Map<string, string>();

  for (const [stepIndex, step] of (form.steps ?? []).entries()) {
    for (const [index, question] of (step.questions ?? []).entries()) {
      const path = `steps.${stepIndex}.questions.${index}`;
      const entry = target.fields.get(question.field);
      const info = fields.get(question.field);

      later.delete(question.field);
      errors.push(...checkRules({ path, question, info, earlier, later }));
      if (info && !earlier.has(question.field)) earlier.set(question.field, info.type);

      if (!usable(`${path}.field`, question.field) || !entry || !('field' in entry)) continue;
      if (entry.field.type !== 'upload') continue;

      const { field } = entry;
      const refused = checkUploadQuestion({ path, question, field, limits });

      errors.push(...refused);
      if (!refused.length) files.push({ name: field.name, rules: uploadRules(question, limits) });
    }
  }

  errors.push(...checkUploadTotals(files, limits));

  const asked = new Set(used);
  const params = new Set<string>();

  for (const [index, param] of (creates ? (form.hiddenParams ?? []) : []).entries()) {
    if (params.has(param.name)) {
      errors.push({
        path: `hiddenParams.${index}.name`,
        message: `"${param.name}" is already a parameter.`,
      });
    }

    params.add(param.name);
    usable(`hiddenParams.${index}.field`, param.field, PARAM_TYPES);
  }

  for (const { name } of missingRequired(list, asked, mode)) {
    errors.push({
      path: 'steps',
      message: `"${name}" is required by ${target.slug} and has no default, so the form must ask for it.`,
    });
  }

  return errors;
}
