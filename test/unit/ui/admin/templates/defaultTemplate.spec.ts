import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  DefaultTemplate: vi.fn(() => null),
}));

vi.mock('@payloadcms/ui/rsc', () => mocks);

const { DefaultTemplate } =
  await import('../../../../../packages/ui/src/admin/templates/Default/index.js');

describe('DefaultTemplate', () => {
  it('recovers the issued runtime after Next clones the request', () => {
    const payload = { config: {}, importMap: {} };
    const issuedReq = { frogbot: {} };

    Object.defineProperty(issuedReq, Symbol.for('@frogbotai/request-runtime'), {
      enumerable: true,
      value: payload,
    });

    const req = { ...issuedReq };

    const element = DefaultTemplate({
      i18n: {},
      req,
      visibleEntities: { collections: [], globals: [] },
    } as never);

    expect(element.type).toBe(mocks.DefaultTemplate);
    expect(element.props.payload).toBe(payload);
    expect(element.props.req).toBe(req);
    expect('payload' in req).toBe(false);
  });

  it("passes the user it's given, not the request's unfiltered user", () => {
    const issuedReq = { frogbot: {}, user: { id: 1, secret: 'raw' } };

    Object.defineProperty(issuedReq, Symbol.for('@frogbotai/request-runtime'), {
      enumerable: true,
      value: { config: {}, importMap: {} },
    });

    const user = { id: 1 };
    const element = DefaultTemplate({
      i18n: {},
      req: issuedReq,
      user,
      visibleEntities: { collections: [], globals: [] },
    } as never);

    expect(element.props.user).toBe(user);
    expect(
      DefaultTemplate({
        i18n: {},
        req: issuedReq,
        user: undefined,
        visibleEntities: { collections: [], globals: [] },
      } as never).props.user,
    ).toBeUndefined();
  });

  it('shows the root `actions` on a page that brings its own template, in the order Payload uses', () => {
    const issuedReq = { frogbot: {} };

    Object.defineProperty(issuedReq, Symbol.for('@frogbotai/request-runtime'), {
      enumerable: true,
      value: {
        config: { admin: { components: { actions: ['/First#First', '/Second#Second'] } } },
        importMap: {},
      },
    });

    const props = {
      i18n: {},
      req: issuedReq,
      visibleEntities: { collections: [], globals: [] },
    } as never;

    expect(DefaultTemplate(props).props.viewActions).toEqual(['/Second#Second', '/First#First']);
    expect(
      DefaultTemplate({ ...(props as object), viewActions: ['/Own#Own'] } as never).props
        .viewActions,
    ).toEqual(['/Own#Own']);
  });

  it('rejects a manually forged public request', () => {
    expect(() =>
      DefaultTemplate({
        i18n: {},
        req: { frogbot: {} },
        visibleEntities: { collections: [], globals: [] },
      } as never),
    ).toThrow('[frogbot] DefaultTemplate requires the request issued for the current admin page.');
  });
});
