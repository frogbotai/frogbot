import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(`packages/ui/src/admin/${path}`, 'utf8');

/** The declarations of the first rule whose selector list contains `selector`. */
function rule(css: string, selector: string) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`No rule for ${selector}`);

  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
}

const percent = (css: string, token: string) =>
  Number(new RegExp(`${token}:\\s*color-mix\\([^,]+,[^)]*?\\)\\s*(\\d+)%`).exec(css)?.[1]);

describe('record panel property labels', () => {
  const panel = read('views/panel/RecordPanel.css');
  const label = rule(
    panel,
    '.fb-record-panel-properties__row .checkbox-input__wrap > .field-label',
  );

  it('reads a step brighter than an empty value, from roles only', () => {
    const empty = rule(panel, '.fb-panel-menu-property__placeholder');

    expect(empty).toMatch(/color:\s*var\(--color-text-secondary\)/);
    expect(label).toMatch(
      /color:\s*color-mix\(in srgb, var\(--color-text\) \d+%, var\(--color-text-secondary\)\)/,
    );
    expect(label).not.toMatch(/--ramp-|--neutral-|light-dark|#[0-9a-f]{3,6}/i);
  });

  it('stays a muted label, closer to an empty value than to the value text', () => {
    const share = Number(/var\(--color-text\) (\d+)%/.exec(label)?.[1]);

    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(50);
  });
});

describe('the open record row in a list', () => {
  const shell = read('styles.css');
  const records = read('views/records/records.css');
  const grid = read('views/List/grid/ListGrid.css');

  it('tints more strongly than the other views, in the selected color', () => {
    const row = percent(shell, '--fb-selected-row-bg');
    const card = percent(shell, '--fb-selected-bg');

    expect(shell).toMatch(
      /--fb-selected-row-bg:\s*color-mix\(in srgb, var\(--color-border-selected-strong\)/,
    );
    expect(row).toBeGreaterThan(card);
    expect(row).toBeLessThanOrEqual(12);
  });

  it('uses the row tint in both list layouts', () => {
    expect(
      rule(
        records,
        '.collection-view--list tr[data-selected]:not(:has(.select-row input:checked)) td',
      ),
    ).toContain('var(--fb-selected-row-bg)');
    expect(rule(grid, '.fb-list-grid .table tbody tr[data-selected]')).toContain(
      'var(--fb-selected-row-bg)',
    );
  });

  it('keeps checked, hover and the priority strip distinct from it', () => {
    const checked = grid.indexOf('.fb-list-grid .table tbody tr:has(.select-row input:checked)');
    const open = grid.indexOf('.fb-list-grid .table tbody tr[data-selected]');
    const hover = grid.indexOf('.fb-list-grid .table tbody tr:is(:hover, :focus-within)');

    expect(rule(grid, '.fb-list-grid .table tbody tr:has(.select-row input:checked)')).toContain(
      'var(--color-bg-selected)',
    );
    expect(rule(grid, '.fb-list-grid .table tbody tr:is(:hover, :focus-within)')).toContain(
      'var(--color-bg-secondary)',
    );
    expect(hover).toBeLessThan(open);
    expect(open).toBeLessThan(checked);

    expect(rule(records, '.collection-view--list tr[data-selected] td:first-child')).toContain(
      'inset 2px 0 0 var(--fb-selected-ring)',
    );
    expect(rule(grid, '.fb-list-grid tbody tr[data-row-color] > :first-child::before')).toMatch(
      /inset-inline-start:\s*2px[\s\S]*background:\s*var\(--fb-row-color\)/,
    );
  });
});
