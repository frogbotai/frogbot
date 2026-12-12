import { expect } from 'vitest';

import { parseSse } from '../../__helpers/gateway/parse-sse.js';
import { FIXTURE_FACTS, fixtureBase64, fixtureDataUrl, type LiveFixture } from '../../live/live.js';
import { type LiveApp, post, postRaw } from './routes.js';

const MAX_TOKENS = 2048;

const RECEIPT_QUESTION = 'What is the TOTAL on this receipt? Reply with just the amount.';
const PDF_QUESTION = 'What renewal code does this agreement mention? Reply with just the code.';

type ChatMessage = {
  role: string;
  content?: unknown;
  tool_calls?: ChatToolCall[];
  tool_call_id?: string;
};

type ChatToolCall = {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
};

export type ChatBody = {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: ChatToolCall[];
      reasoning_content?: string;
      reasoning_details?: unknown[];
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
  };
};

type MessagesBlock = {
  type?: string;
  text?: string;
  thinking?: string;
  signature?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
};

export type MessagesBody = {
  content?: MessagesBlock[];
  stop_reason?: string | null;
  usage?: { cache_read_input_tokens?: number };
};

export type ResponsesBody = {
  status?: string;
  output_text?: string;
  output?: Array<{ type?: string }>;
  usage?: {
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
  };
};

function chatImage(name: LiveFixture) {
  return { type: 'image_url', image_url: { url: fixtureDataUrl(name) } };
}

function chatPdf() {
  return {
    type: 'file',
    file: { filename: 'agreement.pdf', file_data: fixtureDataUrl('agreement.pdf') },
  };
}

function messagesImage(name: LiveFixture) {
  return {
    type: 'image',
    source: { type: 'base64', media_type: 'image/png', data: fixtureBase64(name) },
  };
}

function messagesPdf() {
  return {
    type: 'document',
    source: { type: 'base64', media_type: 'application/pdf', data: fixtureBase64('agreement.pdf') },
  };
}

function responsesImage(name: LiveFixture) {
  return { type: 'input_image', image_url: fixtureDataUrl(name) };
}

function responsesPdf() {
  return {
    type: 'input_file',
    filename: 'agreement.pdf',
    file_data: fixtureDataUrl('agreement.pdf'),
  };
}

export async function chat(app: LiveApp, body: Record<string, unknown>): Promise<ChatBody> {
  const response = await post<ChatBody>(app, '/v1/chat/completions', {
    max_tokens: MAX_TOKENS,
    ...body,
  });

  expect(response.status, JSON.stringify(response.body)).toBe(200);

  return response.body;
}

async function chatText(app: LiveApp, body: Record<string, unknown>): Promise<string> {
  const result = await chat(app, body);

  return result.choices?.[0]?.message?.content ?? '';
}

export async function messages(app: LiveApp, body: Record<string, unknown>): Promise<MessagesBody> {
  const response = await post<MessagesBody>(app, '/v1/messages', {
    max_tokens: MAX_TOKENS,
    ...body,
  });

  expect(response.status, JSON.stringify(response.body)).toBe(200);

  return response.body;
}

export function messagesText(body: MessagesBody): string {
  return (body.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
}

export async function responses(
  app: LiveApp,
  body: Record<string, unknown>,
): Promise<ResponsesBody> {
  const response = await post<ResponsesBody>(app, '/v1/responses', {
    max_output_tokens: MAX_TOKENS,
    ...body,
  });

  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.body.status).toBe('completed');

  return response.body;
}

async function streamChatText(app: LiveApp, body: Record<string, unknown>): Promise<string> {
  const response = await postRaw(app, '/v1/chat/completions', {
    max_tokens: MAX_TOKENS,
    stream: true,
    ...body,
  });

  expect(response.status).toBe(200);

  const frames = parseSse(await response.text()).filter((frame) => frame.data !== '[DONE]');

  return frames
    .map((frame) => JSON.parse(frame.data) as { choices?: Array<{ delta?: { content?: string } }> })
    .map((chunk) => chunk.choices?.[0]?.delta?.content ?? '')
    .join('');
}

export async function expectChatVision(app: LiveApp, model: string): Promise<void> {
  const text = await chatText(app, {
    model,
    messages: [
      {
        role: 'user',
        content: [{ type: 'text', text: RECEIPT_QUESTION }, chatImage('receipt.png')],
      },
    ],
  });

  expect(text).toMatch(FIXTURE_FACTS.receiptTotal);
}

export async function expectChatVisionStream(app: LiveApp, model: string): Promise<void> {
  const text = await streamChatText(app, {
    model,
    messages: [
      {
        role: 'user',
        content: [{ type: 'text', text: RECEIPT_QUESTION }, chatImage('receipt.png')],
      },
    ],
  });

  expect(text).toMatch(FIXTURE_FACTS.receiptTotal);
}

export async function expectMessagesVision(app: LiveApp, model: string): Promise<void> {
  const body = await messages(app, {
    model,
    messages: [
      {
        role: 'user',
        content: [messagesImage('receipt.png'), { type: 'text', text: RECEIPT_QUESTION }],
      },
    ],
  });

  expect(messagesText(body)).toMatch(FIXTURE_FACTS.receiptTotal);
}

export async function expectResponsesVision(app: LiveApp, model: string): Promise<void> {
  const body = await responses(app, {
    model,
    input: [
      {
        role: 'user',
        content: [{ type: 'input_text', text: RECEIPT_QUESTION }, responsesImage('receipt.png')],
      },
    ],
  });

  expect(body.output_text).toMatch(FIXTURE_FACTS.receiptTotal);
}

