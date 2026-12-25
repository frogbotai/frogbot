import { chatOwnerId } from '../../chat/access/canWriteChat.js';
import type { ChatDocument } from '../../chat/findChat.js';
import { messagesConfig } from '../../chat/turn/messages.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { FrogBotRequest } from '../../types/request.js';
import { userKey } from '../../vm/access.js';
import type { VM, VMContextRef, VMTargetArgs } from '../../vm/types.js';
import type { ToolCtx } from '../types.js';

const MAX_CHAT_VMS = 100;

const pending = new Map<string, Promise<string>>();

function callerOf(ctx: ToolCtx) {
  return { req: ctx.req, overrideAccess: ctx.overrideAccess };
}

function refOf(ctx: ToolCtx): VMContextRef {
  const { chatId } = ctx.agent;

  if (chatId === undefined) {
    throw frogbotError('request.rejected', {
      detail: "Coding tools run in the chat's VM, and this run has no chat.",
      hint: 'Run the agent in a chat, or leave the coding tools off agents that run without one.',
    });
  }

  return { collection: messagesConfig(ctx.req).chatsSlug, id: chatId };
}

function usable({ binding, state }: VM): boolean {
  return state !== 'lost' && !(state === 'failed' && !binding);
}

async function environmentOf(ctx: ToolCtx): Promise<string | undefined> {
  const agent = ctx.req.frogbot.config.agents?.find(({ slug }) => slug === ctx.agent.slug);

  if (typeof agent?.environment !== 'function') return agent?.environment;

  const value = await agent.environment({ req: ctx.req });
  const environment = typeof value === 'string' ? value : value?.name;

  if (typeof environment !== 'string' || !environment) {
    throw frogbotError(
      'vm.invalid',
      `Agent '${agent.slug}' must return an environment or its name from its environment function.`,
    );
  }

  return environment;
}

async function deleteUnmade(ctx: ToolCtx, ref: VMContextRef): Promise<void> {
  const { vm } = ctx.req.frogbot;
  const { docs } = await vm.find({ ...callerOf(ctx), contextRef: ref, limit: MAX_CHAT_VMS });

  for (const { binding, id, state } of docs) {
    if (state === 'failed' && !binding) {
      await vm.delete({ ...callerOf(ctx), id }).catch(() => undefined);
    }
  }
}

type VMCaller = { req: FrogBotRequest; overrideAccess: boolean };

async function running(caller: VMCaller, vm: VM): Promise<string | undefined> {
  if (vm.state === 'running') return vm.id;

  const { req, overrideAccess } = caller;
  const call = { req, overrideAccess, id: vm.id };

  try {
    if (vm.state === 'paused') await req.frogbot.vm.resume(call);
    else await req.frogbot.vm.start(call);
  } catch (error) {
    const seen = await req.frogbot.vm.inspect(call).catch(() => undefined);

    if (seen?.state === 'lost') return undefined;

    throw error;
  }

  return vm.id;
}

/** Starts or resumes the chat's VM unless it is running, as the caller, and returns its id. */
export async function wakeChatVM(caller: VMCaller, vm: VM): Promise<string> {
  const id = await running(caller, vm);

  if (!id) throw frogbotError('vm.failed', `VM '${vm.id}' lost its machine as it started.`);

  return id;
}

type Chat = Pick<ChatDocument, 'id' | 'user'> & { createdAt?: string; deletedAt?: string | null };

async function chatOf(req: FrogBotRequest, ref: VMContextRef): Promise<Chat | null> {
  return req.frogbot.findByID({
    collection: ref.collection,
    id: ref.id,
    depth: 0,
    disableErrors: true,
    trash: true,
    req,
    overrideAccess: true,
  });
}

async function liveChat(req: FrogBotRequest, ref: VMContextRef): Promise<Chat> {
  const chat = await chatOf(req, ref);

  if (!chat || chat.deletedAt) {
    throw frogbotError('request.rejected', { detail: 'This chat was deleted, so its VM is off.' });
  }

  return chat;
}

