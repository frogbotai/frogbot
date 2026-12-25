import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'Resend',
  baseUrl: 'https://api.resend.com',
  authorize: ({ client, headers }) => client.authorize(headers),
});
