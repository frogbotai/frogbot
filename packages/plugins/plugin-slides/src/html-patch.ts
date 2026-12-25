import { escapeAttr } from './html-entities.js';
import type { SlideIconName } from './icons.js';
import type { SlideShapeKind } from './sanitizer.js';
import type { SlideTransition } from './schema.js';

/**
 * Source-preserving DOM patcher for slide `<section>` HTML.
 *
 * Matches Claude Desktop 19.39161.1's editing contract (`SKILL.md:109`, `layout.md:71-80`):
 * edits patch ONLY the targeted element inside the slide's `<section>` (changing words, adding
 * inline styles/transforms, reordering source order for z-order, inserting/deleting elements) while
 * preserving the agent's classes, `deck.css` rules, `data-*` attributes, and `<aside>` notes.
 *
 * Elements are addressed by child-index path from `<section>` (e.g. `"0"`, `"1/2"`), ignoring
 * `<aside>` speaker notes so paths stay stable and deterministic across renders.
 */

export type ElementPath = string;

function selectableChildren(parent: Element): HTMLElement[] {
  return Array.from(parent.children).filter(
    (child): child is HTMLElement => child.tagName.toLowerCase() !== 'aside',
  );
}

/** Resolves an index path like `"1/0"` to the matching descendant element inside `<section>`. */
export function resolveElementByPath(section: Element, path: ElementPath): HTMLElement | null {
  if (!path) return section as HTMLElement;

  const parts = path.split('/').map((part) => Number.parseInt(part, 10));
  let current: Element = section;

  for (const index of parts) {
    if (!Number.isInteger(index) || index < 0) return null;
    const kids = selectableChildren(current);
    const next = kids[index];
    if (!next) return null;
    current = next;
  }

  return current as HTMLElement;
}

function findElement(
  slideHtml: string,
  path: ElementPath,
): { section: HTMLElement; el: HTMLElement } | null {
  const section = new DOMParser().parseFromString(slideHtml, 'text/html').querySelector('section');

  if (!section) return null;

  const el = resolveElementByPath(section, path);

  return el && { section, el };
}

/** Computes the child-index path from `<section>` to a descendant element. */
export function elementPathFrom(section: Element, target: Element): ElementPath | null {
  if (target === section) return '';

  const indices: number[] = [];
  let current: Element | null = target;

  while (current && current !== section) {
    const parent: Element | null = current.parentElement;
    if (!parent) return null;
    const kids = selectableChildren(parent);
    const index = kids.indexOf(current as HTMLElement);
    if (index === -1) return null;
    indices.unshift(index);
    current = parent;
  }

  return current === section ? indices.join('/') : null;
}

/** Patches inline HTML of an editable text element (preserving its tag, classes, and attributes). */
export function patchElementInnerHtml(
  slideHtml: string,
  path: ElementPath,
  innerHtml: string,
): string {
  const found = findElement(slideHtml, path);

  if (!found || found.el.closest('[data-locked]')) return slideHtml;

  found.el.innerHTML = innerHtml;

  return found.section.outerHTML;
}

/** Patches one or more CSS style properties on a target element (or `<section>` when `path === ""`). */
export function patchElementStyles(
  slideHtml: string,
  path: ElementPath,
  styles: Record<string, string | null>,
): string {
  const found = findElement(slideHtml, path);

  if (!found || (path && found.el.closest('[data-locked]'))) return slideHtml;

  for (const [prop, value] of Object.entries(styles)) {
    const kebab = prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

    found.el.style.setProperty(kebab, value);
  }

  return found.section.outerHTML;
}

/** Patches HTML attributes on a target element (e.g. `data-locked`, `data-transition`, `kind`, `name`). */
export function patchElementAttributes(
  slideHtml: string,
  path: ElementPath,
  attrs: Record<string, string | null>,
): string {
  const found = findElement(slideHtml, path);

  if (!found) return slideHtml;

  for (const [name, value] of Object.entries(attrs)) {
    if (value === null) found.el.removeAttribute(name);
    else found.el.setAttribute(name, value);
  }

  return found.section.outerHTML;
}

