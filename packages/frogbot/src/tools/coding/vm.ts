import { messagesConfig } from '../../chat/turn/messages.js';
import { frogbotError } from '../../errors/catalog.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { FrogBotRequest } from '../../types/request.js';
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

const UNUSABLE: VM['state'][] = ['failed', 'lost'];

function oldest(docs: VM[], since: number): VM | undefined {
  return docs
    .filter(({ state, createdAt }) => !UNUSABLE.includes(state) && Date.parse(createdAt) >= since)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
}

/** Starts or resumes the chat's VM unless it is running, as the caller, and returns its id. */
export async function wakeChatVM(
  caller: { req: FrogBotRequest; overrideAccess: boolean },
  vm: VM,
): Promise<string> {
  if (vm.state === 'running') return vm.id;

  const call = { req: caller.req, overrideAccess: caller.overrideAccess, id: vm.id };

  if (vm.state === 'paused') await caller.req.frogbot.vm.resume(call);
  else await caller.req.frogbot.vm.start(call);

  return vm.id;
}

const running = (ctx: ToolCtx, vm: VM) => wakeChatVM(ctx, vm);

async function chatCreatedAt(req: FrogBotRequest, ref: VMContextRef): Promise<number> {
  const chat = (await req.frogbot.findByID({
    collection: ref.collection,
    id: ref.id,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as { createdAt?: string } | null;

  return chat?.createdAt ? Date.parse(chat.createdAt) : Number.NEGATIVE_INFINITY;
}

/**
 * The chat's VM, in whatever state it is in, or `undefined` when it has none the caller can see. It never creates or
 * starts one. A VM made before the chat belongs to an earlier chat that had the same id, and is never used.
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
  const since = await chatCreatedAt(req, ref);
  const { docs } = await req.frogbot.vm.find({
    req,
    overrideAccess,
    contextRef: ref,
    limit: MAX_CHAT_VMS,
  });

  return oldest(docs, since);
}

async function refuseHidden(ctx: ToolCtx, ref: VMContextRef): Promise<void> {
  if (await findChatVM({ req: ctx.req, chatId: ref.id, overrideAccess: true })) {
    throw frogbotError('auth.forbidden', {
      detail: "This chat already has a VM, and this user isn't allowed to use it.",
    });
  }
}

async function findOrCreate(ctx: ToolCtx, ref: VMContextRef): Promise<string> {
  const { vm } = ctx.req.frogbot;
  const caller = callerOf(ctx);
  const find = () =>
    findChatVM({ req: ctx.req, chatId: ref.id, overrideAccess: ctx.overrideAccess });

  const found = await find();

  if (found) return running(ctx, found);

  if (!ctx.overrideAccess) await refuseHidden(ctx, ref);

  const created = await vm.create({ ...caller, contextRefs: [ref] });
  const kept = (await find()) ?? created;

  if (kept.id !== created.id) {
    await vm.delete({ ...caller, id: created.id }).catch(() => undefined);

    return running(ctx, kept);
  }

  return running(ctx, created);
}

/**
 * The id of the chat's VM, running. The first call finds it by the chat, or creates and starts it as the run's
 * user. A user who can't see the chat's VM is refused, never given a second one. A VM made before the chat belongs to an earlier chat that had the same id, and is never used; parallel first calls in one process share one attempt, and across processes the oldest VM is kept.
 */
export function chatVMId(ctx: ToolCtx): Promise<string> {
  const ref = refOf(ctx);
  const key = `${ref.collection}:${String(ref.id)}`;
  const current = pending.get(key);

  if (current) return current;

  const attempt = findOrCreate(ctx, ref).finally(() => pending.delete(key));

  pending.set(key, attempt);

  return attempt;
}

/** Runs `use` on the chat's VM, starting the VM and trying once more when it was stopped. */
export async function onChatVM<T>(
  ctx: ToolCtx,
  use: (target: VMTargetArgs) => Promise<T>,
): Promise<T> {
  const target = { ...callerOf(ctx), id: await chatVMId(ctx) };

  try {
    return await use(target);
  } catch (error) {
    if (!isFrogBotError(error, 'vm.not-running')) throw error;

    await ctx.req.frogbot.vm.start(target);

    return use(target);
  }
}
