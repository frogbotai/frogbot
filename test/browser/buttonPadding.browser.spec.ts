import { expect, type Page, test } from '@playwright/test';

import { signedOut } from './__helpers/signIn';

const iconSide = 12;

const primitives = `<div data-testid="fb-buttons">
<button class="fb-button fb-button--default fb-button--size-sm">Small</button>
<button class="fb-button fb-button--outline fb-button--size-default">Default</button>
<button class="fb-button fb-button--default fb-button--size-lg">Large</button>
</div>`;

function measure(page: Page, selector: string) {
  return page.evaluate((query) => {
    const visible = [...document.querySelectorAll<HTMLElement>(query)].filter(
      (button) => button.offsetParent && button.textContent?.trim(),
    );

    return visible.map((button) => {
      const box = button.getBoundingClientRect();
      const range = document.createRange();
      const label = [...button.querySelectorAll('*'), button]
        .flatMap((node) => [...node.childNodes])
        .find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());

      if (!label) throw new Error(`no label in ${button.outerHTML}`);
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const icon = button.querySelector('svg')?.getBoundingClientRect();

      return {
        name: button.textContent.trim(),
        radius: Math.min(
          Number.parseFloat(getComputedStyle(button).borderTopLeftRadius),
          box.height / 2,
        ),
        textStart: text.left - box.left,
        textEnd: box.right - text.right,
        iconEnd: icon ? box.right - icon.right : undefined,
        middle: text.top + text.height / 2 - (box.top + box.height / 2),
      };
    });
  }, selector);
}

function expectClearOfCurve(buttons: Awaited<ReturnType<typeof measure>>) {
  expect(buttons.length).toBeGreaterThan(0);

  for (const button of buttons) {
    expect
      .soft(button.textStart, `${button.name} start`)
      .toBeGreaterThanOrEqual(button.radius - 0.5);

    if (button.iconEnd === undefined) {
      expect.soft(button.textEnd, `${button.name} end`).toBeGreaterThanOrEqual(button.radius - 0.5);
    } else {
      expect.soft(button.iconEnd, `${button.name} icon end`).toBeGreaterThanOrEqual(iconSide - 0.5);
    }

    expect.soft(Math.abs(button.middle), `${button.name} vertical centre`).toBeLessThanOrEqual(1);
  }
}

test('list buttons keep their labels clear of the rounded ends', async ({ page }) => {
  await page.goto('/collections/posts');
  await page.getByRole('button', { name: 'Filters' }).first().waitFor();

  expectClearOfCurve(await measure(page, '.list-controls .btn:not(.btn--icon-only)'));
});

function textLeft(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);

      return range.getBoundingClientRect().left;
    });
}

test('the header title lines up with the view below it', async ({ page }) => {
  await page.goto('/collections/posts');
  await page.getByRole('button', { name: 'Filters' }).first().waitFor();

  const title = await textLeft(page, '.app-header .fb-view-title');
  const search = await page.getByRole('textbox', { name: 'Search' }).first().boundingBox();

  expect(Math.abs(title - search!.x)).toBeLessThanOrEqual(2);
});

test('a single view with nothing to show leaves no empty band under the header', async ({
  page,
}) => {
  await page.goto('/collections/posts');
  await page.getByRole('button', { name: 'Filters' }).first().waitFor();

  await expect(page.locator('.collection-view > .list-header')).toBeHidden();

  const header = await page.locator('.app-header').boundingBox();
  const controls = await page.locator('.collection-view .list-controls').boundingBox();

  expect(controls!.y).toBeLessThanOrEqual(header!.y + header!.height + 1);
});

test('breadcrumbs stay aligned with the page title', async ({ page }) => {
  await page.goto('/collections/posts/create');
  await page.locator('.step-nav .btn').first().waitFor();

  const crumb = await textLeft(page, '.step-nav .btn');
  const title = await page.locator('h1').first().boundingBox();

  expect(Math.abs(crumb - title!.x)).toBeLessThanOrEqual(2);
});

test('FrogBot UI buttons keep their labels clear of the rounded ends', async ({ page }) => {
  await page.goto('/collections/posts');

  await page
    .locator('h1')
    .first()
    .evaluate((node, html) => node.insertAdjacentHTML('afterend', html), primitives);

  expectClearOfCurve(await measure(page, '[data-testid="fb-buttons"] .fb-button'));
});

test.describe('signed out', () => {
  test.use({ storageState: signedOut });

  test('the log back in button keeps its label clear of the rounded ends', async ({ page }) => {
    await page.goto('/logout-inactivity');

    await page
      .getByText(/log back in/i)
      .first()
      .waitFor();

    expectClearOfCurve(await measure(page, '.btn:not(.btn--icon-only)'));
  });
});
