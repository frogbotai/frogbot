import { type Endpoint, frogbotError, type FrogBotRequest } from 'frogbot';
import type { VM } from 'frogbot/vm';

import { changesIn } from './changes';
import { previewToken } from './previewToken';
import { vmOf } from './vm';

async function requireVM(req: FrogBotRequest): Promise<VM> {
  if (!req.user) throw frogbotError('auth.unauthenticated');

  const vm = await vmOf(req, String(req.routeParams?.chatId));

  if (!vm) throw frogbotError('vm.not-found', 'This chat has no VM yet.');

  return vm;
}

const shown = ({ environment, id, machine, state, stateReason }: VM) => ({
  id,
  environment,
  size: machine.size,
  state,
  stateReason,
});

/** What the chat page asks about its VM: `GET /api/workspace/:chatId`, and the calls under it. */
export const workspaceEndpoints: Endpoint[] = [
  {
    path: '/workspace/:chatId',
    method: 'get',
    async handler(req) {
      if (!req.user) throw frogbotError('auth.unauthenticated');

      const vm = await vmOf(req, String(req.routeParams?.chatId));

      return Response.json({ vm: vm ? shown(vm) : null });
    },
  },
  {
    path: '/workspace/:chatId/changes',
    method: 'get',
    async handler(req) {
      const vm = await requireVM(req);

      if (vm.state !== 'running') return Response.json({ state: vm.state });

      return Response.json({
        state: vm.state,
        ...(await changesIn(req, vm.id)),
      });
    },
  },
  {
    path: '/workspace/:chatId/preview',
    method: 'get',
    async handler(req) {
      const vm = await requireVM(req);
      const port = Number(new URL(req.url ?? '').searchParams.get('port'));

      if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw frogbotError('request.invalid', '`port` must be a port number.');
      }

      const token = previewToken(req.frogbot.config.secret, {
        vmId: vm.id,
        port,
      });

      return Response.json({ state: vm.state, url: `/preview/${token}/` });
    },
  },
  ...(['start', 'stop'] as const).map((action): Endpoint => ({
    path: `/workspace/:chatId/${action}`,
    method: 'post',
    async handler(req) {
      const { id } = await requireVM(req);

      await req.frogbot.vm[action]({ req, overrideAccess: false, id });

      return Response.json({
        vm: shown(await req.frogbot.vm.get({ req, overrideAccess: false, id })),
      });
    },
  })),
];
