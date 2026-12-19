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

function parseSection(html: string): { doc: Document; section: HTMLElement } | null {
  if (typeof DOMParser === 'undefined') return null;

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const section = doc.body.querySelector('section');

  if (!section) return null;

  return { doc, section };
}

function serializeSection(section: HTMLElement): string {
  return section.outerHTML;
}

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

/** Returns true if the element or any ancestor has `data-locked`. */
export function isElementLocked(section: Element, path: ElementPath): boolean {
  const el = resolveElementByPath(section, path);
  if (!el) return false;

  let cur: Element | null = el;

  while (cur && cur !== section) {
    if (cur.hasAttribute('data-locked')) return true;
    cur = cur.parentElement;
  }

  return false;
}

/** Patches inline HTML of an editable text element (preserving its tag, classes, and attributes). */
export function patchElementInnerHtml(
  slideHtml: string,
  path: ElementPath,
  innerHtml: string,
): string {
  const parsed = parseSection(slideHtml);
  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);
  if (!target || target.closest('[data-locked]')) return slideHtml;

  target.innerHTML = innerHtml;

  return serializeSection(parsed.section);
}

/** Patches one or more CSS style properties on a target element (or `<section>` when `path === ""`). */
export function patchElementStyles(
  slideHtml: string,
  path: ElementPath,
  styles: Record<string, string | null>,
): string {
  const parsed = parseSection(slideHtml);
  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);
  if (!target) return slideHtml;
  if (path && target.closest('[data-locked]')) return slideHtml;

  for (const [prop, value] of Object.entries(styles)) {
    const kebab = prop.includes('-') ? prop : prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

    if (value === null || value === '') {
      target.style.removeProperty(kebab);
    } else {
      target.style.setProperty(kebab, value);
    }
  }

  return serializeSection(parsed.section);
}

/** Patches HTML attributes on a target element (e.g. `data-locked`, `data-transition`, `kind`, `name`). */
export function patchElementAttributes(
  slideHtml: string,
  path: ElementPath,
  attrs: Record<string, string | null>,
): string {
  const parsed = parseSection(slideHtml);
  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);
  if (!target) return slideHtml;

  for (const [name, value] of Object.entries(attrs)) {
    if (value === null) target.removeAttribute(name);
    else target.setAttribute(name, value);
  }

  return serializeSection(parsed.section);
}

/** Updates a slide's `<section data-transition="...">` attribute cleanly. */
export function patchSlideTransition(slideHtml: string, transition: SlideTransition): string {
  return patchElementAttributes(slideHtml, '', {
    'data-transition': transition === 'none' ? null : transition,
  });
}

/** Toggles `data-locked` on a target element. */
export function toggleElementLock(slideHtml: string, path: ElementPath): string {
  const parsed = parseSection(slideHtml);
  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);
  if (!target || target === parsed.section) return slideHtml;

  if (target.hasAttribute('data-locked')) target.removeAttribute('data-locked');
  else target.setAttribute('data-locked', '');

  return serializeSection(parsed.section);
}

/** Deletes an element by path (unless locked). */
export function deleteElementAtPath(slideHtml: string, path: ElementPath): string {
  if (!path) return slideHtml;

  const parsed = parseSection(slideHtml);
  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);
  if (!target || target === parsed.section || target.closest('[data-locked]')) return slideHtml;

  target.remove();

  return serializeSection(parsed.section);
}

