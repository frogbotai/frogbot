import { describe, expect, it } from 'vitest';

import {
  columnWidthsCss,
  updateColumnWidths,
} from '../../../../../packages/ui/src/admin/views/List/grid/grid';

type Sizes = Record<string, string>;

function fakeRule(sizes: Sizes) {
  const writes: string[] = [];

  return {
    style: {
      getPropertyValue: (name: string) => sizes[name] ?? '',
      setProperty: (name: string, value: string) => {
        sizes[name] = value;
        writes.push(name);
      },
    },
    writes,
  };
}

function sheetFrom(css: string) {
  const rules = [...css.slice('@layer frogbot{'.length, -1).matchAll(/\{([^}]*)\}/g)].map(
    ([, body = '']) =>
      fakeRule(
        Object.fromEntries(body.split(';').map((part) => part.split(':') as [string, string])),
      ),
  );

  return { rules, sheet: { cssRules: [{ cssRules: rules }] } as unknown as CSSStyleSheet };
}

const sizesOf = (rules: ReturnType<typeof sheetFrom>['rules']) =>
  rules.map(({ style }) =>
    ['scroll-padding-inline-start', 'width', 'min-width', 'max-width'].map((name) =>
      style.getPropertyValue(name),
    ),
  );

describe('updateColumnWidths', () => {
  it('leaves the same sizes as new text, for random widths', () => {
    for (let run = 0; run < 200; run++) {
      const accessors = Array.from({ length: 1 + (run % 9) }, (_, i) => `column${i}`);
      const random = () =>
        Object.fromEntries(accessors.map((name) => [name, Math.round(60 + Math.random() * 740)]));

      const next = random();
      const { rules, sheet } = sheetFrom(columnWidthsCss(random(), run, 'a'));

      expect(updateColumnWidths(sheet, next, run + 1)).toBe(true);
      expect(sizesOf(rules)).toEqual(sizesOf(sheetFrom(columnWidthsCss(next, run + 1, 'a')).rules));
    }
  });

  it('writes only the column that changed', () => {
    const { rules, sheet } = sheetFrom(columnWidthsCss({ name: 320, status: 140 }, 48, 'a'));

    updateColumnWidths(sheet, { name: 480, status: 140 }, 48);

    expect(rules.map(({ writes }) => writes)).toEqual([
      [],
      ['width', 'min-width', 'max-width'],
      [],
    ]);
  });

  it('refuses a sheet without a rule for each column, so the text is written instead', () => {
    const { sheet } = sheetFrom(columnWidthsCss({ name: 320 }, 48, 'a'));

    expect(updateColumnWidths(sheet, { name: 320, status: 140 }, 48)).toBe(false);
    expect(updateColumnWidths(null, { name: 320 }, 48)).toBe(false);
    expect(updateColumnWidths({ cssRules: [] } as unknown as CSSStyleSheet, {}, 0)).toBe(false);
  });

  it('changes nothing when a name splits the sheet into the right number of wrong rules', () => {
    const { rules, sheet } = sheetFrom(
      '@layer frogbot{a{scroll-padding-inline-start:48px}b{width:1px;min-width:1px;max-width:1px}.z{color:red}}',
    );

    expect(updateColumnWidths(sheet, { name: 320, status: 140 }, 50)).toBe(false);
    expect(rules.flatMap(({ writes }) => writes)).toEqual([]);
  });
});
