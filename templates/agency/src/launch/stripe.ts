import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  FrogBotRequest,
  Where,
} from 'frogbot';
import { APIError } from 'frogbot';

import { dayOf, storedDay } from '../days';
import { loadingSamples } from '../hooks/rules';

/** On `context` only while the pay link hook writes the link, so nothing else can change it. */
const PAY_LINK = 'payLink';

/**
 * The Stripe API version these calls are written against: it has ad-hoc prices on Payment Links.
 * The SDK the Stripe plugin installs is older than that, so these calls use fetch.
 */
const STRIPE_VERSION = '2025-07-30.basil';

type Params = {
  [key: string]: Params | Params[] | boolean | number | string | undefined;
};

/** Flattens `params` into Stripe's form encoding, such as `line_items[0][quantity]=1`. */
function stripeForm(params: Params): URLSearchParams {
  const form = new URLSearchParams();

  const add = (key: string, value: Params[string]) => {
    if (value === undefined) return;

    if (typeof value !== 'object') {
      form.append(key, String(value));

      return;
    }

    const entries = Array.isArray(value)
      ? value.map((item, index) => [String(index), item] as const)
      : Object.entries(value);

    for (const [name, item] of entries) add(`${key}[${name}]`, item);
  };

  for (const [name, value] of Object.entries(params)) add(name, value);

  return form;
}

