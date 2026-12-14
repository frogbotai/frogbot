import type { Page } from '@playwright/test';

function subclassableDate() {
  const FakeDate = window.Date as DateConstructor & { isFake?: boolean; subclassable?: boolean };

  if (!FakeDate.isFake || FakeDate.subclassable) return;

  function ClockDate(...args: never[]) {
    if (!new.target) return FakeDate();

    const date = Reflect.construct(FakeDate, args) as Date;

    return new.target === ClockDate ? date : Object.setPrototypeOf(date, new.target.prototype);
  }

  ClockDate.prototype = FakeDate.prototype;

  Object.assign(ClockDate, {
    isFake: true,
    now: FakeDate.now,
    parse: FakeDate.parse,
    subclassable: true,
    UTC: FakeDate.UTC,
  });

  Object.defineProperty(window, 'Date', { configurable: true, value: ClockDate, writable: true });
}

/**
 * Installs Playwright's clock on the page, fixed at `time` when given, else running from now
 * under `page.clock.runFor`, with a `Date` that subclasses keep working on. Call before the first
 * navigation.
 */
export async function installClock(
  page: Page,
  time?: Parameters<Page['clock']['setFixedTime']>[0],
) {
  if (time === undefined) await page.clock.install();
  else await page.clock.setFixedTime(time);

  await page.context().addInitScript(subclassableDate);
}
