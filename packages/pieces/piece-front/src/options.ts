import type { FrontClient } from './client.js';

function choices(path: string, labelKey: string) {
  return async ({ client }: { client: FrontClient }) => {
    const { _results: results } = await client.request('GET', path);

    if (!Array.isArray(results)) return [];

    return results.flatMap((entry) => {
      if (!entry || typeof entry !== 'object' || !('id' in entry) || typeof entry.id !== 'string') {
        return [];
      }

      const label =
        labelKey in entry && typeof entry[labelKey] === 'string' ? entry[labelKey] : entry.id;

      return [{ label, value: entry.id }];
    });
  };
}

export const conversations = choices('/conversations', 'subject');
export const contacts = choices('/contacts?limit=50', 'name');
export const tags = choices('/tags?limit=50', 'name');
export const teammates = choices('/teammates?limit=50', 'username');
export const channels = choices('/channels', 'name');
export const accounts = choices('/accounts', 'name');
export const links = choices('/links', 'name');
