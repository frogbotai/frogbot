import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'Xero',
  description:
    'Call a Xero accounting API path. Send the organization in the `Xero-Tenant-Id` header.',
  baseUrl: 'https://api.xero.com/api.xro/2.0',
  headers: { Accept: 'application/json' },
  authorize: ({ client, headers }) => client.authorize(headers),
});
