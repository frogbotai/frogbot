import { notionVersion } from '../client.js';
import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'Notion',
  baseUrl: 'https://api.notion.com/v1',
  headers: { 'notion-version': notionVersion },
  authorize: ({ client, headers }) => client.authorize(headers),
});
