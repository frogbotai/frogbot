import { credentialReq } from '../pieces/fetchRecorder.js';

export type { Call } from '../pieces/fetchRecorder.js';
export {
  body,
  calls,
  json,
  path,
  query,
  stubFetch as stubHubSpot,
} from '../pieces/fetchRecorder.js';

export const api = 'https://api.hubapi.com';
export const token = { accessToken: 'hubspot-token' };

export const req = (extra?: Record<string, unknown>) => credentialReq(token, extra);
