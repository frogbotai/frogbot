import { setTimeout } from 'node:timers/promises';

import { allow } from '@frogbotai/plugin-roles';
import { isFrogBotError, type Tool, type ToolCtx } from 'frogbot';
import { z } from 'zod';

import type { Client, Project, TimeEntry } from '../../frogbot-types';
import { findAll, findOne, idOf, totalSeconds } from './lookup';
import { dayOf, hoursAndMinutes, hoursOf } from './time';

const input = z.object({
  client: z.string().min(1).describe("The client's name or id."),
  project: z
    .string()
    .optional()
    .describe(
      "One of the client's projects, to bill only its time. Leave out for all of them.",
    ),
  rate: z
    .number()
    .positive()
    .optional()
    .describe("Hourly rate in USD. Leave out to use the client's hourly rate."),
});

type Input = z.infer<typeof input>;

type Line = { description: string; hours: number; rate: number };

type Draft = {
  client: { id: Client['id']; name: string };
  project?: Project['id'];
  lines: Line[];
  entries: TimeEntry['id'][];
  seconds: number;
  total: number;
};

type Drafted = {
  id: number | string;
  reference?: string | null;
  client: string;
  lines: Line[];
  hours: string;
  total: number;
  entries: number;
};

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

/**
 * Runs `fn` while holding the client's drafting lock, waiting up to 10 seconds for another draft
 * to finish, so two drafts never both bill the same time.
 */
async function withClientLock<T>(
  ctx: ToolCtx,
  client: Client['id'],
  fn: () => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + 10_000;

  for (;;) {
    try {
      return await ctx.req.frogbot.kv.lock(
        `agency:draft-invoice:${client}`,
        30_000,
        fn,
      );
    } catch (error) {
      if (!isFrogBotError(error, 'kv.lock-held') || Date.now() >= deadline) {
        throw error;
      }

      await setTimeout(50);
    }
  }
}

/** What the invoice would hold: the client's billable time with no invoice, one line per project. */
async function draft(
  { client: clientRef, project: projectRef, rate }: Input,
  ctx: ToolCtx,
): Promise<Draft | { error: string }> {
  const client = await findOne(ctx, 'clients', clientRef, ['name']);

  if ('error' in client) return client;

  const project = projectRef
    ? await findOne(ctx, 'projects', projectRef, ['name', 'key'], {
        client: { equals: client.doc.id },
      })
    : undefined;

  if (project && 'error' in project) return project;

  const projects = project
    ? [project.doc]
    : await findAll(ctx, 'projects', { client: { equals: client.doc.id } });

  const hourlyRate = rate ?? client.doc.hourlyRate;
  const { name } = client.doc;

  if (typeof hourlyRate !== 'number' || hourlyRate <= 0) {
    return {
      error: `${name} has no hourly rate. Ask the person for one and pass it as rate.`,
    };
  }

  const entries = await findAll(ctx, 'time-entries', {
    and: [
      { project: { in: projects.map((row) => row.id) } },
      { billable: { equals: true } },
      { invoice: { exists: false } },
    ],
  });

  if (entries.length === 0) {
    return {
      error: `${name} has no billable time that isn't on an invoice yet.`,
    };
  }

  const lines: Line[] = [];
  let seconds = 0;

  for (const row of projects) {
    const sum = totalSeconds(
      entries.filter((entry) => idOf(entry.project) === row.id),
    );

    if (sum === 0) continue;

    seconds += sum;

    lines.push({
      description: row.name,
      hours: hoursOf(sum),
      rate: hourlyRate,
    });
  }

  return {
    client: { id: client.doc.id, name },
    ...(projects.length === 1 ? { project: projects[0].id } : {}),
    lines,
    entries: entries.map((entry) => entry.id),
    seconds,
    total: lines.reduce(
      (total, line) => total + Math.round(line.hours * line.rate * 100) / 100,
      0,
    ),
  };
}

export const draftInvoice: Tool<typeof input, Drafted | { error: string }> = {
  slug: 'draft_invoice',
  label: 'Draft invoice',
  summary: 'drafted an invoice',
  description:
    "Drafts an invoice for a client from their billable time that isn't on an invoice yet, one line per project at the client's hourly rate, and links that time to the invoice. The person approves it first. The invoice stays a draft until someone sends it.",
  inputSchema: input,
  access: allow('admin', 'manager'),
  approval: async ({ input: args, req, agent }) => {
    const parsed = input.safeParse(args);

    if (!parsed.success) return 'required';

    const preview = await draft(parsed.data, {
      req,
      agent,
      overrideAccess: false,
    });

    if ('error' in preview) {
      return {
        mode: 'required',
        reason: `Draft an invoice for ${parsed.data.client}.`,
      };
    }

    const projects =
      preview.lines.length === 1
        ? '1 project'
        : `${preview.lines.length} projects`;

    return {
      mode: 'required',
      reason: `Draft an invoice for ${preview.client.name}: ${hoursOf(preview.seconds)} hours on ${projects}, ${usd.format(preview.total)}.`,
    };
  },
  execute: async (args, ctx) => {
    const client = await findOne(ctx, 'clients', args.client, ['name']);

    if ('error' in client) return client;

    return withClientLock(ctx, client.doc.id, () => bill(args, ctx)).catch(
      (error: unknown) => {
        if (!isFrogBotError(error, 'kv.lock-held')) throw error;

        return {
          error: `Another invoice for ${client.doc.name} is being drafted. Try again in a moment.`,
        };
      },
    );
  },
  sources: (result) =>
    'error' in result
      ? []
      : [
          {
            collection: 'invoices',
            id: result.id,
            title: result.reference ?? 'Invoice',
          },
        ],
};

/** Creates the draft invoice and links its time. Runs under the client's drafting lock. */
async function bill(
  args: Input,
  ctx: ToolCtx,
): Promise<Drafted | { error: string }> {
  const preview = await draft(args, ctx);

  if ('error' in preview) return preview;

  const invoice = await ctx.req.frogbot.create({
    collection: 'invoices',
    data: {
      client: preview.client.id,
      ...(preview.project === undefined ? {} : { project: preview.project }),
      status: 'draft',
      issueDate: dayOf(new Date()),
      lines: preview.lines,
    },
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  const linked = await ctx.req.frogbot.update({
    collection: 'time-entries',
    where: {
      and: [{ id: { in: preview.entries } }, { invoice: { exists: false } }],
    },
    data: { invoice: invoice.id },
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  if (linked.docs.length !== preview.entries.length) {
    await ctx.req.frogbot.update({
      collection: 'time-entries',
      where: { invoice: { equals: invoice.id } },
      data: { invoice: null },
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    await ctx.req.frogbot.delete({
      collection: 'invoices',
      id: invoice.id,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    return {
      error: `Some of ${preview.client.name}'s time went on another invoice while this one was drafted, so nothing was drafted. Try again.`,
    };
  }

  return {
    id: invoice.id,
    reference: invoice.reference,
    client: preview.client.name,
    lines: preview.lines,
    hours: hoursAndMinutes(preview.seconds),
    total: invoice.total ?? preview.total,
    entries: preview.entries.length,
  };
}
