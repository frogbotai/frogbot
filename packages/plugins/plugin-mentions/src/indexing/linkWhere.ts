import type { FrogBotRequest, Where } from 'frogbot';

type Link = { relationTo: string; value: number | string };

/**
 * The mentions whose `source` or `target` is one record. Naming the record as a whole lets SQL
 * databases use the relationship's index. A collection with its own number ids asks for the
 * collection and the id apart, because MongoDB takes such a number for the start of an object id.
 */
export function linkWhere(req: FrogBotRequest, field: 'source' | 'target', link: Link): Where {
  const { flattenedFields } = req.frogbot.collections[link.relationTo].config;

  if (flattenedFields.some(({ name, type }) => name === 'id' && type === 'number')) {
    return {
      and: [
        { [`${field}.relationTo`]: { equals: link.relationTo } },
        { [`${field}.value`]: { equals: link.value } },
      ],
    };
  }

  return { [field]: { equals: link } };
}
