import type {
  CollectionAfterChangeHook,
  FrogBotRequest,
  TaskConfig,
} from 'frogbot';
import { FROGBOT_QUEUE } from 'frogbot';

import { relationId } from '../hooks/tasks';
import { fromSamples } from './context';

/** The task that sends one email. Hooks queue it, so a slow or failing send never holds a save. */
export const EMAIL_TASK = 'send-email';

export type EmailMessage = {
  html: string;
  subject: string;
  text: string;
  to: string;
};

export const sendEmailTask: TaskConfig = {
  slug: EMAIL_TASK,
  label: 'Send email',
  retries: 3,
  inputSchema: [
    { name: 'to', type: 'text', required: true },
    { name: 'subject', type: 'text', required: true },
    { name: 'text', type: 'textarea', required: true },
    { name: 'html', type: 'textarea', required: true },
  ],
  handler: async ({ input, req }) => {
    const { html, subject, text, to } = input as EmailMessage;

    await req.frogbot.email.sendEmail({ to, subject, text, html });

    return { output: {} };
  },
};

/**
 * Queues `message` on FrogBot's queue, whose runner sends it within a minute. It is queued with
 * `req`, so a save that rolls back sends nothing.
 */
export async function queueEmail(req: FrogBotRequest, message: EmailMessage) {
  await req.frogbot.jobs.queue({
    task: EMAIL_TASK,
    input: message,
    queue: FROGBOT_QUEUE,
    overrideAccess: true,
    req,
  });
}

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * An admin path such as `/collections/tasks/3` as a full URL on the app's `serverURL`, or an
 * `https://` link as it is. With no `serverURL` there is no app link, never one built from the
 * address a request came through, which a request can fake and a job doesn't have.
 */
export function appLink({
  link,
  serverURL,
}: {
  link: unknown;
  serverURL: string | undefined;
}): string | undefined {
  if (typeof link !== 'string' || !link) return undefined;
  if (/^https:\/\//i.test(link)) return link;
  if (!link.startsWith('/') || !serverURL) return undefined;

  return `${serverURL.replace(/\/+$/, '')}${link}`;
}

/** A short message with an optional button, as text and as HTML. */
function message({
  action,
  lines,
  subject,
  to,
}: {
  action?: { label: string; url: string };
  lines: string[];
  subject: string;
  to: string;
}): EmailMessage {
  const text = [
    ...lines,
    ...(action ? [`${action.label}: ${action.url}`] : []),
  ].join('\n\n');

  const html = [
    ...lines.map((line) => `<p>${escape(line)}</p>`),
    ...(action
      ? [`<p><a href="${escape(action.url)}">${escape(action.label)}</a></p>`]
      : []),
  ].join('\n');

  return { to, subject, text, html };
}

/** Emails each new notification to the person it is for, with a link to open it in the app. */
export const emailNotification =
  ({
    serverURL,
  }: {
    serverURL: string | undefined;
  }): CollectionAfterChangeHook =>
  async ({ context, doc, operation, req }) => {
    const userId = relationId(doc.user);

    if (
      operation !== 'create' ||
      fromSamples(req, context) ||
      userId === undefined
    ) {
      return doc;
    }

    const {
      docs: [user],
    } = await req.frogbot.find({
      collection: 'users',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
      select: { email: true },
      where: { id: { equals: userId } },
    });

    if (!user?.email) return doc;

    const url = appLink({ link: doc.link, serverURL });

    await queueEmail(
      req,
      message({
        to: user.email,
        subject: String(doc.title),
        lines: [
          String(doc.title),
          ...(doc.excerpt ? [String(doc.excerpt)] : []),
        ],
        action: url ? { label: 'Open it', url } : undefined,
      }),
    );

    return doc;
  };

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

const longDay = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
});

/** The "invoice sent" email: the amount, the due date and the lines, with the pay link when there is one. */
export function invoiceEmail({
  invoice,
  sender,
  to,
}: {
  invoice: {
    dueDate?: unknown;
    lines?: unknown;
    payUrl?: unknown;
    reference?: unknown;
    total?: unknown;
  };
  sender: string;
  to: string;
}): EmailMessage {
  const reference = String(invoice.reference ?? 'Invoice');
  const total = usd.format(
    typeof invoice.total === 'number' ? invoice.total : 0,
  );

  const due = invoice.dueDate
    ? ` It is due on ${longDay.format(new Date(String(invoice.dueDate)))}.`
    : '';

  const lines = Array.isArray(invoice.lines)
    ? (invoice.lines as { description?: unknown }[])
        .map((line) => line?.description)
        .filter(
          (description): description is string =>
            typeof description === 'string',
        )
    : [];

  const payUrl =
    typeof invoice.payUrl === 'string' ? invoice.payUrl : undefined;

  return message({
    to,
    subject: `${reference} from ${sender}: ${total}`,
    lines: [
      `${sender} sent you ${reference} for ${total}.${due}`,
      ...(lines.length ? [`For: ${lines.join('; ')}`] : []),
      payUrl
        ? 'You can pay it online by card.'
        : 'Reply to this email with any questions.',
    ],
    action: payUrl ? { label: `Pay ${total}`, url: payUrl } : undefined,
  });
}

/**
 * Emails the client's billing address when an invoice is sent. A client with no billing email
 * gets nothing, and an overdue invoice moved back to sent isn't sent again. It runs after the pay link hook, so the email carries the link.
 */
export function emailSentInvoice({
  sender,
}: {
  sender: string;
}): CollectionAfterChangeHook {
  return async ({ context, doc, previousDoc, req }) => {
    const clientId = relationId(doc.client);

    if (
      doc.status !== 'sent' ||
      previousDoc?.status === 'sent' ||
      previousDoc?.status === 'overdue' ||
      fromSamples(req, context) ||
      clientId === undefined
    ) {
      return doc;
    }

    const {
      docs: [client],
    } = await req.frogbot.find({
      collection: 'clients',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
      select: { billingEmail: true },
      where: { id: { equals: clientId } },
    });

    if (!client?.billingEmail) return doc;

    await queueEmail(
      req,
      invoiceEmail({ invoice: doc, sender, to: client.billingEmail }),
    );

    return doc;
  };
}
