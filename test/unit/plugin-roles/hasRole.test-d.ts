import type { FrogBotRequest } from 'frogbot';

import { allow, getRoles, hasRole } from '../../../packages/plugins/plugin-roles/src/index.js';

declare module 'frogbot' {
  interface GeneratedTypes {
    roles: 'admin' | 'member';
  }
}

declare const req: FrogBotRequest;

hasRole(req, 'admin');
void getRoles(req).then((roles) => roles.includes('admin'));
allow('member');
allow({ role: 'member', own: 'user' });

// @ts-expect-error Unlisted role slug.
hasRole(req, 'finence');
// @ts-expect-error Unlisted role slug.
allow('finence');
// @ts-expect-error Unlisted role slug.
allow({ role: 'finence', own: 'user' });
// @ts-expect-error Unlisted role slug.
void getRoles(req).then((roles) => roles.includes('finence'));
