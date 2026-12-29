import { definePiece } from 'frogbot/pieces';

import {
  customApiCall,
  downloadRecording,
  getMessage,
  lookupPhoneNumber,
  makeCall,
  sendSms,
} from './actions.js';
import { createTwilioClient } from './client.js';
import { twilioAuth } from './config.js';
import {
  callCompleted,
  incomingSms,
  phoneNumberAdded,
  recordingCompleted,
  transcriptionCompleted,
} from './triggers.js';

export const createTwilio = definePiece({
  slug: 'twilio',
  label: 'Twilio',
  icon: 'brand-twilio',
  admin: {
    description: 'Send messages, place calls, retrieve media, and monitor Twilio resources',
    group: 'Communication',
  },
  auth: twilioAuth,
  client: createTwilioClient,
  actions: [sendSms, lookupPhoneNumber, makeCall, getMessage, downloadRecording, customApiCall],
  triggers: [
    incomingSms,
    phoneNumberAdded,
    recordingCompleted,
    transcriptionCompleted,
    callCompleted,
  ],
});
