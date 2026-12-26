#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { uiManifestProblems } from './lib/uiPackage.mjs';
import { ROOT } from './lib/workspace.mjs';

const UI_MANIFEST = 'packages/ui/package.json';

const UI_SOURCE = 'packages/ui/src/';

const UI_ADMIN = 'packages/ui/src/admin/';

const UI_REST = 'packages/ui/src/chat/rest/';

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;

const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.next', 'build']);

const NEXT = /^(?:next|@payloadcms\/next|@frogbotai\/next)(?:\/|$)/;

const OUTSIDE_SHARED = /^(?:@payloadcms\/|payload(?:\/|$)|@frogbotai\/ui\/admin(?:\/|$))/;

const PAYLOAD_UI = /^@payloadcms\/ui(?:\/|$)/;

const FROGBOT = /^frogbot(?:\/|$)/;

const FROGBOT_INTERNAL = 'frogbot/internal';

const CONVERTERS =
  /^(?:toPayloadRequest|toFrogBotRequest|attachRegisteredFrogBot|getPayloadConfig|wrapPayloadPlugin|fromPayload\w*|toPayload\w*)$/;

const PAYLOAD_LAYER =
  /^packages\/(?:frogbot\/|ui\/src\/admin\/|next\/|db-[^/]+\/|storage-[^/]+\/|graphql\/)/;

const APP_CODE = /^(?:packages|templates|examples)\//;

const HOLDER = /(?:^(?:req|request|props|args)|Req|Request|Props)$/;

const WRAPPER = { wrapPayloadPlugin: 1 };

const PROPS_WRAPPERS = new Set(['FC', 'Omit', 'Partial', 'Pick', 'Readonly', 'Required']);

/**
 * Converter uses `frogbot` has no public piece for yet, each a gap the `frogbot` object should close
 * (DR-192, #1333): wrappers of a Payload plugin, which hand it Payload's config and get Payload's
 * request in its callbacks; components Payload renders with its own props, since the import map,
 * preferences and login slots aren't on `req.frogbot`; and two-factor's use of Payload's login, reset
 * and first-register operations. Each entry counts the uses its file may keep: the check fails on
 * any use past the count, and on an entry or count that no longer matches, so the list only shrinks.
 *
 * @type {Record<string, Record<string, number>>}
 */
export const KNOWN_GAPS = {
  'packages/plugins/plugin-nested-docs/src/index.ts': WRAPPER,
  'packages/plugins/plugin-nested-docs/src/resaveStaleChildren.ts': { 'req.payload': 1 },
  'packages/plugins/plugin-redirects/src/index.ts': WRAPPER,
  'packages/plugins/plugin-sentry/src/index.ts': WRAPPER,
  'packages/plugins/plugin-stripe/src/index.ts': WRAPPER,
  'packages/plugins/plugin-seo/src/index.ts': {
    attachRegisteredFrogBot: 1,
    fromPayloadConfig: 1,
    fromPayloadFields: 1,
    toPayloadConfig: 1,
    toPayloadFields: 1,
  },
  'packages/plugins/plugin-multi-tenant/src/index.ts': {
    fromPayloadConfig: 1,
    toPayloadConfig: 1,
    toPayloadFields: 1,
  },
  'packages/plugins/plugin-multi-tenant/src/convert.ts': {
    attachRegisteredFrogBot: 1,
    toPayloadField: 1,
  },
  'packages/plugins/plugin-multi-tenant/src/fields.ts': { fromPayloadField: 1, toPayloadFields: 1 },
  'packages/plugins/plugin-import-export/src/index.ts': {
    attachRegisteredFrogBot: 1,
    fromPayloadConfig: 1,
    toPayloadCollectionConfig: 1,
    wrapPayloadPlugin: 1,
    'req.payload': 1,
  },
  'packages/plugins/plugin-mcp/src/access.ts': { attachRegisteredFrogBot: 1 },
  'packages/plugins/plugin-mcp/src/tools.ts': { attachRegisteredFrogBot: 1 },
  'packages/richtext-lexical/src/features/blocks/premade/CodeBlock/index.ts': {
    fromPayloadFields: 1,
  },
  'packages/plugins/plugin-api-keys/src/rsc.tsx': { 'props.payload': 1 },
  'packages/plugins/plugin-comments/src/rsc/RecordComments.tsx': { 'req.payload': 1 },
  'packages/plugins/plugin-drive/src/rsc.tsx': { 'props.payload': 1 },
  'packages/plugins/plugin-notifications/src/rsc/InboxView.tsx': {
    attachRegisteredFrogBot: 1,
    'req.payload': 1,
    'props.payload': 1,
  },
  'packages/plugins/plugin-saml/src/rsc.tsx': { 'props.payload': 1 },
  'packages/plugins/plugin-two-factor/src/rsc.tsx': { 'req.payload': 1 },
  'packages/plugins/plugin-two-factor/src/context.ts': {
    toPayloadRequest: 1,
    'payloadReq.payload': 1,
  },
};