/** Updates a slide's `<section data-transition="...">` attribute cleanly. */
export function patchSlideTransition(slideHtml: string, transition: SlideTransition): string {
  return patchElementAttributes(slideHtml, '', {
    'data-transition': transition === 'none' ? null : transition,
  });
}

/** Toggles `data-locked` on a target element. */
export function toggleElementLock(slideHtml: string, path: ElementPath): string {
  const found = findElement(slideHtml, path);

  if (!path || !found) return slideHtml;

  found.el.toggleAttribute('data-locked');

  return found.section.outerHTML;
}

/** Deletes an element by path (unless locked). */
export function deleteElementAtPath(slideHtml: string, path: ElementPath): string {
  const found = findElement(slideHtml, path);

  if (!path || !found || found.el.closest('[data-locked]')) return slideHtml;

  found.el.remove();

  return found.section.outerHTML;
}

/** Duplicates an element right after itself (offsetting by +24px when pinned). Returns updated HTML + new path. */
export function duplicateElementAtPath(
  slideHtml: string,
  path: ElementPath,
): { html: string; newPath: ElementPath | null } {
  const found = findElement(slideHtml, path);

  if (!path || !found || found.el.parentElement?.closest('[data-locked]')) {
    return { html: slideHtml, newPath: null };
  }

  const clone = found.el.cloneNode(true) as HTMLElement;

  clone.removeAttribute('id');
  clone.removeAttribute('data-locked');

  if (clone.style.position === 'absolute') {
    const left = Number.parseFloat(clone.style.left || '0');
    const top = Number.parseFloat(clone.style.top || '0');

    if (Number.isFinite(left)) clone.style.left = `${Math.round(left + 24)}px`;
    if (Number.isFinite(top)) clone.style.top = `${Math.round(top + 24)}px`;
  }

  found.el.after(clone);

  return { html: found.section.outerHTML, newPath: elementPathFrom(found.section, clone) };
}

export type ZOrderDirection = 'front' | 'forward' | 'backward' | 'back';

/**
 * Reorders an element within its parent's source order (Claude Slides has no `z-index`;
 * later source order paints on top — `styles.md:23`).
 */
export function reorderElementZOrder(
  slideHtml: string,
  path: ElementPath,
  direction: ZOrderDirection,
): { html: string; newPath: ElementPath | null } {
  if (!path) return { html: slideHtml, newPath: null };

  const found = findElement(slideHtml, path);

  if (!found || found.el.closest('[data-locked]')) return { html: slideHtml, newPath: path };

  const { section, el } = found;
  const siblings = selectableChildren(el.parentElement ?? section);
  const index = siblings.indexOf(el);

  if (direction === 'front') siblings[siblings.length - 1].after(el);
  else if (direction === 'back') siblings[0].before(el);
  else if (direction === 'forward') siblings[index + 1]?.after(el);
  else siblings[index - 1]?.before(el);

  return { html: section.outerHTML, newPath: elementPathFrom(section, el) };
}

export type InsertElementSpec =
  | { kind: 'connector' | 'table' | 'text' }
  | { kind: 'shape'; shape: SlideShapeKind }
  | { kind: 'icon'; iconName: SlideIconName }
  | { kind: 'image'; src: string; alt: string };

function shapeSize(shape: SlideShapeKind): string {
  if (shape === 'line') return 'width:420px; height:12px';

  return shape.startsWith('arrow-') ? 'width:240px; height:120px' : 'width:260px; height:180px';
}

