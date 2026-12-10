import { describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({ toast: vi.fn(), useTranslation: vi.fn() }));

const { describeError, sentence } =
  await import('../../../../../packages/ui/src/admin/views/notify.js');

const { SaveRecordError } =
  await import('../../../../../packages/ui/src/admin/views/records/saveRecordError.js');

const t = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;

const describe_ = (error: unknown, online = true) =>
  describeError(error, { object: 'task', online, t });

describe('describeError', () => {
  it("shows Payload's field messages for a validation error", () => {
    const body = {
      errors: [
        {
          data: { errors: [{ message: 'Title is required.' }, { message: 'Due is invalid.' }] },
          message: 'The following field is invalid: title',
          name: 'ValidationError',
        },
      ],
    };

    expect(describe_(new SaveRecordError('Bad Request', 400, body))).toBe(
      'Title is required. Due is invalid.',
    );
  });

  it('names access and conflict answers by status', () => {
    expect(describe_(new SaveRecordError('Forbidden', 403))).toBe(
      'frogbot:toastNoAccess {"object":"task"}',
    );
    expect(describe_(new SaveRecordError('Unauthorized', 401))).toBe(
      'frogbot:toastNoAccess {"object":"task"}',
    );
    expect(describe_(new SaveRecordError('Conflict', 409))).toBe(
      'frogbot:toastConflict {"object":"task"}',
    );
  });

  it("says Couldn't save for any other refusal, never the raw status text", () => {
    expect(describe_(new SaveRecordError('Internal Server Error', 500))).toBe(
      'frogbot:toastCouldNotSave {"object":"task"}',
    );
  });

  it('tells offline from unreachable for a request that never arrived', () => {
    expect(describe_(new TypeError('Failed to fetch'), false)).toBe('frogbot:toastOffline');
    expect(describe_(new TypeError('Failed to fetch'), true)).toBe('frogbot:toastUnreachable');
  });

  it("shows a string as it is and another error's own message", () => {
    expect(describe_('Link copied')).toBe('Link copied');
    expect(describe_(new Error('The record changed'))).toBe('The record changed');
    expect(describe_(undefined)).toBe('frogbot:toastCouldNotSave {"object":"task"}');
  });
});

describe('sentence', () => {
  it('capitalizes the first letter only', () => {
    expect(sentence('task deleted')).toBe('Task deleted');
    expect(sentence('')).toBe('');
  });
});