export const RULES = {
  'ui-shared':
    'packages/ui outside src/admin imports no @payloadcms/*, payload, next, @frogbotai/next or admin code',
  'ui-frogbot': 'packages/ui imports frogbot only as types, and only in src/chat/rest',
  'ui-admin-next':
    'packages/ui/src/admin imports no next, @payloadcms/next or @frogbotai/next; it uses its adapters',
  'payload-ui': 'only packages/ui/src/admin imports @payloadcms/ui',
  'payload-converters':
    "code outside FrogBot's Payload layer uses req.frogbot and the frogbot API, not frogbot/internal converters or req.payload",
  'stale-gap':
    'a KNOWN_GAPS entry or count in scripts/check-package-boundaries.mjs no longer matches; lower or remove it',
  manifest:
    'packages/ui lists @payloadcms/ui, @payloadcms/translations, payload and frogbot only as optional peers and dev dependencies, and never names next',
};

function typeOnlyClause(clause) {
  if (!clause) return false;

  if (clause.isTypeOnly) return true;

  const bindings = clause.namedBindings;

  return (
    !clause.name &&
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function typeOnlyExport(node) {
  if (node.isTypeOnly) return true;

  const clause = node.exportClause;

  return (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

export function moduleImports(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = [];

  const add = (literal, typeOnly) => {
    if (!literal || !ts.isStringLiteralLike(literal)) return;

    const { line } = source.getLineAndCharacterOfPosition(literal.getStart(source));

    found.push({ specifier: literal.text, typeOnly, line: line + 1 });
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node)) add(node.moduleSpecifier, typeOnlyClause(node.importClause));
    else if (ts.isExportDeclaration(node)) add(node.moduleSpecifier, typeOnlyExport(node));
    else if (ts.isImportEqualsDeclaration(node)) {
      if (ts.isExternalModuleReference(node.moduleReference)) {
        add(node.moduleReference.expression, node.isTypeOnly);
      }
    } else if (ts.isImportTypeNode(node)) add(node.argument.literal, true);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      add(node.arguments[0], false);
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
}

function sourceFiles(root, dir) {
  const files = [];
  const walk = (current) => {
    let entries;

    try {
      entries = readdirSync(path.join(root, current), { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const relative = path.posix.join(current, entry.name);

      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) walk(relative);
      } else if (SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts')) {
        files.push(relative);
      }
    }
  };

  walk(dir);

  return files.sort();
}

function intoAdmin(file, specifier) {
  if (!specifier.startsWith('.')) return false;

  const target = path.posix.join(path.posix.dirname(file), specifier);

  return `${target}/`.startsWith(UI_ADMIN);
}

function uiProblems(file, imports) {
  const admin = file.startsWith(UI_ADMIN);
  const problems = [];

  for (const { specifier, typeOnly, line } of imports) {
    const at = { file, line, specifier };

    if (admin) {
      if (NEXT.test(specifier)) problems.push({ ...at, rule: 'ui-admin-next' });

      continue;
    }

    if (OUTSIDE_SHARED.test(specifier) || NEXT.test(specifier) || intoAdmin(file, specifier)) {
      problems.push({ ...at, rule: 'ui-shared' });
    } else if (FROGBOT.test(specifier) && !(typeOnly && file.startsWith(UI_REST))) {
      problems.push({ ...at, rule: 'ui-frogbot' });
    }
  }

  return problems;
}

function payloadUIProblems(file, imports) {
  if (file.startsWith(UI_SOURCE)) return [];

  return imports
    .filter(({ specifier }) => PAYLOAD_UI.test(specifier))
    .map(({ specifier, line }) => ({ file, line, specifier, rule: 'payload-ui' }));
}

function unwrap(node) {
  let current = node;

  while (
    ts.isParenthesizedExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isAwaitExpression(current)
  ) {
    current = current.expression;
  }

  return current;
}

function holderName(node) {
  const inner = unwrap(node);

  if (ts.isIdentifier(inner)) return inner.text;

  if (ts.isPropertyAccessExpression(inner)) return inner.name.text;

  return undefined;
}

function holdsPayload(node) {
  const name = holderName(node);

  return name !== undefined && HOLDER.test(name);
}

function bindsPayload(pattern) {
  return pattern.elements.some(
    (element) => (element.propertyName ?? element.name).getText() === 'payload',
  );
}

function propsType(type) {
  if (!type) return false;

  if (ts.isParenthesizedTypeNode(type)) return propsType(type.type);

  if (ts.isIntersectionTypeNode(type) || ts.isUnionTypeNode(type)) {
    return type.types.some(propsType);
  }

  if (!ts.isTypeReferenceNode(type)) return false;

  const name = ts.isQualifiedName(type.typeName) ? type.typeName.right.text : type.typeName.text;

  if (/Props$/.test(name)) return true;

  return PROPS_WRAPPERS.has(name) && propsType(type.typeArguments?.[0]);
}

function componentType(parameter) {
  if (parameter.type) return parameter.type;

  const fn = parameter.parent;

  if (fn.parameters[0] !== parameter) return undefined;

  const holder = ts.isParenthesizedExpression(fn.parent) ? fn.parent.parent : fn.parent;

  return ts.isVariableDeclaration(holder) && holder.initializer ? holder.type : undefined;
}

export function converterUses(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = [];

  const add = (node, name) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));

    found.push({ name, line: line + 1 });
  };

  const namespaces = new Set();

  const addNamed = (elements) => {
    for (const element of elements) {
      const imported = (element.propertyName ?? element.name).text;

      if (CONVERTERS.test(imported)) add(element, imported);
    }
  };

  const fromInternal = (specifier) =>
    specifier !== undefined &&
    ts.isStringLiteralLike(specifier) &&
    specifier.text === FROGBOT_INTERNAL;

  const importsInternal = (expression) => {
    const call = unwrap(expression);

    return (
      ts.isCallExpression(call) &&
      (call.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(call.expression) && call.expression.text === 'require')) &&
      fromInternal(call.arguments[0])
    );
  };

  const bindModule = (name, at) => {
    if (ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        const imported = (element.propertyName ?? element.name).getText();

        if (CONVERTERS.test(imported)) add(element, imported);
      }
    } else if (ts.isIdentifier(name)) {
      namespaces.add(name.text);
    } else {
      add(at, 'frogbot/internal module');
    }
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && fromInternal(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;

      if (bindings && ts.isNamedImports(bindings)) addNamed(bindings.elements);
      else if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    } else if (ts.isExportDeclaration(node) && fromInternal(node.moduleSpecifier)) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        addNamed(node.exportClause.elements);
      } else {
        add(node, 'export * from frogbot/internal');
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      importsInternal(node.initializer)
    ) {
      bindModule(node.name, node);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'then' &&
      importsInternal(node.expression.expression)
    ) {
      const callback = node.arguments[0];

      if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
        const parameter = callback.parameters[0];

        if (parameter) bindModule(parameter.name, parameter);
      } else {
        add(node, 'frogbot/internal module');
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      CONVERTERS.test(node.name.text) &&
      (importsInternal(node.expression) ||
        (ts.isIdentifier(unwrap(node.expression)) && namespaces.has(unwrap(node.expression).text)))
    ) {
      add(node, node.name.text);
    } else if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'payload' &&
      holdsPayload(node.expression)
    ) {
      add(node, `${holderName(node.expression)}.payload`);
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === 'payload' &&
      holdsPayload(node.expression)
    ) {
      add(node, `${holderName(node.expression)}.payload`);
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      holdsPayload(node.initializer) &&
      bindsPayload(node.name)
    ) {
      add(node, `${holderName(node.initializer)}.payload`);
    } else if (
      ts.isParameter(node) &&
      ts.isObjectBindingPattern(node.name) &&
      propsType(componentType(node)) &&
      bindsPayload(node.name)
    ) {
      add(node, 'props.payload');
    } else if (
      ts.isBindingElement(node) &&
      ts.isObjectBindingPattern(node.name) &&
      HOLDER.test((node.propertyName ?? node.name).getText()) &&
      bindsPayload(node.name)
    ) {
      add(node, `${(node.propertyName ?? node.name).getText()}.payload`);
    }

    ts.forEachChild(node, visit);
  };

  visit(source);

  return found;
}

