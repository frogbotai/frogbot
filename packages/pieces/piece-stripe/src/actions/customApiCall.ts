import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'Stripe',
  baseUrl: 'https://api.stripe.com',
  bodyEncoding: 'form',
  formArrays: 'index',
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});
