import { createPieceFile, filesCollectionSlug, savedPieceFile } from 'frogbot/pieces';
import { z } from 'zod';

import type { TwilioClient } from './client.js';
import { defineAction, defineCustomApiCall } from './define.js';
import { listAll } from './pagination.js';

const resource = z.looseObject({ sid: z.string() });
const phoneNumber = z.string().min(1);
const makeCallInput = z.object({
  from: phoneNumber,
  to: phoneNumber,
  message: z.string().min(1),
  voice: z.enum(['alice', 'man', 'woman']).optional(),
  language: z.enum(['en-US', 'en-GB', 'es-ES', 'fr-FR', 'de-DE']).optional(),
  sendDigits: z.string().optional(),
  timeout: z.number().int().positive().optional(),
});

const downloadRecordingInput = z.object({
  recordingSid: z.string().min(1),
  format: z.enum(['mp3', 'wav']).default('mp3'),
  channels: z.union([z.literal(1), z.literal(2)]).optional(),
});

async function phoneNumberOptions({
  client,
  signal,
}: {
  client: TwilioClient;
  signal?: AbortSignal;
}) {
  const numbers = await listAll<{ friendly_name: string; phone_number: string }>(client, {
    resource: 'IncomingPhoneNumbers',
    key: 'incoming_phone_numbers',
    signal,
  });

  return numbers.map((number) => ({
    label: number.friendly_name,
    value: number.phone_number,
  }));
}

export const sendSms = defineAction({
  slug: 'sendSms',
  label: { en: 'Send SMS' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Twilio SMS' : `sent ${calls.length} Twilio SMS messages`,
  description: 'Send an SMS message',
  idempotent: false,
  input: z.object({ from: phoneNumber, to: phoneNumber, body: z.string().min(1) }),
  output: resource,
  options: { from: phoneNumberOptions },
  async run({ input, client, signal }) {
    return client.request({
      method: 'POST',
      path: `/2010-04-01/Accounts/${client.accountSid}/Messages.json`,
      body: { From: input.from, To: input.to, Body: input.body },
      signal,
    });
  },
});

export const lookupPhoneNumber = defineAction({
  slug: 'lookupPhoneNumber',
  label: { en: 'Look up phone number' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'looked up a phone number in Twilio'
      : `looked up ${calls.length} phone numbers in Twilio`,
  description: 'Look up carrier and line-type information for a phone number',
  idempotent: true,
  input: z.object({ phoneNumber }),
  output: z.looseObject({ phone_number: z.string() }),
  async run({ input, client, signal }) {
    return client.request({
      service: 'lookup',
      path: `/v2/PhoneNumbers/${encodeURIComponent(input.phoneNumber)}`,
      query: { Fields: 'line_type_intelligence' },
      signal,
    });
  },
});

export const makeCall = defineAction({
  slug: 'makeCall',
  label: { en: 'Make call' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'made a Twilio call' : `made ${calls.length} Twilio calls`,
  description: 'Call a number and speak a message',
  idempotent: false,
  input: makeCallInput,
  output: resource,
  options: { from: phoneNumberOptions },
  async run({ input, client, signal }) {
    const attributes = [
      input.voice ? ` voice="${input.voice}"` : '',
      input.language ? ` language="${input.language}"` : '',
    ].join('');

    const message = input.message
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');

    return client.request({
      method: 'POST',
      path: `/2010-04-01/Accounts/${client.accountSid}/Calls.json`,
      body: {
        From: input.from,
        To: input.to,
        Twiml: `<Response><Say${attributes}>${message}</Say></Response>`,
        SendDigits: input.sendDigits,
        Timeout: input.timeout,
      },
      signal,
    });
  },
});

export const getMessage = defineAction({
  slug: 'getMessage',
  label: { en: 'Get message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Twilio message' : `got ${calls.length} Twilio messages`,
  description: 'Get a message by SID',
  idempotent: true,
  input: z.object({ messageSid: z.string().min(1) }),
  output: resource,
  async run({ input, client, signal }) {
    return client.request({
      path: `/2010-04-01/Accounts/${client.accountSid}/Messages/${encodeURIComponent(input.messageSid)}.json`,
      signal,
    });
  },
});

export const downloadRecording = defineAction({
  slug: 'downloadRecording',
  label: { en: 'Download recording' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'downloaded a Twilio call recording'
      : `downloaded ${calls.length} Twilio call recordings`,
  description: 'Download a call recording',
  idempotent: true,
  input: downloadRecordingInput,
  output: savedPieceFile,
  async run({ input, client, req, signal, overrideAccess }) {
    filesCollectionSlug(req, 'Twilio');

    const data = await client.request({
      path: `/2010-04-01/Accounts/${client.accountSid}/Recordings/${encodeURIComponent(input.recordingSid)}.${input.format}`,
      query: { RequestedChannels: input.channels },
      binary: true,
      signal,
    });

    return createPieceFile(req, 'Twilio', {
      overrideAccess,
      file: {
        data,
        name: `${input.recordingSid}.${input.format}`,
        mimeType: input.format === 'mp3' ? 'audio/mpeg' : 'audio/wav',
      },
    });
  },
});

export const customApiCall = defineCustomApiCall({
  name: 'Twilio',
  baseUrl: 'https://api.twilio.com',
  bodyEncoding: 'form',
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});
