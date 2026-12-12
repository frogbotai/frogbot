import { defineCustomApiCall } from '../define.js';

export const customApiCall = defineCustomApiCall({
  name: 'GitLab',
  description:
    'Call any GitLab REST API endpoint on the connected GitLab, with a path under /api/v4 such as /user. Returns { status, headers, body }.',
  baseUrl: (client) => client.api,
  reservedHeaders: ['private-token', 'job-token', 'content-length', 'transfer-encoding'],
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});