/** Duplicates an element right after itself (offsetting by +24px when pinned). Returns updated HTML + new path. */
export function duplicateElementAtPath(
  slideHtml: string,
  path: ElementPath,
): { html: string; newPath: ElementPath | null } {
  if (!path) return { html: slideHtml, newPath: null };

  const parsed = parseSection(slideHtml);
  if (!parsed) return { html: slideHtml, newPath: null };

  const target = resolveElementByPath(parsed.section, path);
  if (
    !target ||
    target === parsed.section ||
    !target.parentElement ||
    target.parentElement.closest('[data-locked]')
  ) {
    return { html: slideHtml, newPath: null };
  }

  const clone = target.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.removeAttribute('data-locked');

  if (clone.style.position === 'absolute') {
    const left = Number.parseFloat(clone.style.left || '0');
    const top = Number.parseFloat(clone.style.top || '0');
    if (Number.isFinite(left)) clone.style.left = `${Math.round(left + 24)}px`;
    if (Number.isFinite(top)) clone.style.top = `${Math.round(top + 24)}px`;
  }

  target.after(clone);
  const newPath = elementPathFrom(parsed.section, clone);

  return { html: serializeSection(parsed.section), newPath };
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

  const parsed = parseSection(slideHtml);
  if (!parsed) return { html: slideHtml, newPath: null };

  const target = resolveElementByPath(parsed.section, path);
  if (
    !target ||
    target === parsed.section ||
    !target.parentElement ||
    target.closest('[data-locked]')
  ) {
    return { html: slideHtml, newPath: path };
  }

  const parent = target.parentElement;
  const siblings = selectableChildren(parent);
  const index = siblings.indexOf(target);

  if (index === -1 || siblings.length < 2) return { html: slideHtml, newPath: path };

  const aside = parent === parsed.section ? parsed.section.querySelector(':scope > aside') : null;

  if (direction === 'front') {
    if (aside) parent.insertBefore(target, aside);
    else parent.appendChild(target);
  } else if (direction === 'back') {
    parent.insertBefore(target, siblings[0]);
  } else if (direction === 'forward' && index < siblings.length - 1) {
    siblings[index + 1].after(target);
  } else if (direction === 'backward' && index > 0) {
    parent.insertBefore(target, siblings[index - 1]);
  }

  const newPath = elementPathFrom(parsed.section, target);

  return { html: serializeSection(parsed.section), newPath };
}

export type InsertElementSpec =
  | { kind: 'text'; text?: string; x?: number; y?: number }
  | { kind: 'shape'; shape: SlideShapeKind; fill?: string; x?: number; y?: number }
  | { kind: 'icon'; iconName: string; color?: string; x?: number; y?: number }
  | { kind: 'table'; rows?: number; cols?: number; x?: number; y?: number }
  | {
      kind: 'connector';
      route?: 'straight' | 'elbow' | 'hv' | 'vh';
      x1?: number;
      y1?: number;
      x2?: number;
      y2?: number;
    }
  | {
      kind: 'image';
      src: string;
      alt?: string;
      width?: number;
      height?: number;
      x?: number;
      y?: number;
    };

