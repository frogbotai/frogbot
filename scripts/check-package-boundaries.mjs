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

const SOURCE = /\.(?:[cm]?ts|tsx)$/;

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

const WRAPPER = ['wrapPayloadPlugin'];

/**
 * Converter uses `frogbot` has no public piece for yet, each a gap the `frogbot` object should close
 * (DR-192, #1333): wrappers of a Payload plugin, which hand it Payload's config and get Payload's
 * request in its callbacks; components Payload renders with its own props, since the import map,
 * preferences and login slots aren't on `req.frogbot`; and two-factor's use of Payload's login, reset
 * and first-register operations. The check fails when an entry stops matching, so the list only shrinks.
 *
 * @type {Record<string, string[]>}
 */
export const KNOWN_GAPS = {
  'packages/plugins/plugin-nested-docs/src/index.ts': WRAPPER,
  'packages/plugins/plugin-redirects/src/index.ts': WRAPPER,
  'packages/plugins/plugin-sentry/src/index.ts': WRAPPER,
  'packages/plugins/plugin-stripe/src/index.ts': WRAPPER,
  'packages/plugins/plugin-seo/src/index.ts': [
    'attachRegisteredFrogBot',
    'fromPayloadConfig',
    'fromPayloadFields',
    'toPayloadConfig',
    'toPayloadFields',
  ],
  'packages/plugins/plugin-multi-tenant/src/index.ts': [
    'fromPayloadConfig',
    'toPayloadConfig',
    'toPayloadFields',
  ],
  'packages/plugins/plugin-multi-tenant/src/convert.ts': [
    'attachRegisteredFrogBot',
    'toPayloadField',
  ],
  'packages/plugins/plugin-multi-tenant/src/fields.ts': ['fromPayloadField', 'toPayloadFields'],
  'packages/plugins/plugin-import-export/src/index.ts': [
    'attachRegisteredFrogBot',
    'fromPayloadConfig',
    'toPayloadCollectionConfig',
    'wrapPayloadPlugin',
    'req.payload',
  ],
  'packages/plugins/plugin-mcp/src/access.ts': ['attachRegisteredFrogBot'],
  'packages/plugins/plugin-mcp/src/tools.ts': ['attachRegisteredFrogBot'],
  'packages/richtext-lexical/src/features/blocks/premade/CodeBlock/index.ts': ['fromPayloadFields'],
  'packages/plugins/plugin-ai-policy/src/rsc.tsx': ['props.payload'],
  'packages/plugins/plugin-api-keys/src/rsc.tsx': ['props.payload'],
  'packages/plugins/plugin-comments/src/rsc/RecordComments.tsx': ['req.payload'],
  'packages/plugins/plugin-comments/src/rsc/target.ts': ['req.payload'],
  'packages/plugins/plugin-notifications/src/rsc/InboxView.tsx': [
    'attachRegisteredFrogBot',
    'req.payload',
    'props.payload',
  ],
  'packages/plugins/plugin-notifications/src/rsc/NotificationsBell.tsx': ['props.payload'],
  'packages/plugins/plugin-two-factor/src/rsc.tsx': ['req.payload'],
  'packages/plugins/plugin-two-factor/src/context.ts': ['toPayloadRequest', 'payloadReq.payload'],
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
    'a KNOWN_GAPS entry in scripts/check-package-boundaries.mjs no longer matches; remove it',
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

function holderName(node) {
  if (ts.isIdentifier(node)) return node.text;

  if (ts.isPropertyAccessExpression(node)) return node.name.text;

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

function typeName(type) {
  return type && ts.isTypeReferenceNode(type) ? type.typeName.getText() : undefined;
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
    const call = ts.isAwaitExpression(expression) ? expression.expression : expression;

    return (
      ts.isCallExpression(call) &&
      call.expression.kind === ts.SyntaxKind.ImportKeyword &&
      fromInternal(call.arguments[0])
    );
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
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const imported = (element.propertyName ?? element.name).getText();

          if (CONVERTERS.test(imported)) add(element, imported);
        }
      } else if (ts.isIdentifier(node.name)) {
        namespaces.add(node.name.text);
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      namespaces.has(node.expression.text) &&
      CONVERTERS.test(node.name.text)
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
      /Props$/.test(typeName(node.type) ?? '') &&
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
  const allowed = new Set(gaps[file] ?? []);
  const problems = [];
  const used = new Set();

  for (const { name, line } of converterUses(file, text)) {
    used.add(name);

    if (!allowed.has(name)) {
      problems.push({ file, line, specifier: name, rule: 'payload-converters' });
    }
  }

  for (const name of allowed) {
    if (!used.has(name)) problems.push({ file, line: 0, specifier: name, rule: 'stale-gap' });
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
        ...gaps[file].map((name) => ({ file, line: 0, specifier: name, rule: 'stale-gap' })),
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
