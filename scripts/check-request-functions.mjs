#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { ROOT } from './lib/workspace.mjs';

export const ROWS = path.join(ROOT, 'test', 'req-frogbot', 'rows.json');

const ENTRY = path.join(ROOT, 'packages', 'frogbot', 'src', '__request_functions__.ts');

const SOURCE = `
import type { Config, Field as PayloadField } from 'payload';
import type { CollectionConfig, Field, FrogBotConfig } from './index.js';
export type PayloadRoot = Config;
export type PayloadFieldConfig = PayloadField;
export type FrogBotRoot = FrogBotConfig;
export type FrogBotCollection = CollectionConfig;
export type FrogBotFieldConfig = Field;
`;

const ROOTS = {
  payload: { PayloadRoot: 'Root', PayloadFieldConfig: 'Field' },
  frogbot: { FrogBotRoot: 'Root', FrogBotCollection: 'Collection', FrogBotFieldConfig: 'Field' },
};

const FIELD_LISTS = new Set(['fields[]', 'tabs[]', 'blocks[]', 'inputSchema[]', 'outputSchema[]']);

const SKIP = new Set(['components', 'custom', 'db', 'editor', 'graphQL', 'i18n', 'typescript']);

const MAX_DEPTH = 7;

function program() {
  const host = ts.createCompilerHost({});
  const { fileExists, readFile } = host;

  host.readFile = (file) => (file === ENTRY ? SOURCE : readFile(file));
  host.fileExists = (file) => file === ENTRY || fileExists(file);

  return ts.createProgram(
    [ENTRY],
    {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      noEmit: true,
      skipLibCheck: true,
      strict: true,
    },
    host,
  );
}

const FIELD_OWNERS = new Set(['Block', 'Collection', 'Field']);

export function key(at) {
  const parts = at.split('.');
  const scoped =
    parts[1] === 'collections[]'
      ? ['Collection', ...parts.slice(2)]
      : parts[1] === 'blocks[]'
        ? ['Block', ...parts.slice(2)]
        : parts;

  const first = scoped.findIndex((part) => FIELD_LISTS.has(part));

  if (first < 0) return scoped.join('.');

  const last = scoped.findLastIndex((part) => FIELD_LISTS.has(part));
  const owner = scoped.slice(0, first).join('.');
  const rest = scoped.slice(last + 1);

  if (FIELD_OWNERS.has(owner)) return ['Field', ...rest].join('.');

  return [...scoped.slice(0, first + 1), 'Field', ...rest].join('.');
}

/**
 * Every function-valued option that gets a request or the Payload instance, keyed by where it
 * sits (`Collection.hooks.afterRead[]`, `Field.validate`, `Root.onInit`), in Payload's config
 * types and in FrogBot's. For FrogBot's, `payloadTyped` says the function is still handed
 * Payload's request or instance by its type.
 */
