import { defineErrors } from 'frogbot';

const docs = '/plugins/saml#errors';

/** The SAML plugin's error codes. */
export const samlError = defineErrors({
  'saml.body-too-large': {
    status: 413,
    title: 'The SAML response is too large.',
    hint: 'The sign-in response must be at most 256 KB. Check the identity provider sends one assertion.',
    docs,
  },
  'saml.media-type': {
    status: 415,
    title: 'The SAML response has the wrong media type.',
    hint: 'Post the response as application/x-www-form-urlencoded with the HTTP-POST binding.',
    docs,
  },
  'saml.response': {
    status: 400,
    title: "The SAML response couldn't be accepted.",
    hint: 'Sign in again. If it keeps failing, check the identity provider settings against the metadata URL.',
    docs,
  },
  'saml.encrypted-assertion': {
    status: 400,
    title: 'Encrypted SAML assertions are not supported.',
    hint: 'Turn off assertion encryption for this app in the identity provider.',
    docs,
  },
  'saml.flow': {
    status: 400,
    title: 'This sign-in expired, was already used or was started in another browser.',
    hint: 'Start sign-in again from the same browser.',
    docs,
  },
  'saml.email': {
    status: 400,
    title: 'The identity provider sent no usable email.',
    hint: 'Map exactly one email to the source the plugin reads (`email` option).',
    docs,
  },
  'saml.subject': {
    status: 400,
    title: 'The identity provider sent no usable subject.',
    hint: 'Map exactly one stable ID to the source the plugin reads (`subject` option).',
    docs,
  },
  'saml.subject-mismatch': {
    status: 403,
    title: 'This sign-in belongs to another account.',
    hint: 'The identity provider ID linked to this account differs. A developer can remove the link.',
    exit: 3,
    docs,
  },
});

/** A SAML error code. */
export type SamlErrorCode = Parameters<typeof samlError>[0];
