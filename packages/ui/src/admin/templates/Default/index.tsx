import {
  DefaultTemplate as PayloadDefaultTemplate,
  type DefaultTemplateProps as PayloadDefaultTemplateProps,
} from '@payloadcms/ui/rsc';
import type { FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

export type DefaultTemplateProps = Omit<
  PayloadDefaultTemplateProps,
  'globalSlug' | 'payload' | 'req' | 'user'
> & {
  /** The admin page's request. */
  req: FrogBotRequest;
  /**
   * The signed-in user, read with their field access: the view's `user` prop. The user menu, nav
   * and every slot's `user` get it. Not `req.user`, which keeps fields the user can't read.
   */
  user: PayloadDefaultTemplateProps['user'];
};

type IssuedRequest = FrogBotRequest & {
  [key: symbol]: unknown;
};

function getIssuedRuntime(req: FrogBotRequest): PayloadDefaultTemplateProps['payload'] {
  const issued = req as IssuedRequest;
  const payload = issued[Symbol.for('@frogbotai/request-runtime')];

  if (!issued.frogbot || !payload || typeof payload !== 'object') {
    throw new Error(
      '[frogbot] DefaultTemplate requires the request issued for the current admin page.',
    );
  }

  return payload as PayloadDefaultTemplateProps['payload'];
}

/**
 * The admin frame for a page that brings its own template, such as an agent's chat. It shows the
 * root `actions`, as Payload's own pages do; pass `viewActions` to show others.
 */
export function DefaultTemplate({ req, user, viewActions, ...props }: DefaultTemplateProps) {
  const payload = getIssuedRuntime(req);
  const rootActions = payload.config?.admin?.components?.actions;

  return (
    <PayloadDefaultTemplate
      {...props}
      payload={payload}
      req={toPayloadRequest(req)}
      user={user}
      viewActions={viewActions ?? (rootActions && [...rootActions].reverse())}
    />
  );
}