export function requestFunctionOptions() {
  const built = program();
  const typeChecker = built.getTypeChecker();
  const module = typeChecker.getSymbolAtLocation(built.getSourceFile(ENTRY));
  const exports = new Map(typeChecker.getExportsOfModule(module).map((s) => [s.name, s]));

  function declaredIn(type, roots) {
    if (type.isIntersection()) return type.types.some((member) => declaredIn(member, roots));

    const symbol = type.aliasSymbol ?? type.getSymbol();

    return (symbol?.declarations ?? []).some((node) => {
      const file = node.getSourceFile().fileName;

      return roots.some((root) => file.includes(root));
    });
  }

  function members(type) {
    return type.isUnion() ? type.types : [type];
  }

  function hasFrogBot(type) {
    return members(typeChecker.getNonNullableType(type)).every((member) =>
      typeChecker.getPropertiesOfType(member).some((property) => property.name === 'frogbot'),
    );
  }

  function inspect(type) {
    let reaches = false;
    let payloadTyped = false;

    for (const signature of type.getCallSignatures()) {
      for (const parameter of signature.getParameters()) {
        const parameterType = typeChecker.getTypeOfSymbol(parameter);

        if (parameter.name === 'req') {
          reaches = true;
          payloadTyped ||= !hasFrogBot(parameterType);
          continue;
        }

        if (parameter.name === 'payload') {
          reaches = true;
          payloadTyped = true;
          continue;
        }

        for (const member of members(typeChecker.getNonNullableType(parameterType))) {
          for (const property of typeChecker.getPropertiesOfType(member)) {
            if (property.name === 'req') {
              reaches = true;
              payloadTyped ||= !hasFrogBot(typeChecker.getTypeOfSymbol(property));
            }

            if (property.name === 'payload') {
              reaches = true;
              payloadTyped = true;
            }

            if (property.name === 'args') {
              const nested = typeChecker.getNonNullableType(typeChecker.getTypeOfSymbol(property));

              for (const inner of members(nested)) {
                const req = typeChecker.getPropertyOfType(inner, 'req');

                if (req) {
                  reaches = true;
                  payloadTyped ||= !hasFrogBot(typeChecker.getTypeOfSymbol(req));
                }
              }
            }
          }
        }
      }
    }

    return { reaches, payloadTyped };
  }

  function describe(type, roots) {
    if (type.isUnion()) return { union: type.types };

    if (type.getCallSignatures().length > 0) return { request: inspect(type) };

    if (typeChecker.isArrayType(type)) return { item: typeChecker.getTypeArguments(type)[0] };

    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) return {};

    if (!declaredIn(type, roots)) return {};

    return {
      options: typeChecker
        .getPropertiesOfType(type)
        .filter(({ name }) => !SKIP.has(name))
        .map((property) => ({
          name: property.name,
          type: typeChecker.getNonNullableType(typeChecker.getTypeOfSymbol(property)),
        })),
    };
  }

  function collect(labels, roots) {
    const found = new Map();
    const described = new Map();
    const names = new Map();
    const inside = new Set();

    function nameOf(at) {
      if (!names.has(at)) names.set(at, key(at));

      return names.get(at);
    }

    function walk(type, at, depth) {
      if (!described.has(type)) described.set(type, describe(type, roots));

      const { union, request, item, options } = described.get(type);

      if (union) for (const member of union) walk(member, at, depth);
      else if (item) walk(item, `${at}[]`, depth);
      else if (request?.reaches) {
        const name = nameOf(at);

        found.set(name, (found.get(name) ?? false) || request.payloadTyped);
      } else if (options && depth <= MAX_DEPTH && !inside.has(type)) {
        inside.add(type);

        for (const { name, type: option } of options) walk(option, `${at}.${name}`, depth + 1);

        inside.delete(type);
      }
    }

    for (const [name, label] of Object.entries(labels)) {
      walk(typeChecker.getDeclaredTypeOfSymbol(exports.get(name)), label, 1);
    }

    return found;
  }

  return {
    payload: [...collect(ROOTS.payload, ['/payload/dist/']).keys()].sort(),
    frogbot: collect(ROOTS.frogbot, ['/payload/dist/', '/packages/frogbot/src/']),
  };
}

const CALLS = new Set(['args', 'doc', 'req', 'value']);

function matches(option, pattern) {
  return pattern.endsWith('*') ? option.startsWith(pattern.slice(0, -1)) : option === pattern;
}

/** Problems with `rows.json` against the options found in Payload's and FrogBot's types. */
export function check({ payload, frogbot }, { rows, payloadTyped }) {
  const problems = [];
  const payloadOptions = new Set(payload);
  const reached = [...frogbot].filter(([option]) => payloadOptions.has(option)).sort();
  const usedExceptions = new Set();

  for (const [option, typedByPayload] of reached) {
    if (typedByPayload) {
      const exception = Object.keys(payloadTyped).find((pattern) => matches(option, pattern));

      if (exception) {
        usedExceptions.add(exception);
        continue;
      }

      problems.push(`${option}: FrogBot's type hands it Payload's request or instance`);
      continue;
    }

    const row = rows[option];

    if (!row) problems.push(`${option}: no row in test/req-frogbot/rows.json`);
    else if (!CALLS.has(row.call)) problems.push(`${option}: its row needs a "call"`);
  }

  for (const option of Object.keys(rows)) {
    if (!reached.some(([found, typed]) => found === option && !typed)) {
      problems.push(`${option}: row for an option FrogBot's config no longer has`);
    }
  }

  for (const pattern of Object.keys(payloadTyped)) {
    if (!usedExceptions.has(pattern)) {
      problems.push(`${pattern}: exception no longer needed; remove it from rows.json`);
    }
  }

  return problems;
}

function main() {
  const problems = check(requestFunctionOptions(), JSON.parse(readFileSync(ROWS, 'utf8')));

  if (problems.length === 0) return;

  console.error(
    [
      'check-request-functions: every function FrogBot calls must get req.frogbot, typed FrogBotRequest, with a test',
      ...problems.map((problem) => `  ${problem}`),
    ].join('\n'),
  );

  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
