import { credentialReq } from '../pieces/fetchRecorder.js';

export type { Call } from '../pieces/fetchRecorder.js';
export {
  body,
  calls,
  json,
  path,
  query,
  stubFetch as stubSalesforce,
} from '../pieces/fetchRecorder.js';

export const instance = 'https://acme.my.salesforce.com';
export const data = '/services/data/v68.0';
export const auth = {
  accessToken: 'salesforce-token',
  instanceUrl: instance,
  identityUrl: 'https://login.salesforce.com/id/00D000000000001AAA/005000000000001AAA',
};

export const req = (extra?: Record<string, unknown>) => credentialReq(auth, extra);
