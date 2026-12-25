import type { Problem } from '@frogbotai/protocol';

import type { FormRule, FormRuleMatch } from './rules.js';

export type FormQuestionType =
  'checkbox' | 'date' | 'email' | 'number' | 'radio' | 'select' | 'text' | 'textarea' | 'upload';

export type FormOption = { label: string; value: string };

export type FormQuestion = {
  key: string;
  type: FormQuestionType;
  label: string;
  description?: string;
  placeholder?: string;
  required: boolean;
  options?: FormOption[];
  hasMany?: boolean;
  defaultValue?: unknown;
  /** File questions: how many files may be attached. */
  maxFiles?: number;
  /** File questions: the largest file accepted, in bytes. */
  maxFileSize?: number;
  /** File questions: accepted types, like `image/*`. Absent accepts any. */
  mimeTypes?: string[];
  /** Show the question only when these pass. Absent, it is always shown. */
  rules?: FormRule[];
  /** `any` when one passing rule is enough. Absent, every rule must pass. */
  match?: FormRuleMatch;
};

export type FormStep = {
  title?: string;
  questions: FormQuestion[];
};

export type FormConfirmation =
  { type: 'message'; message: string } | { type: 'redirect'; url: string };

/**
 * What a renderer needs to show a form, as `GET /api/forms/<slug>/definition` returns it. It never
 * names the target collection or its fields beyond the questions.
 */
export type FormDefinition = {
  slug: string;
  title: string;
  steps: FormStep[];
  /** URL parameter names the page sends back with the answers. */
  hiddenParams: string[];
  confirmation: FormConfirmation;
  closed: boolean;
  /**
   * Name of the hidden input people never see. Send its value as `honeypot`; a bot that fills it
   * gets the confirmation and nothing is saved.
   */
  honeypot: string;
  /** Set when the app uses Cloudflare Turnstile. Send the widget's token as `turnstile`. */
  turnstile?: { siteKey: string };
  /** Through an edit link: the record's current answers by question key, which the form starts from. */
  values?: Record<string, unknown>;
  /**
   * Set when the app counts views and starts: send `{ type: 'view' }` and `{ type: 'start' }` to
   * `POST /api/forms/<slug>/events`, as `<Form>` does with its `eventUrl`.
   */
  analytics?: true;
};

export type FormFieldError = {
  field?: string;
  message: string;
  /** `invalid_answer` when the answer has the wrong type for its question. */
  code?: 'invalid_answer';
};

/** An answer a confirmed submission didn't use. `reason` is for reading and may be reworded. */
export type FormIgnoredAnswer = { field: string; reason: string };

/** A confirmed submission, or the `Problem` that says why it was refused. */
export type FormSubmitResponse =
  { confirmation: FormConfirmation; ignored?: FormIgnoredAnswer[] } | Problem;

export type FormValue = boolean | File[] | string | string[];
