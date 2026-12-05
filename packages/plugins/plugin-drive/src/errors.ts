import { defineErrors } from 'frogbot';

/** Drive's error codes. */
export const driveError = defineErrors({
  'drive.signed-out': {
    status: 401,
    title: 'Sign in to use Drive.',
    hint: 'Send the request with a signed-in session or an API key.',
    docs: '/plugins/drive#endpoints',
  },
  'drive.invalid': {
    status: 400,
    title: 'The request body is not valid for this Drive endpoint.',
    hint: 'Check the body against the endpoint in the Drive docs.',
    exit: 2,
    docs: '/plugins/drive#endpoints',
  },
  'drive.not-found': {
    status: 404,
    title: 'That file or folder was not found.',
    hint: 'Check its id, and that you can open it.',
    docs: '/plugins/drive#sharing',
  },
  'drive.forbidden': {
    status: 403,
    title: "You can't change that file or folder.",
    hint: 'Ask its owner, or someone it is shared with to edit, to share it with you.',
    docs: '/plugins/drive#sharing',
  },
  'drive.cycle': {
    status: 400,
    title: "A folder can't move into itself.",
    hint: 'Pick a target folder outside the folder you are moving.',
    exit: 2,
    docs: '/plugins/drive#endpoints',
  },
  'drive.version-conflict': {
    status: 409,
    title: 'Someone saved this file since you opened it.',
    hint: 'Look at `latestVersion`, then restore again with it as `expectedVersion`.',
    docs: '/plugins/drive#versions',
  },
});