/** Inserts a new element into the slide `<section>` (before trailing `<aside>` notes) and returns its path. */
export function insertElementIntoSlide(
  slideHtml: string,
  spec: InsertElementSpec,
): { html: string; newPath: ElementPath | null } {
  const parsed = parseSection(slideHtml);
  if (!parsed) return { html: slideHtml, newPath: null };

  const { doc, section } = parsed;
  let el: HTMLElement;

  switch (spec.kind) {
    case 'text': {
      el = doc.createElement('p');
      el.setAttribute('data-text', '');
      el.textContent = spec.text ?? 'Double-click to edit text';

      el.setAttribute(
        'style',
        `position:absolute; left:${Math.round(spec.x ?? 560)}px; top:${Math.round(spec.y ?? 440)}px; width:640px; font-size:36px; line-height:1.35; margin:0`,
      );

      break;
    }

    case 'shape': {
      el = doc.createElement('x-shape');
      el.setAttribute('kind', spec.shape);

      const isLine = spec.shape === 'line';
      const w = isLine ? 420 : spec.shape.startsWith('arrow-') ? 240 : 260;
      const h = isLine ? 12 : spec.shape.startsWith('arrow-') ? 120 : 180;

      el.setAttribute(
        'style',
        `position:absolute; left:${Math.round(spec.x ?? 820)}px; top:${Math.round(spec.y ?? 450)}px; width:${w}px; height:${h}px; background:${spec.fill ?? '#2563eb'}`,
      );

      break;
    }

    case 'icon': {
      el = doc.createElement('x-icon');
      el.setAttribute('name', spec.iconName);

      el.setAttribute(
        'style',
        `position:absolute; left:${Math.round(spec.x ?? 900)}px; top:${Math.round(spec.y ?? 480)}px; width:96px; height:96px; color:${spec.color ?? '#2563eb'}`,
      );

      break;
    }

    case 'table': {
      const rows = Math.max(2, Math.min(20, spec.rows ?? 4));
      const cols = Math.max(2, Math.min(10, spec.cols ?? 3));

      el = doc.createElement('table');
      el.className = 'slide-table';

      el.setAttribute(
        'style',
        `position:absolute; left:${Math.round(spec.x ?? 240)}px; top:${Math.round(spec.y ?? 300)}px; width:1440px; font-size:28px; border-collapse:collapse`,
      );

      const thead = doc.createElement('thead');
      const headerRow = doc.createElement('tr');

      for (let c = 0; c < cols; c += 1) {
        const th = doc.createElement('th');

        th.textContent = `Column ${c + 1}`;

        th.setAttribute(
          'style',
          'text-align:left; padding:18px 24px; background:#141821; color:#ffffff; font-weight:600',
        );

        headerRow.appendChild(th);
      }

      thead.appendChild(headerRow);
      el.appendChild(thead);

      const tbody = doc.createElement('tbody');

      for (let r = 1; r < rows; r += 1) {
        const tr = doc.createElement('tr');

        for (let c = 0; c < cols; c += 1) {
          const td = doc.createElement('td');

          td.textContent = `Row ${r}, Col ${c + 1}`;

          td.setAttribute(
            'style',
            'padding:18px 24px; border-top:1px solid #e2e5ec; background:#ffffff; color:#141821',
          );

          tr.appendChild(td);
        }

        tbody.appendChild(tr);
      }

      el.appendChild(tbody);

      break;
    }

    case 'connector': {
      el = doc.createElement('x-connector');
      el.setAttribute('x1', String(Math.round(spec.x1 ?? 640)));
      el.setAttribute('y1', String(Math.round(spec.y1 ?? 540)));
      el.setAttribute('x2', String(Math.round(spec.x2 ?? 1280)));
      el.setAttribute('y2', String(Math.round(spec.y2 ?? 540)));
      el.setAttribute('route', spec.route ?? 'straight');
      el.setAttribute('head', 'end');
      el.setAttribute('style', 'color:#2563eb; border-width:4px');

      break;
    }

    case 'image': {
      el = doc.createElement('img');
      el.setAttribute('src', spec.src);
      el.setAttribute('alt', spec.alt ?? 'Slide image');

      el.setAttribute(
        'style',
        `position:absolute; left:${Math.round(spec.x ?? 480)}px; top:${Math.round(spec.y ?? 240)}px; width:${Math.round(spec.width ?? 960)}px; height:${Math.round(spec.height ?? 540)}px; object-fit:cover; border-radius:16px`,
      );

      break;
    }
  }

  const aside = section.querySelector(':scope > aside');

  if (aside) section.insertBefore(el, aside);
  else section.appendChild(el);

  const newPath = elementPathFrom(section, el);

  return { html: serializeSection(section), newPath };
}

/** Mutates a `<table>` element (add/remove row or column). */
export function mutateTableElement(
  slideHtml: string,
  path: ElementPath,
  action: 'add-row' | 'delete-row' | 'add-col' | 'delete-col',
): string {
  const parsed = parseSection(slideHtml);

  if (!parsed) return slideHtml;

  const target = resolveElementByPath(parsed.section, path);

  if (!target || target.tagName.toLowerCase() !== 'table' || target.closest('[data-locked]')) {
    return slideHtml;
  }

  const rows = Array.from(target.querySelectorAll('tr'));

  if (rows.length === 0) return slideHtml;

  if (action === 'add-row') {
    const lastRow = rows[rows.length - 1];
    const clone = lastRow.cloneNode(true) as HTMLTableRowElement;

    Array.from(clone.cells).forEach((cell, idx) => {
      if (cell.tagName.toLowerCase() === 'th') {
        const td = parsed.doc.createElement('td');

        td.textContent = `Value ${idx + 1}`;
        cell.replaceWith(td);
      } else {
        cell.textContent = `Value ${idx + 1}`;
      }
    });

    const tbody = target.querySelector('tbody') ?? target;

    tbody.appendChild(clone);
  } else if (action === 'delete-row' && rows.length > 1) {
    rows[rows.length - 1].remove();
  } else if (action === 'add-col') {
    rows.forEach((row, rowIdx) => {
      const lastCell = row.cells[row.cells.length - 1];
      const cell = lastCell
        ? (lastCell.cloneNode(true) as HTMLElement)
        : parsed.doc.createElement(rowIdx === 0 ? 'th' : 'td');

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

  return serializeSection(parsed.section);
}
