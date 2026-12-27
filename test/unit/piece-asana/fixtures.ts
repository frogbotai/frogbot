import { credentialFilesReq, credentialReq } from '../pieces/fetchRecorder.js';

export { body, calls, json, query, stubFetch as stubAsana } from '../pieces/fetchRecorder.js';

export const api = 'https://app.asana.com/api/1.0';
export const token = { accessToken: 'asana-token' };

export const req = (extra?: Record<string, unknown>) => credentialReq(token, extra);

export const filesReq = () => credentialFilesReq(token);
