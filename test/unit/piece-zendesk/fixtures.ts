import { credentialFilesReq, credentialReq } from '../pieces/fetchRecorder.js';

export {
  body,
  calls,
  json,
  path,
  query,
  stubFetch as stubZendesk,
} from '../pieces/fetchRecorder.js';

export const origin = 'https://acme.zendesk.com';
export const api = `${origin}/api/v2`;
export const auth = { subdomain: 'acme', email: 'admin@acme.com', apiToken: 'zd-token' };
export const basic = `Basic ${Buffer.from('admin@acme.com/token:zd-token').toString('base64')}`;

export const req = (extra?: Record<string, unknown>) => credentialReq(auth, extra);

export const filesReq = () => credentialFilesReq(auth);
