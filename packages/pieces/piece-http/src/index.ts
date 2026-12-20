import { definePiece } from 'frogbot/pieces';

import { fetchPage } from './actions/fetchPage.js';
import { parseUrl } from './actions/parseUrl.js';
import { sendRequest } from './actions/sendRequest.js';
import { httpOptions } from './config.js';

export const httpActions = ['sendRequest', 'fetchPage', 'parseUrl'] as const;
export const httpScopes = [] as const;

export const createHttp = definePiece({
  slug: 'http',
  label: 'HTTP',
  icon: 'web',
  admin: { description: 'Send HTTP requests, read web pages and parse URLs', group: 'Core' },
  options: httpOptions,
  actions: [sendRequest, fetchPage, parseUrl],
});
