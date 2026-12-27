import type { PayloadRequest } from 'payload';

import { attachRegisteredFrogBotIfStarted } from '../../config/attachFrogBot.js';
import type { Block, Field } from './types.js';
import { rememberOriginal } from './wrappedOriginals.js';

type RequestArgs = { args?: { req?: PayloadRequest }; req?: PayloadRequest } | undefined;

type RequestFunction = (args: RequestArgs) => unknown;

type ValidateFunction = (value: unknown, options: RequestArgs) => unknown;

type AccessOperation = 'create' | 'read' | 'update';

type FieldSlots = {
  access?: Partial<Record<AccessOperation, unknown>>;
  blocks?: (Block | string)[];
  defaultValue?: unknown;
  editor?: unknown;
  fields?: Field[];
  filterOptions?: unknown;
  hooks?: Record<string, unknown>;
  slugify?: unknown;
  tabs?: FieldSlots[];
  type?: string;
  validate?: unknown;
};

const accessOperations: AccessOperation[] = ['create', 'read', 'update'];

const wrappedFunctions = new WeakSet<object>();

function attachRequest(args: RequestArgs): RequestArgs {
  if (args?.req?.payload) attachRegisteredFrogBotIfStarted(args.req);

  if (args?.args?.req?.payload) attachRegisteredFrogBotIfStarted(args.args.req);

  return args;
}

/**
 * Wraps a function Payload calls with `{ req }`, or with `{ args: { req } }` as the `me` and `refresh`
 * hooks are, so `req.frogbot` is set before it runs.
 */
export function wrapRequestFunction(fn: unknown): unknown {
  if (typeof fn !== 'function' || wrappedFunctions.has(fn)) return fn;

  const wrapped: RequestFunction = (args) => (fn as RequestFunction)(attachRequest(args));

  wrappedFunctions.add(wrapped);
  rememberOriginal(wrapped, fn);

  return wrapped;
}

function wrapValidate(validate: unknown): unknown {
  if (typeof validate !== 'function' || wrappedFunctions.has(validate)) return validate;

  const wrapped: ValidateFunction = (value, options) =>
    (validate as ValidateFunction)(value, attachRequest(options));

  wrappedFunctions.add(wrapped);
  rememberOriginal(wrapped, validate);

  return wrapped;
}

function wrapAccess(access: FieldSlots['access']): FieldSlots['access'] {
  if (!access) return access;

  const wrapped = { ...access };

  for (const operation of accessOperations) {
    if (typeof access[operation] === 'function') {
      wrapped[operation] = wrapRequestFunction(access[operation]);
    }
  }

  return wrapped;
}

function wrapHooks(hooks: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(hooks).map(([name, list]) => [
      name,
      Array.isArray(list) ? list.map(wrapRequestFunction) : list,
    ]),
  );
}

function wrapEditorAdapter(adapter: unknown): unknown {
  if (!adapter || typeof adapter !== 'object') return adapter;

  const { hooks } = adapter as { hooks?: unknown };

  if (!hooks || typeof hooks !== 'object') return adapter;

  return { ...adapter, hooks: wrapHooks(hooks as Record<string, unknown>) };
}

/**
 * Wraps a rich text editor, or the provider Payload resolves it from, so its `hooks` get
 * `req.frogbot` before they run, as field hooks do. Payload runs them on reads no operation starts,
 * such as admin sign-in.
 */
export function wrapRichTextEditor(editor: unknown): unknown {
  if (typeof editor !== 'function') return wrapEditorAdapter(editor);

  if (wrappedFunctions.has(editor)) return editor;

  const wrapped = (...args: unknown[]): unknown => {
    const adapter: unknown = editor(...args);

    return adapter instanceof Promise
      ? adapter.then(wrapEditorAdapter)
      : wrapEditorAdapter(adapter);
  };

  wrappedFunctions.add(wrapped);

  return wrapped;
}

function wrapBlock<T extends Block>(block: T): T {
  return { ...block, fields: wrapFieldRequestFunctions(block.fields) };
}

function wrapField<T extends FieldSlots>(field: T): T {
  const patch: FieldSlots = {};

  if (typeof field.defaultValue === 'function') {
    patch.defaultValue = wrapRequestFunction(field.defaultValue);
  }

  if (typeof field.filterOptions === 'function') {
    patch.filterOptions = wrapRequestFunction(field.filterOptions);
  }

  if (typeof field.slugify === 'function') patch.slugify = wrapRequestFunction(field.slugify);

  if (typeof field.validate === 'function') patch.validate = wrapValidate(field.validate);

  if (field.access && typeof field.access === 'object') patch.access = wrapAccess(field.access);

  if (field.hooks && typeof field.hooks === 'object') patch.hooks = wrapHooks(field.hooks);

  if (field.type === 'richText' && field.editor) patch.editor = wrapRichTextEditor(field.editor);

  if (Array.isArray(field.fields)) patch.fields = wrapFieldRequestFunctions(field.fields);

  if (field.type === 'tabs' && Array.isArray(field.tabs)) patch.tabs = field.tabs.map(wrapField);

  if (field.type === 'blocks' && Array.isArray(field.blocks)) {
    patch.blocks = field.blocks.map((block) =>
      typeof block === 'string' ? block : wrapBlock(block),
    );
  }

  if (Object.keys(patch).length === 0) return field;

  return { ...field, ...patch };
}

export function wrapFieldRequestFunctions<T extends Field>(fields: T[]): T[] {
  return fields.map((field) => wrapField(field));
}
