import { credentialFilesReq, credentialReq } from '../pieces/fetchRecorder.js';

export type { Call } from '../pieces/fetchRecorder.js';
export { body, calls, json, stubFetch as stubJira } from '../pieces/fetchRecorder.js';

export const site = 'https://acme.atlassian.net';
export const api = `${site}/rest/api/3`;
export const agile = `${site}/rest/agile/1.0`;
export const token = { email: 'dana@acme.com', apiToken: 'jira-token' };
export const oauth = { accessToken: 'atlassian-token' };
export const basic = `Basic ${Buffer.from('dana@acme.com:jira-token').toString('base64')}`;

export const req = (credential: unknown = token, extra?: Record<string, unknown>) =>
  credentialReq(credential, extra);

export const filesReq = (credential: unknown = token) => credentialFilesReq(credential);
