import type { NotionDataSource } from './dataSources.js';
import { hasValue } from './properties.js';

export function buildFilters({
  source,
  fields,
  match,
}: {
  source: NotionDataSource;
  fields: Record<string, unknown>;
  match: 'contains' | 'equals';
}) {
  const filters: Record<string, unknown>[] = [];

  Object.entries(fields).forEach(([name, value]) => {
    if (!hasValue(value)) return;

    const type = source.properties[name]?.type;

    switch (type) {
      case 'title':
      case 'rich_text':
        filters.push({ property: name, [type]: { [match]: String(value) } });
        break;
      case 'number':
        filters.push({ property: name, number: { equals: Number(value) } });
        break;
      case 'select':
      case 'status':
      case 'email':
      case 'phone_number':
      case 'url':
      case 'date':
        filters.push({ property: name, [type]: { equals: String(value) } });
        break;
      case 'checkbox':
        filters.push({ property: name, checkbox: { equals: Boolean(value) } });
        break;
      case 'multi_select':
        (Array.isArray(value) ? value : [value]).forEach((item) => {
          filters.push({ property: name, multi_select: { contains: String(item) } });
        });

        break;
      case 'people':
        filters.push({ property: name, people: { contains: String(value) } });
        break;
    }
  });

  return filters;
}
