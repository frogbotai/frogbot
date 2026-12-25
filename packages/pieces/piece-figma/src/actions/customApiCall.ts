import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'Figma',
  baseUrl: 'https://api.figma.com',
  reservedHeaders: ['X-Figma-Token'],
  authorize: ({ client, headers }) => client.authorize(headers),
});
