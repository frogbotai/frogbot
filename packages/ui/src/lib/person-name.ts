import { text } from './text.js';

const ADDRESS = /(?<![^\s<>(),;])[^\s<>(),;]+@[^\s<>(),;]+/g;

/**
 * What other people see a person called: their title field, else the part of their email before the
 * `@`, else `#id`. Never a whole email address: `Ana Ruiz <ana@example.com>` → `Ana Ruiz`,
 * `ana@example.com` → `ana`.
 */
export function personName(person: unknown, titleField: string | undefined): string {
  if (!person || typeof person !== 'object') return 'Someone';

  const doc = person as Record<string, unknown>;
  const title = text(titleField && doc[titleField]);
  const addresses = title?.match(ADDRESS);
  const name = addresses ? text(title?.replace(ADDRESS, '').replace(/[<>(),;]/g, '')) : title;

  if (name) return name;

  const email = text(doc.email) ?? addresses?.[0];

  return email?.split('@')[0] || `#${String(doc.id)}`;
}
