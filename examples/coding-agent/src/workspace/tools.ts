import type { Tool } from 'frogbot';
import { z } from 'zod';

import { changesIn } from './changes';
import { vmOf } from './vm';

const nothing = z.object({});

type ToolChat = { chatId: string };

const chatOf = (chatId: number | string | undefined): ToolChat => {
  if (chatId === undefined) {
    throw new Error('This run has no chat, so it has no VM.');
  }

  return { chatId: String(chatId) };
};

export const showChanges: Tool<typeof nothing, ToolChat & { files: string[] }> =
  {
    slug: 'show_changes',
    label: 'Changes',
    description:
      'Show the person every file changed in the VM, as a diff beside the chat. It stays up to date, so call it once.',
    inputSchema: nothing,
    component: '/components/ChangesView#ChangesView',
    panel: 'auto',
    async execute(_input, { agent, req }) {
      const chat = chatOf(agent.chatId);
      const vm = await vmOf(req, chat.chatId);

      if (!vm) throw new Error('Nothing has run in the VM yet.');

      const { files } = await changesIn(req, vm.id);

      return { ...chat, files: files.map(({ path }) => path) };
    },
  };

const previewInput = z.object({
  port: z
    .number()
    .int()
    .min(1)
    .max(65_535)
    .describe('The port the dev server listens on.'),
});

export const showPreview: Tool<
  typeof previewInput,
  ToolChat & { port: number; status: number }
> = {
  slug: 'show_preview',
  label: 'Preview',
  description:
    'Show the person a web app that runs in the VM, live beside the chat. Start its server first with `bash` in the background, listening on 0.0.0.0. The page must use relative URLs.',
  inputSchema: previewInput,
  component: '/components/PreviewView#PreviewView',
  panel: 'auto',
  async execute({ port }, { agent, req }) {
    const chat = chatOf(agent.chatId);
    const vm = await vmOf(req, chat.chatId);

    if (!vm) throw new Error('Nothing has run in the VM yet.');

    const { headers, url } = await req.frogbot.vm.endpoint({
      req,
      overrideAccess: false,
      id: vm.id,
      port,
      protocol: 'http',
    });

    const response = await fetch(url, {
      ...(headers ? { headers } : {}),
    }).catch(() => undefined);

    if (!response) {
      throw new Error(
        `Nothing answers on port ${port}. Is the server up, and on 0.0.0.0?`,
      );
    }

    return { ...chat, port, status: response.status };
  },
};
