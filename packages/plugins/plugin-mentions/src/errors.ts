import { defineErrors } from 'frogbot';

/** The mentions plugin's error codes. */
export const mentionsError = defineErrors({
  'mentions.backfill-running': {
    status: 409,
    title: 'Existing mentions are already being indexed.',
    hint: 'Wait for the running backfill job to finish, then start another if you need one.',
    docs: '/plugins/mentions#existing-content',
  },
});