export async function expectChatMultiImage(app: LiveApp, model: string): Promise<void> {
  const text = await chatText(app, {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Image 1:' },
          chatImage('receipt.png'),
          { type: 'text', text: 'Image 2:' },
          chatImage('shapes.png'),
          {
            type: 'text',
            text: 'What is the cafe name in image 1, and what colour is the circle in image 2? Answer in one short sentence.',
          },
        ],
      },
    ],
  });

  expect(text).toMatch(FIXTURE_FACTS.cafeName);
  expect(text).toMatch(FIXTURE_FACTS.circleColor);
}

export async function expectChatImageFollowUp(app: LiveApp, model: string): Promise<void> {
  const history: ChatMessage[] = [
    {
      role: 'user',
      content: [{ type: 'text', text: 'Here is a picture of shapes.' }, chatImage('shapes.png')],
    },
  ];

  const first = await chatText(app, { model, messages: history });

  history.push({ role: 'assistant', content: first });

  history.push({
    role: 'user',
    content: 'What colour is the square in the picture I sent? Reply with one word.',
  });

  const text = await chatText(app, { model, messages: history });

  expect(text).toMatch(FIXTURE_FACTS.squareColor);
}

export async function expectChatPdf(app: LiveApp, model: string): Promise<void> {
  const text = await chatText(app, {
    model,
    messages: [{ role: 'user', content: [{ type: 'text', text: PDF_QUESTION }, chatPdf()] }],
  });

  expect(text).toMatch(FIXTURE_FACTS.renewalCode);
}

export async function expectMessagesPdf(app: LiveApp, model: string): Promise<void> {
  const body = await messages(app, {
    model,
    messages: [{ role: 'user', content: [messagesPdf(), { type: 'text', text: PDF_QUESTION }] }],
  });

  expect(messagesText(body)).toMatch(FIXTURE_FACTS.renewalCode);
}

export async function expectResponsesPdf(app: LiveApp, model: string): Promise<void> {
  const body = await responses(app, {
    model,
    input: [
      { role: 'user', content: [{ type: 'input_text', text: PDF_QUESTION }, responsesPdf()] },
    ],
  });

  expect(body.output_text).toMatch(FIXTURE_FACTS.renewalCode);
}

export async function expectChatAudio(app: LiveApp, model: string): Promise<void> {
  const text = await chatText(app, {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Transcribe this recording exactly.' },
          {
            type: 'input_audio',
            input_audio: { data: fixtureBase64('speech.wav'), format: 'wav' },
          },
        ],
      },
    ],
  });

  expect(text).toMatch(FIXTURE_FACTS.speech);
}

const EXPENSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    merchant: { type: 'string' },
    total: { type: 'number' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { name: { type: 'string' }, price: { type: 'number' } },
        required: ['name', 'price'],
      },
    },
  },
  required: ['merchant', 'total', 'items'],
};

const RECEIPT_TEXT =
  'FROGBOT CAFE\nLatte $5.50\nAvocado toast $12.00\nPond salad $18.25\nTax $6.42\nTOTAL $42.17';

type Expense = { merchant: string; total: number; items: Array<{ name: string; price: number }> };

function expectExpense(raw: string | null | undefined): void {
  const expense = JSON.parse(raw ?? '') as Expense;

  expect(expense.merchant).toMatch(FIXTURE_FACTS.cafeName);
  expect(expense.total).toBeCloseTo(42.17, 2);

  expect(expense.items.map((item) => item.name.toLowerCase())).toEqual(
    expect.arrayContaining(['latte', 'avocado toast', 'pond salad']),
  );
}

export async function expectChatStructuredOutput(app: LiveApp, model: string): Promise<void> {
  const text = await chatText(app, {
    model,
    messages: [
      { role: 'user', content: `Extract this receipt as an expense record.\n\n${RECEIPT_TEXT}` },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'expense', strict: true, schema: EXPENSE_SCHEMA },
    },
  });

  expectExpense(text);
}

export async function expectResponsesStructuredOutput(app: LiveApp, model: string): Promise<void> {
  const body = await responses(app, {
    model,
    input: `Extract this receipt as an expense record.\n\n${RECEIPT_TEXT}`,
    text: {
      format: { type: 'json_schema', name: 'expense', strict: true, schema: EXPENSE_SCHEMA },
    },
  });

  expectExpense(body.output_text);
}

const RECORD_EXPENSE_TOOL = {
  type: 'function',
  function: {
    name: 'record_expense',
    description: 'Record an expense from a receipt',
    parameters: {
      type: 'object',
      properties: { merchant: { type: 'string' }, amount: { type: 'number' } },
      required: ['merchant', 'amount'],
    },
  },
};

export async function expectChatVisionToolCall(app: LiveApp, model: string): Promise<void> {
  const body = await chat(app, {
    model,
    tools: [RECORD_EXPENSE_TOOL],
    tool_choice: 'required',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Record this receipt as an expense.' },
          chatImage('receipt.png'),
        ],
      },
    ],
  });

  const call = body.choices?.[0]?.message?.tool_calls?.[0];

  expect(call?.function?.name).toBe('record_expense');

  const args = JSON.parse(call?.function?.arguments ?? '{}') as { amount?: number };

  expect(args.amount).toBeCloseTo(42.17, 2);
}
