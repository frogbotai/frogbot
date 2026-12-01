import type { CollectionAfterChangeHook } from 'frogbot';

import { appEnv } from './env';

/** How long an invite or password-reset link works: two days, so an invite survives a weekend. */
export const resetLinkExpiration = 48 * 60 * 60 * 1000;

/**
 * Emails each person an admin adds a link to set their own password, so nobody has to pass one on.
 * The password typed in the form is only a placeholder. A failed send is logged and the person is
 * still added, and can ask for a new link with **Forgot password** on the login page.
 */
export const sendInvite: CollectionAfterChangeHook = async ({
  doc,
  operation,
  req,
}) => {
  if (operation !== 'create' || !req.user) return doc;

  try {
    const token = await req.frogbot.forgotPassword({
      collection: 'users',
      data: { email: doc.email },
      disableEmail: true,
      req,
    });

    const link = `${appEnv.serverUrl ?? `http://localhost:${appEnv.port}`}/reset/${token}`;
    const inviter = req.user.name || req.user.email;

    await req.frogbot.email.sendEmail({
      to: doc.email,
      subject: `${inviter} added you to the AI gateway`,
      text: `${inviter} added you to the team's AI gateway. Set your password within two days:\n\n${link}`,
      html: `<p>${escape(inviter)} added you to the team's AI gateway.</p><p><a href="${link}">Set your password</a> within two days.</p>`,
    });
  } catch (error) {
    req.frogbot.logger.error(
      { err: error, email: doc.email },
      'Could not send the invite email',
    );
  }

  return doc;
};

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}
