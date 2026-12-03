import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { defineAction, defineCustomApiCall } from './define.js';
import { loadAttachment } from './files.js';
import { boardOptions, labelOptions, listOptions } from './options.js';
import { attachmentOutput, cardOutput, emptyOutput } from './schemas.js';

const cardIdInput = z.object({ cardId: z.string().min(1).meta({ label: 'Card ID' }) });
const attachmentIdInput = cardIdInput.extend({
  attachmentId: z.string().min(1).meta({ label: 'Attachment ID' }),
});

export const createCard = defineAction({
  slug: 'createCard',
  label: { en: 'Create card' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Trello card ${name}`,
          'created a Trello card',
        )
      : `created ${calls.length} Trello cards`,
  description: 'Create a Trello card.',
  input: z.object({
    boardId: z.string().min(1).meta({ label: 'Board' }),
    listId: z.string().min(1).meta({ label: 'List' }),
    name: z.string().min(1).meta({ label: 'Task name' }),
    description: z.string().optional().meta({ label: 'Task description' }),
    position: z.enum(['top', 'bottom']).optional(),
    labelIds: z.array(z.string()).optional().meta({ label: 'Labels' }),
  }),
  output: cardOutput,
  idempotent: false,
  options: { boardId: boardOptions, listId: listOptions, labelIds: labelOptions },
  async run({ client, input }) {
    return client.request('cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        desc: input.description,
        pos: input.position,
        idLabels: input.labelIds,
      }),
      query: { idList: input.listId },
    });
  },
});

export const getCard = defineAction({
  slug: 'getCard',
  label: { en: 'Get card' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Trello card' : `got ${calls.length} Trello cards`,
  description: 'Get a Trello card by ID.',
  input: cardIdInput,
  output: cardOutput,
  idempotent: true,
  async run({ client, input }) {
    return client.getCard(input.cardId);
  },
});

export const updateCard = defineAction({
  slug: 'updateCard',
  label: { en: 'Update card' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `updated Trello card ${name}`,
          'updated a Trello card',
        )
      : `updated ${calls.length} Trello cards`,
  description: 'Update a Trello card.',
  input: z.object({
    cardId: z.string().min(1),
    boardId: z.string().optional(),
    listId: z.string().optional(),
    name: z.string().optional(),
    description: z.string().optional(),
    position: z.enum(['top', 'bottom']).optional(),
    labelIds: z.array(z.string()).optional(),
    archived: z.boolean().optional(),
    due: z.string().datetime().optional(),
  }),
  output: cardOutput,
  idempotent: true,
  options: { boardId: boardOptions, listId: listOptions, labelIds: labelOptions },
  async run({ client, input }) {
    return client.request(`cards/${input.cardId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        desc: input.description,
        idList: input.listId,
        pos: input.position,
        idLabels: input.labelIds,
        closed: input.archived,
        due: input.due,
      }),
    });
  },
});

export const deleteCard = defineAction({
  slug: 'deleteCard',
  label: { en: 'Delete card' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Trello card' : `deleted ${calls.length} Trello cards`,
  description: 'Permanently delete a Trello card.',
  input: cardIdInput,
  output: emptyOutput,
  idempotent: false,
  async run({ client, input }) {
    return client.request(`cards/${input.cardId}`, { method: 'DELETE' });
  },
});

export const listCardAttachments = defineAction({
  slug: 'listCardAttachments',
  label: { en: 'List card attachments' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'listed attachments on a Trello card'
      : `listed attachments on ${calls.length} Trello cards`,
  description: 'List attachments on a Trello card.',
  input: cardIdInput,
  output: z.array(attachmentOutput),
  idempotent: true,
  async run({ client, input }) {
    return client.request(`cards/${input.cardId}/attachments`);
  },
});

export const addCardAttachment = defineAction({
  slug: 'addCardAttachment',
  label: { en: 'Add card attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'attached a file to a Trello card'
      : `attached ${calls.length} files to Trello cards`,
  description: 'Upload an attachment to a Trello card.',
  input: cardIdInput.extend({
    attachment: z.object({
      fileId: z.union([z.string(), z.number()]),
      name: z.string().optional(),
    }),
    name: z.string().optional(),
    mimeType: z.string().optional(),
    setCover: z.boolean().optional(),
  }),
  output: attachmentOutput,
  idempotent: false,
  async run({ client, input, req, overrideAccess }) {
    const attachment = await loadAttachment(req, input.attachment, overrideAccess);
    const form = new FormData();

    form.append('file', attachment.data, attachment.name);

    return client.request(`cards/${input.cardId}/attachments`, {
      method: 'POST',
      body: form,
      query: {
        mimeType: input.mimeType ?? attachment.type,
        name: input.name,
        setCover: input.setCover,
      },
    });
  },
});

export const getCardAttachment = defineAction({
  slug: 'getCardAttachment',
  label: { en: 'Get card attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got a Trello card attachment'
      : `got ${calls.length} Trello card attachments`,
  description: 'Get one attachment from a Trello card.',
  input: attachmentIdInput,
  output: attachmentOutput,
  idempotent: true,
  async run({ client, input }) {
    return client.request(`cards/${input.cardId}/attachments/${input.attachmentId}`);
  },
});

export const deleteCardAttachment = defineAction({
  slug: 'deleteCardAttachment',
  label: { en: 'Delete card attachment' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deleted a Trello card attachment'
      : `deleted ${calls.length} Trello card attachments`,
  description: 'Permanently delete an attachment from a Trello card.',
  input: attachmentIdInput,
  output: emptyOutput,
  idempotent: false,
  async run({ client, input }) {
    return client.request(`cards/${input.cardId}/attachments/${input.attachmentId}`, {
      method: 'DELETE',
    });
  },
});

export const customApiCall = defineCustomApiCall({
  name: 'Trello',
  baseUrl: 'https://api.trello.com/1',
  authorize: ({ client, url }) => client.authorize(url),
});
