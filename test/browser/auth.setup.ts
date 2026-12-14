import { test as base } from '@playwright/test';

import { registerFirstUser, type SignIn, signIn, type SignInOptions } from './__helpers/signIn';

const setup = base.extend<{ signInOptions: SignInOptions; signIns: SignIn[] }>({
  signInOptions: [{}, { option: true }],
  signIns: [[], { option: true }],
});

setup('signs in to the admin', async ({ browser, playwright, signInOptions, signIns }) => {
  setup.setTimeout(90_000);

  await Promise.all(
    signIns.map(async ({ baseURL, authFile }) => {
      const request = await playwright.request.newContext({ baseURL });
      const context = await browser.newContext({ baseURL });

      await registerFirstUser(request);
      await signIn(await context.newPage(), { ...signInOptions, timeout: 60_000 });
      await context.storageState({ path: authFile });
      await Promise.all([request.dispose(), context.close()]);
    }),
  );
});
