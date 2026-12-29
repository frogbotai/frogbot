import { createHash, randomUUID } from 'node:crypto';

import { check, expectCode } from './testing-assert.js';
import type { VMDriver } from './types.js';

const encoder = new TextEncoder();

async function text(body: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(body).text();
}

/** Files: typed `stat` and `list`, ranged reads, conditional writes, `move`, `remove` and the typed errors. */
export async function checkFiles(driver: VMDriver): Promise<void> {
  const name = 'files';
  const { files } = driver;
  const root = `${driver.cwd}/kit-files-${randomUUID()}`;
  const file = `${root}/notes/today.txt`;

  check(
    name,
    (await files.stat({ path: root })) === null,
    '`stat` must return null for a missing path',
  );

  await files.mkdir({ path: `${root}/notes` });
  await files.mkdir({ path: `${root}/notes` });

  const dir = await files.stat({ path: `${root}/notes` });

  check(name, dir?.type === 'directory', '`mkdir` must make the directory and its parents');

  const { hash } = await files.write({ path: file, body: encoder.encode('hello world') });

  check(
    name,
    hash === createHash('sha256').update('hello world').digest('hex'),
    '`write` must return the SHA-256 hex of what it wrote',
  );

  const stat = await files.stat({ path: file });

  check(name, stat?.type === 'file' && stat.size === 11, '`stat` must return the type and size');

  const listed = await files.list({ path: `${root}/notes` });

  check(
    name,
    listed.length === 1 && listed[0]?.name === 'today.txt' && listed[0].type === 'file',
    '`list` must return typed entries by name',
  );

  const whole = await files.read({ path: file });

  check(name, (await text(whole.body)) === 'hello world', '`read` must return the file');

  const part = await files.read({ path: file, range: { offset: 6, length: 5 } });

  check(name, (await text(part.body)) === 'world', '`read` with a range must return those bytes');

  await expectCode(name, 'vm.conflict', () =>
    files.write({ path: file, body: encoder.encode('lost update'), ifHash: 'stale' }),
  );

  const raced = await Promise.allSettled([
    files.write({ path: file, body: encoder.encode('hello again'), ifHash: hash }),
    files.write({ path: file, body: encoder.encode('hello other'), ifHash: hash }),
  ]);

  check(
    name,
    raced.filter(({ status }) => status === 'fulfilled').length === 1,
    'of two writes with the same `ifHash`, exactly one must succeed',
  );

  const current = (await text((await files.read({ path: file })).body)) === 'hello again';

  if (!current) {
    const { hash: other } = await files.write({ path: file, body: encoder.encode('hello other') });

    await files.write({ path: file, body: encoder.encode('hello again'), ifHash: other });
  }

  check(
    name,
    (await text((await files.read({ path: file })).body)) === 'hello again',
    'a write with the current `ifHash` must succeed',
  );

  await expectCode(name, 'vm.not-found', () => files.read({ path: `${root}/missing.txt` }));
  await expectCode(name, 'vm.not-a-directory', () => files.list({ path: file }));
  await expectCode(name, 'vm.is-a-directory', () => files.read({ path: `${root}/notes` }));

  await expectCode(name, 'vm.not-found', () =>
    files.move({ from: file, to: `${root}/missing/moved.txt` }),
  );

  await expectCode(name, 'vm.is-a-directory', () =>
    files.move({ from: file, to: `${root}/notes` }),
  );

  await files.mkdir({ path: `${root}/box/inner` });
  await expectCode(name, 'vm.not-a-directory', () => files.move({ from: `${root}/box`, to: file }));

  await expectCode(name, 'vm.invalid', () =>
    files.move({ from: `${root}/box`, to: `${root}/box/inner/box` }),
  );

  await files.remove({ path: `${root}/box` });

  await files.move({ from: file, to: `${root}/moved.txt` });

  check(
    name,
    (await files.stat({ path: file })) === null &&
      (await files.stat({ path: `${root}/moved.txt` }))?.type === 'file',
    '`move` must move the file',
  );

  await files.remove({ path: root });

  check(
    name,
    (await files.stat({ path: root })) === null,
    '`remove` must remove a directory and what it holds',
  );

  await expectCode(name, 'vm.not-found', () => files.remove({ path: root }));
}

/** `files.watch` reports a write under the watched path. */
export async function checkWatch(driver: VMDriver): Promise<void> {
  const name = 'watch';
  const root = `${driver.cwd}/kit-watch-${randomUUID()}`;
  const controller = new AbortController();

  await driver.files.mkdir({ path: root });

  check(
    name,
    driver.files.watch !== undefined,
    'an adapter with `watch` must define `files.watch`',
  );

  const changes = driver.files.watch!({ path: root, signal: controller.signal })[
    Symbol.asyncIterator
  ]();

  const first = changes.next();

  await driver.files.write({ path: `${root}/a.txt`, body: encoder.encode('a') });

  const timeout = new Promise<'timeout'>((resolve) =>
    setTimeout(() => resolve('timeout'), 5_000).unref(),
  );

  const change = await Promise.race([first, timeout]);

  controller.abort();
  await driver.files.remove({ path: root });

  check(
    name,
    change !== 'timeout' && !change.done && change.value.path === `${root}/a.txt`,
    '`watch` must report a write under its path',
  );
}