function converterProblems(file, text, gaps) {
  const allowed = gaps[file] ?? {};
  const problems = [];
  const used = new Map();

  for (const { name, line } of converterUses(file, text)) {
    const count = (used.get(name) ?? 0) + 1;

    used.set(name, count);

    if (count > (allowed[name] ?? 0)) {
      problems.push({ file, line, specifier: name, rule: 'payload-converters' });
    }
  }

  for (const [name, count] of Object.entries(allowed)) {
    if ((used.get(name) ?? 0) < count) {
      problems.push({ file, line: 0, specifier: name, rule: 'stale-gap' });
    }
  }

  return problems;
}

export function checkPackageBoundaries({ root = ROOT, gaps = KNOWN_GAPS } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(root, UI_MANIFEST), 'utf8'));
  const problems = uiManifestProblems(manifest).map((field) => ({
    file: UI_MANIFEST,
    field,
    rule: 'manifest',
  }));

  for (const file of sourceFiles(root, 'packages')) {
    const ui = file.startsWith(UI_SOURCE);

    if (!ui && !file.includes('/src/')) continue;

    const text = readFileSync(path.join(root, file), 'utf8');

    if (!ui && !text.includes('@payloadcms/ui')) continue;

    const imports = moduleImports(file, text);

    if (ui) problems.push(...uiProblems(file, imports));

    problems.push(...payloadUIProblems(file, imports));
  }

  const appFiles = ['packages', 'templates', 'examples'].flatMap((dir) => sourceFiles(root, dir));

  for (const file of appFiles) {
    if (!APP_CODE.test(file) || PAYLOAD_LAYER.test(file)) continue;

    const text = readFileSync(path.join(root, file), 'utf8');

    if (!text.includes(FROGBOT_INTERNAL) && !text.includes('payload')) continue;

    problems.push(...converterProblems(file, text, gaps));
  }

  for (const file of Object.keys(gaps)) {
    if (!appFiles.includes(file)) {
      problems.push(
        ...Object.keys(gaps[file]).map((name) => ({
          file,
          line: 0,
          specifier: name,
          rule: 'stale-gap',
        })),
      );
    }
  }

  return problems;
}

function main() {
  const problems = checkPackageBoundaries();

  if (problems.length === 0) {
    console.log(
      '✔ @frogbotai/ui keeps Payload and admin code in src/admin, and Next out; app code uses no Payload converters.',
    );

    return;
  }

  console.error('✖ These break the package boundaries:\n');

  for (const { file, line, specifier, field, rule } of problems) {
    const where = field
      ? `${file} → ${field}`
      : rule === 'payload-converters' || rule === 'stale-gap'
        ? `${file}:${line} uses ${specifier}`
        : `${file}:${line} imports ${specifier}`;

    console.error(`  ${where}\n    ${RULES[rule]}`);
  }

  console.error(
    `\n${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}. See the layer table in CONTRIBUTING.md.`,
  );

  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