function tableMarkup(): string {
  const columns = [1, 2, 3];
  const header = columns.map(
    (col) =>
      `<th style="text-align:left; padding:18px 24px; background:#141821; color:#ffffff; font-weight:600">Column ${col}</th>`,
  );

  const rows = [1, 2, 3].map((row) => {
    const cells = columns.map(
      (col) =>
        `<td style="padding:18px 24px; border-top:1px solid #e2e5ec; background:#ffffff; color:#141821">Row ${row}, Col ${col}</td>`,
    );

    return `<tr>${cells.join('')}</tr>`;
  });

  return `<table class="slide-table" style="position:absolute; left:240px; top:300px; width:calc(100% - 480px); font-size:28px; border-collapse:collapse"><thead><tr>${header.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function elementMarkup(spec: InsertElementSpec): string {
  switch (spec.kind) {
    case 'text':
      return '<p data-text="" style="position:absolute; left:560px; top:440px; width:640px; font-size:36px; line-height:1.35; margin:0">Double-click to edit text</p>';
    case 'shape':
      return `<x-shape kind="${spec.shape}" style="position:absolute; left:820px; top:450px; ${shapeSize(spec.shape)}; background:#2563eb"></x-shape>`;
    case 'icon':
      return `<x-icon name="${spec.iconName}" style="position:absolute; left:900px; top:480px; width:96px; height:96px; color:#2563eb"></x-icon>`;
    case 'table':
      return tableMarkup();
    case 'connector':
      return '<x-connector x1="640" y1="540" x2="1280" y2="540" route="straight" head="end" style="color:#2563eb; border-width:4px"></x-connector>';
    case 'image':
      return `<img src="${escapeAttr(spec.src)}" alt="${escapeAttr(spec.alt)}" style="position:absolute; left:480px; top:240px; width:960px; height:540px; object-fit:cover; border-radius:16px">`;
  }
}

/** Inserts a new element into the slide `<section>` (before trailing `<aside>` notes) and returns its path. */
export function insertElementIntoSlide(
  slideHtml: string,
  spec: InsertElementSpec,
): { html: string; newPath: ElementPath | null } {
  const found = findElement(slideHtml, '');

  if (!found) return { html: slideHtml, newPath: null };

  const { section } = found;
  const aside = section.querySelector(':scope > aside');

  if (aside) aside.insertAdjacentHTML('beforebegin', elementMarkup(spec));
  else section.insertAdjacentHTML('beforeend', elementMarkup(spec));

  const el = aside ? aside.previousElementSibling : section.lastElementChild;

  return { html: section.outerHTML, newPath: el && elementPathFrom(section, el) };
}

/** Mutates a `<table>` element (add/remove row or column). */
export function mutateTableElement(
  slideHtml: string,
  path: ElementPath,
  action: 'add-row' | 'delete-row' | 'add-col' | 'delete-col',
): string {
  const found = findElement(slideHtml, path);

  if (!found || found.el.tagName !== 'TABLE' || found.el.closest('[data-locked]')) {
    return slideHtml;
  }

  const table = found.el;
  const rows = Array.from(table.querySelectorAll('tr'));

  if (rows.length === 0) return slideHtml;

  if (action === 'add-row') {
    const lastRow = rows[rows.length - 1];
    const clone = lastRow.cloneNode(true) as HTMLTableRowElement;

    Array.from(clone.cells).forEach((cell, idx) => {
      if (cell.tagName.toLowerCase() === 'th') {
        const td = document.createElement('td');

        td.textContent = `Value ${idx + 1}`;
        cell.replaceWith(td);
      } else {
        cell.textContent = `Value ${idx + 1}`;
      }
    });

    const tbody = table.querySelector('tbody') ?? table;

    tbody.appendChild(clone);
  } else if (action === 'delete-row' && rows.length > 1) {
    rows[rows.length - 1].remove();
  } else if (action === 'add-col') {
    rows.forEach((row, rowIdx) => {
      const lastCell = row.cells[row.cells.length - 1];
      const cell = lastCell
        ? (lastCell.cloneNode(true) as HTMLElement)
        : document.createElement(rowIdx === 0 ? 'th' : 'td');

      cell.textContent = rowIdx === 0 ? `Column ${row.cells.length + 1}` : 'Value';
      row.appendChild(cell);
    });
  } else if (action === 'delete-col') {
    const colCount = rows[0].cells.length;

    if (colCount > 1) {
      rows.forEach((row) => {
        if (row.cells.length > 1) row.cells[row.cells.length - 1].remove();
      });
    }
  }

  return found.section.outerHTML;
}
