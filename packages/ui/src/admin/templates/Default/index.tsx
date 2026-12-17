import {
  DefaultTemplate as PayloadDefaultTemplate,
  type DefaultTemplateProps as PayloadDefaultTemplateProps,
} from '@payloadcms/ui/rsc';
import type { FrogBotRequest } from 'frogbot';
import { toPayloadRequest } from 'frogbot/internal';

export type DefaultTemplateProps = Omit<
  PayloadDefaultTemplateProps,
  'globalSlug' | 'payload' | 'req'
> & {
  /** The admin page's request. Without `user`, the template's user menu and nav show its `user`. */
  req: FrogBotRequest;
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

export function DefaultTemplate({ req, user, ...props }: DefaultTemplateProps) {
  const payloadReq = toPayloadRequest(req);

  return (
    <PayloadDefaultTemplate
      {...props}
      payload={getIssuedRuntime(req)}
      req={payloadReq}
      user={user ?? payloadReq.user ?? undefined}
    />
  );
}
