import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const uiSource = resolve(import.meta.dirname, '../../../packages/ui/src');

const read = (file: string) =>
  readFileSync(join(uiSource, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of every rule whose selector list is exactly `selector`. */
function declarations(css: string, selector: string): Map<string, string> {
  const bodies = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, prelude]) => prelude.replace(/\s+/g, ' ').trim() === selector)
    .map(([, , body]) => body);

  if (bodies.length === 0) throw new Error(`No rule for ${selector}`);

  return new Map(
    bodies
      .flatMap((body) => body.split(';'))
      .map((line) => line.split(':').map((part) => part.trim()))
      .filter(([name, value]) => name && value)
      .map(([name, ...value]) => [name, value.join(':')]),
  );
}

describe('sidebar styles', () => {
  const nav = read('nav/nav.css');
  const adminNav = read('admin/elements/Nav/index.css');

  it('declares a 20px sidebar icon size in the theme', () => {
    expect(declarations(read('theme.css'), ':root').get('--sidebar-icon-size')).toBe('20px');
  });

  it('paints the shell and the nav with the --sidebar role', () => {
    expect(declarations(nav, '.fb-nav-shell').get('background')).toBe('var(--sidebar)');
    expect(declarations(nav, '.fb-nav').get('background')).toBe('var(--sidebar)');
  });

  it('sizes every item icon slot from --sidebar-icon-size', () => {
    const size = 'var(--sidebar-icon-size)';
    const slots = [
      declarations(nav, '.fb-app-sidebar__item svg'),
      declarations(nav, '.fb-app-sidebar__item svg.fb-app-sidebar__icon'),
      declarations(nav, '.fb-nav-item__icon'),
      declarations(nav, '.fb-nav-item__icon-svg, .fb-nav-item__icon > svg'),
      declarations(adminNav, '.fb-app-sidebar__bottom .nav__log-out svg'),
    ];

    for (const slot of slots) {
      expect([slot.get('height'), slot.get('width')]).toEqual([size, size]);
    }
  });

  it('keeps 32px rows, collapsed included', () => {
    expect(declarations(nav, '.fb-nav-item').get('min-height')).toBe('32px');
    expect(declarations(nav, '.fb-app-sidebar__item').get('min-height')).toBe('32px');
    expect(declarations(nav, '.fb-app-sidebar--collapsed .fb-nav-item').get('padding')).toBe(
      '6px 8px',
    );
    expect(
      declarations(nav, '.fb-app-sidebar--collapsed .fb-app-sidebar__item').get('padding'),
    ).toBe('6px 8px');
  });
});
