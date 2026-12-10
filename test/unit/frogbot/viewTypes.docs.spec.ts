import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const file = path.resolve('packages/frogbot/src/admin/views/types.ts');
const source = ts.createSourceFile(
  file,
  fs.readFileSync(file, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
);

const VIEW_TYPES = [
  'ViewComponents',
  'LoadingComponents',
  'ViewPagination',
  'ViewConfig',
  'ListView',
  'CardViewConfig',
  'BoardView',
  'GalleryView',
  'CalendarView',
  'TimelineView',
  'CustomView',
];

function documented(node: ts.Node): boolean {
  return ts
    .getJSDocCommentsAndTags(node)
    .some((doc) => ts.isJSDoc(doc) && Boolean(ts.getTextOfJSDocComment(doc.comment)?.trim()));
}

function undocumentedKeys(file: ts.SourceFile, node: ts.Node, owner: string): string[] {
  const missing: string[] = [];

  const visit = (child: ts.Node, trail: string) => {
    if (ts.isPropertySignature(child)) {
      const name = child.name.getText(file);
      const at = `${trail}.${name}`;

      if (name !== 'type' && !documented(child)) missing.push(at);
      if (child.type) visit(child.type, at);

      return;
    }

    ts.forEachChild(child, (next) => visit(next, trail));
  };

  visit(node, owner);

  return missing;
}

describe('view config types', () => {
  const aliases = new Map(
    source.statements
      .filter(ts.isTypeAliasDeclaration)
      .map((statement) => [statement.name.text, statement]),
  );

  it('declares every view type the check covers', () => {
    expect(VIEW_TYPES.filter((name) => !aliases.has(name))).toEqual([]);
  });

  it('documents every key a view takes', () => {
    const missing = VIEW_TYPES.flatMap((name) => {
      const alias = aliases.get(name);

      return alias ? undocumentedKeys(source, alias.type, name) : [];
    });

    expect(missing).toEqual([]);
  });

  it('finds an undocumented key', () => {
    const probe = ts.createSourceFile(
      'probe.ts',
      [
        'type Probe = {',
        '  /** Shown. */',
        '  shown?: string;',
        '  bare?: number;',
        '  nested?: { inner?: string };',
        '};',
      ].join('\n'),
      ts.ScriptTarget.Latest,
      true,
    );

    const alias = probe.statements.find(ts.isTypeAliasDeclaration);

    expect(alias && undocumentedKeys(probe, alias.type, 'Probe')).toEqual([
      'Probe.bare',
      'Probe.nested',
      'Probe.nested.inner',
    ]);
  });
});