/** Posts to the Stripe API and returns the object it answers with. Throws Stripe's message on a refusal. */
async function stripeRequest<T>({
  params,
  path,
  secretKey,
}: {
  params: Params;
  path: string;
  secretKey: string;
}): Promise<T> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secretKey}`,
      'content-type': 'application/x-www-form-urlencoded',
      'stripe-version': STRIPE_VERSION,
    },
    body: stripeForm(params),
  });

  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  };

  if (!response.ok) {
    throw new APIError(
      `Stripe refused the pay link: ${body.error?.message ?? response.statusText}`,
      502,
      undefined,
      true,
    );
  }

  return body as T;
}

/** An invoice can be paid online while it is sent or overdue, out of the trash, with something to pay. */
const payable = (doc: {
  deletedAt?: unknown;
  status?: unknown;
  total?: unknown;
}) =>
  (doc.status === 'sent' || doc.status === 'overdue') &&
  !doc.deletedAt &&
  typeof doc.total === 'number' &&
  doc.total > 0;

/** Asks Stripe to switch a pay link off. Throws when Stripe refuses. */
const deactivate = ({
  linkId,
  secretKey,
}: {
  linkId: string;
  secretKey: string;
}) =>
  stripeRequest({
    secretKey,
    path: `payment_links/${encodeURIComponent(linkId)}`,
    params: { active: false },
  });

/**
 * Switches a pay link off at Stripe. A refusal is logged and doesn't stop the save: an invoice
 * that is paid, void or deleted must save even while Stripe is unreachable or the key has changed.
 */
async function switchOff({
  linkId,
  req,
  secretKey,
}: {
  linkId: string;
  req: FrogBotRequest;
  secretKey: string;
}) {
  try {
    await deactivate({ linkId, secretKey });
  } catch (err) {
    req.frogbot.logger.error(
      { err, linkId },
      'Switching a Stripe pay link off failed',
    );
  }
}

/**
 * Keeps an invoice's pay link as it is on every save, so only Stripe's hook below sets it. A new
 * or duplicated invoice starts with none, and with no Stripe key it stays empty.
 */
export const keepPayLink: CollectionBeforeChangeHook = ({
  context,
  data,
  operation,
  originalDoc,
}) => {
  if (context?.[PAY_LINK]) return data;

  const kept = operation === 'update' ? originalDoc : undefined;

  return {
    ...data,
    payUrl: kept?.payUrl ?? null,
    stripePaymentLinkId: kept?.stripePaymentLinkId ?? null,
  };
};

/**
 * Gives a sent invoice a Stripe pay link for its total, and takes the link away when the invoice
 * no longer needs paying (paid, void, back to draft, in the trash). A changed total gets a new link
 * first, then the old one stops working; if Stripe refuses either step, the new link is switched
 * off and the save is refused, so the invoice keeps its working link and a client can't pay the
 * old total. Each link takes one payment, and carries the invoice id, so a payment already under
 * way on a replaced link still finds its invoice. Stripe refusing a new link refuses the save, so a
 * client is never sent an invoice with a link that doesn't work.
 */
export function payLink({
  secretKey,
}: {
  secretKey: string;
}): CollectionAfterChangeHook {
  return async ({ context, doc, previousDoc, req }) => {
    if (context?.[PAY_LINK] || loadingSamples(req)) return doc;

    const linkId =
      typeof doc.stripePaymentLinkId === 'string'
        ? doc.stripePaymentLinkId
        : null;

    const live = Boolean(doc.payUrl) && linkId !== null;
    const wanted = payable(doc);

    if (wanted && live && previousDoc?.total === doc.total) return doc;
    if (!wanted && !live) return doc;

    let link: { id: null | string; url: null | string } = {
      id: linkId,
      url: null,
    };

    if (wanted) {
      link = await stripeRequest<{ id: string; url: string }>({
        secretKey,
        path: 'payment_links',
        params: {
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'usd',
                unit_amount: Math.round((doc.total as number) * 100),
                product_data: { name: `Invoice ${doc.reference ?? doc.id}` },
              },
            },
          ],
          restrictions: { completed_sessions: { limit: 1 } },
          metadata: { invoice: String(doc.id) },
          payment_intent_data: { metadata: { invoice: String(doc.id) } },
        },
      });
    }

    if (live && wanted) {
      try {
        await deactivate({ linkId, secretKey });
      } catch (err) {
        if (link.id) await switchOff({ linkId: link.id, req, secretKey });

        throw err;
      }
    } else if (live) {
      await switchOff({ linkId, req, secretKey });
    }

    try {
      await req.frogbot.update({
        collection: 'invoices',
        id: doc.id,
        data: { payUrl: link.url, stripePaymentLinkId: link.id },
        context: { [PAY_LINK]: true },
        depth: 0,
        overrideAccess: true,
        req,
        trash: true,
      });
    } finally {
      delete req.context[PAY_LINK];
    }

    return { ...doc, payUrl: link.url, stripePaymentLinkId: link.id };
  };
}

/** Switches a deleted invoice's pay link off, so nobody can pay an invoice that is gone. */
export function dropPayLink({
  secretKey,
}: {
  secretKey: string;
}): CollectionAfterDeleteHook {
  return async ({ doc, req }) => {
    if (doc.payUrl && typeof doc.stripePaymentLinkId === 'string') {
      await switchOff({ linkId: doc.stripePaymentLinkId, req, secretKey });
    }

    return doc;
  };
}

type CheckoutSession = {
  metadata?: null | Record<string, string>;
  payment_link?: null | string;
  payment_status?: string;
};

/**
 * Marks the invoice behind a paid Stripe checkout as paid today, even one moved to the trash while
 * the client paid. It finds the invoice by the link, or by the invoice id the link carries when a
 * total change has replaced it since. A payment that is still on its way, a link no invoice has,
 * or an invoice already paid changes nothing, so Stripe can send the same event again safely.
 */
export async function markInvoicePaid({
  req,
  session,
  today = new Date(),
}: {
  req: FrogBotRequest;
  session: CheckoutSession;
  today?: Date;
}): Promise<null | number | string> {
  if (session.payment_status !== 'paid' || !session.payment_link) return null;

  const find = async (where: Where) => {
    const { docs } = await req.frogbot.find({
      collection: 'invoices',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      req,
      trash: true,
      where,
    });

    return docs[0];
  };

  const invoiceId = session.metadata?.invoice;

  const invoice =
    (await find({ stripePaymentLinkId: { equals: session.payment_link } })) ??
    (invoiceId ? await find({ id: { equals: invoiceId } }) : undefined);

  if (!invoice || invoice.status === 'paid') return null;

  await req.frogbot.update({
    collection: 'invoices',
    id: invoice.id,
    data: { status: 'paid', paidAt: storedDay(dayOf(today)) },
    depth: 0,
    overrideAccess: true,
    req,
    trash: true,
  });

  return invoice.id;
}

/**
 * The Stripe webhook handler for a finished checkout, and for a bank payment that clears later.
 * Stripe isn't a signed-in user, so it writes with `overrideAccess`. It runs after the endpoint
 * has answered Stripe, so it logs its own failures.
 */
export async function stripeCheckoutHandler(args: {
  event: { data: { object: unknown } };
  req: object;
}) {
  const req = args.req as FrogBotRequest;

  try {
    await markInvoicePaid({
      req,
      session: args.event.data.object as CheckoutSession,
    });
  } catch (err) {
    req.frogbot.logger.error(
      { err },
      'Marking an invoice paid from Stripe failed',
    );
  }
}