async function chatVMs(
  { req, overrideAccess }: VMCaller,
  ref: VMContextRef,
  { createdAt }: Chat,
): Promise<VM[]> {
  const { docs } = await req.frogbot.vm.find({
    req,
    overrideAccess,
    contextRef: ref,
    limit: MAX_CHAT_VMS,
  });

  const since = createdAt ? Date.parse(createdAt) : Number.NEGATIVE_INFINITY;

  return docs
    .filter((vm) => Date.parse(vm.createdAt) >= since)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

async function visibleVM(caller: VMCaller, ref: VMContextRef, chat: Chat): Promise<VM | undefined> {
  return (await chatVMs(caller, ref, chat)).find(usable);
}

/**
 * The chat's VM, in whatever state it is in, or `undefined` when it has none the caller can see. It never creates or
 * starts one. A VM made before the chat belongs to an earlier chat that had the same id, and is never used. A chat in
 * the trash has none.
 */
export async function findChatVM({
  req,
  chatId,
  overrideAccess,
}: {
  req: FrogBotRequest;
  chatId: number | string;
  overrideAccess: boolean;
}): Promise<VM | undefined> {
  const ref = { collection: messagesConfig(req).chatsSlug, id: chatId };
  const chat = await chatOf(req, ref);

  return chat && !chat.deletedAt ? visibleVM({ req, overrideAccess }, ref, chat) : undefined;
}

async function requireStarter(ctx: ToolCtx, ref: VMContextRef, chat: Chat): Promise<void> {
  if (ctx.overrideAccess) return;

  if (await visibleVM({ req: ctx.req, overrideAccess: true }, ref, chat)) {
    throw frogbotError('auth.forbidden', {
      detail: "This chat already has a VM, and this user isn't allowed to use it.",
    });
  }

  if (chatOwnerId(chat) !== (ctx.req.user?.id ?? null)) {
    throw frogbotError('auth.forbidden', {
      detail: 'Only the person who started this chat can create its VM.',
    });
  }
}

async function createFor(
  ctx: ToolCtx,
  ref: VMContextRef,
  chat: Chat,
): Promise<{ id: string; lost: boolean }> {
  const { vm } = ctx.req.frogbot;
  const caller = callerOf(ctx);

  await requireStarter(ctx, ref, chat);
  await deleteUnmade(ctx, ref);

  const environment = await environmentOf(ctx);
  const created = await vm.create({
    ...caller,
    ...(environment ? { environment } : {}),
    contextRefs: [ref],
  });

  const kept = (await visibleVM(caller, ref, chat)) ?? created;

  if (kept.id !== created.id) {
    await vm.delete({ ...caller, id: created.id }).catch(() => undefined);
  }

  const lost = (await chatVMs(caller, ref, chat)).some(({ state }) => state === 'lost');

  return { id: lost ? kept.id : await wakeChatVM(caller, kept), lost };
}

function filesLost() {
  return frogbotError('request.rejected', {
    detail:
      "This chat's VM no longer exists, and everything in it that wasn't pushed is gone. A new VM took its place, and this call didn't run.",
    hint: 'Tell the person their unpushed work is gone. Then look at what the new VM has before you run anything again.',
  });
}

async function isOnlyChats(req: FrogBotRequest, id: string): Promise<boolean> {
  return (await req.frogbot.vm.get({ req, id })).contextRefs.length === 1;
}

async function wakeOrCreate(ctx: ToolCtx, ref: VMContextRef, chat: Chat): Promise<string> {
  const { req } = ctx;
  const caller = callerOf(ctx);
  const found = await visibleVM(caller, ref, chat);

  if (found?.state === 'running') return found.id;

  const woken = found && (await running(caller, found));
  const { id, lost } = woken ? { id: woken, lost: false } : await createFor(ctx, ref, chat);
  const after = await chatOf(req, ref);

  if ((!after || after.deletedAt) && (await isOnlyChats(req, id))) {
    if (!after) await req.frogbot.vm.delete({ req, id });
    else if (!lost) await req.frogbot.vm.stop({ req, id });
  }

  await liveChat(req, ref);

  if (lost) throw filesLost();

  return id;
}

/**
 * The id of the chat's VM, running. The first call finds it by the chat, or creates it from the agent's
 * `environment` and starts it as the run's user. Only the person who started the chat can create it; anyone else
 * needs the app's `access` functions to use it, and is refused rather than given a second one. A VM whose machine is
 * gone is replaced, and the call that replaces it throws, so the model learns the files are gone. A VM made before the
 * chat belongs to an earlier chat that had the same id, and is never used. A user's parallel first calls in one
 * process share one attempt, and across processes the oldest VM is kept. A chat deleted or trashed meanwhile is
 * refused, and its VM is deleted or stopped, unless it belongs to something else too.
 */
export async function chatVMId(ctx: ToolCtx): Promise<string> {
  const ref = refOf(ctx);
  const chat = await liveChat(ctx.req, ref);
  const key = [ref.collection, ref.id, chat.createdAt, userKey(ctx.req.user), ctx.overrideAccess];
  const name = JSON.stringify(key);
  const current = pending.get(name);

  if (current) return current;

  const attempt = wakeOrCreate(ctx, ref, chat).finally(() => pending.delete(name));

  pending.set(name, attempt);

  return attempt;
}

/**
 * Runs `use` on the chat's VM, starting the VM and trying once more when it was stopped. When `use` fails because the
 * machine is gone, the VM is replaced and the call throws rather than run again on the new one.
 */
export async function onChatVM<T>(
  ctx: ToolCtx,
  use: (target: VMTargetArgs) => Promise<T>,
): Promise<T> {
  const target = { ...callerOf(ctx), id: await chatVMId(ctx) };

  try {
    return await use(target);
  } catch (error) {
    const seen = await ctx.req.frogbot.vm.inspect(target).catch(() => undefined);

    if (seen?.state === 'lost') {
      await chatVMId(ctx);

      throw filesLost();
    }

    if (!isFrogBotError(error, 'vm.not-running')) throw error;

    await liveChat(ctx.req, refOf(ctx));
    await ctx.req.frogbot.vm.start(target);

    return use(target);
  }
}
