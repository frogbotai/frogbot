import { strToU8 } from 'fflate';
import { availableParallelism } from 'os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as WorkerThreads from 'worker_threads';

import {
  OFFICE_TIMEOUT_MS,
  officeKind,
  officeText,
} from '../../../../../packages/frogbot/src/uploads/office/officeText.js';
import {
  docxFile,
  encryptedOfficeFile,
  oleFile,
  withHiddenEntry,
  xlsxFile,
} from '../../../../__helpers/shared/office.js';

const workers = vi.hoisted(() => ({
  script: undefined as string | undefined,
  startError: undefined as Error | undefined,
  last: undefined as WorkerThreads.Worker | undefined,
  running: 0,
  most: 0,
}));

vi.mock('worker_threads', async (importOriginal) => {
  const actual = await importOriginal<typeof WorkerThreads>();

  class Worker extends actual.Worker {
    constructor(url: URL, options: WorkerThreads.WorkerOptions) {
      if (workers.startError) throw workers.startError;

      super(workers.script ? new URL(`data:text/javascript,${workers.script}`) : url, options);

      workers.last = this;
      workers.running += 1;
      workers.most = Math.max(workers.most, workers.running);
      this.once('exit', () => (workers.running -= 1));
    }
  }

  return { ...actual, Worker };
});

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const SHEET_NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

const text = (ref: string, value: string) =>
  `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;

const sheet = (values: string[]) =>
  `<sheetData>${values.map((value, index) => `<row r="${index + 1}">${text(`A${index + 1}`, value)}</row>`).join('')}</sheetData>`;

afterEach(() => {
  workers.script = undefined;
  workers.startError = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('officeKind', () => {
  it.each([
    [{ filename: 'report.docx' }, 'docx'],
    [{ filename: 'REPORT.DOCX' }, 'docx'],
    [{ filename: 'budget.xlsx' }, 'xlsx'],
    [{ filename: 'budget.xlsx', mediaType: 'application/octet-stream' }, 'xlsx'],
    [{ filename: 'report', mediaType: DOCX_TYPE }, 'docx'],
    [{ mediaType: `${XLSX_TYPE}; charset=binary` }, 'xlsx'],
    [
      { filename: 'macros.docm', mediaType: 'application/vnd.ms-word.document.macroEnabled.12' },
      undefined,
    ],
    [
      { filename: 'macros.xlsm', mediaType: 'application/vnd.ms-excel.sheet.macroEnabled.12' },
      undefined,
    ],
    [{ filename: 'old.doc', mediaType: 'application/msword' }, undefined],
    [{ filename: 'old.xls', mediaType: 'application/vnd.ms-excel' }, undefined],
    [
      {
        filename: 'slides.pptx',
        mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      },
      'pptx',
    ],
    [{ filename: 'macros.pptm' }, undefined],
    [{ filename: 'notes.odt', mediaType: 'application/vnd.oasis.opendocument.text' }, undefined],
    [
      { filename: 'sheet.ods', mediaType: 'application/vnd.oasis.opendocument.spreadsheet' },
      undefined,
    ],
    [{ filename: 'notes.txt', mediaType: 'text/plain' }, undefined],
    [{ filename: 'docx' }, undefined],
    [{}, undefined],
  ])('classifies %o as %s', (file, kind) => {
    expect(officeKind(file)).toBe(kind);
  });
});

describe('officeText', () => {
  it('reads a Word document', async () => {
    const document = docxFile({ body: paragraph('Hello') });

    const result = await officeText({ bytes: document, filename: 'report.docx', kind: 'docx' });

    expect(result).toBe('Hello');
  });

  it('reads an Excel workbook', async () => {
    const workbook = xlsxFile({ sheets: [{ name: 'Q1', xml: sheet(['Region', 'North']) }] });

    const result = await officeText({ bytes: workbook, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toBe('Sheet "Q1":\nRegion\nNorth');
  });

  it('reports an encrypted workbook as password-protected', async () => {
    const result = officeText({
      bytes: encryptedOfficeFile(),
      filename: 'budget.xlsx',
      kind: 'xlsx',
    });

    await expect(result).rejects.toMatchObject({ reason: 'encrypted' });
  });

  it('refuses an Excel 97-2003 workbook renamed .xlsx as invalid', async () => {
    const workbook = oleFile({ streams: ['Workbook'] });

    const result = officeText({ bytes: workbook, filename: 'budget.xlsx', kind: 'xlsx' });

    await expect(result).rejects.toMatchObject({ reason: 'invalid' });
  });

  it('refuses a Word document sent as a workbook', async () => {
    const document = docxFile({ body: paragraph('Hello') });

    const result = officeText({ bytes: document, filename: 'budget.xlsx', kind: 'xlsx' });

    await expect(result).rejects.toMatchObject({ reason: 'invalid' });
  });

  it('reads workbook entries listed in the zip directory, not hidden ones', async () => {
    const workbook = xlsxFile({ sheets: [{ name: 'Q1', xml: sheet(['listed']) }] });

    const tampered = withHiddenEntry({
      zip: workbook,
      name: 'xl/worksheets/sheet1.xml',
      data: strToU8(`<worksheet ${SHEET_NS}>${sheet(['hidden'])}</worksheet>`),
    });

    const result = await officeText({ bytes: tampered, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toBe('Sheet "Q1":\nlisted');
  });

  it('cuts the text of all sheets together at 60,000 characters', async () => {
    const line = 'x'.repeat(99);

    const workbook = xlsxFile({
      sheets: [
        { name: 'A', xml: sheet(Array(600).fill(line)) },
        { name: 'B', xml: sheet(['b']) },
      ],
    });

    const result = await officeText({ bytes: workbook, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toBe(
      `Sheet "A":\n${`${line}\n`.repeat(598)}${line}\n[budget.xlsx: showing the first 59,910 of 60,024 characters]`,
    );
  });

  it('refuses a file still being read after 20 seconds, and other work goes on meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    workers.script = 'for(;;);';

    const settled = vi.fn();
    const result = officeText({ bytes: docxFile({ body: '' }), filename: 'a.docx', kind: 'docx' });

    result.catch(settled);

    await vi.advanceTimersByTimeAsync(OFFICE_TIMEOUT_MS - 1);

    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    await expect(result).rejects.toMatchObject({ name: 'OfficeFileError', reason: 'too-large' });

    vi.useRealTimers();

    await vi.waitFor(() => expect(workers.last?.threadId).toBe(-1));
  });

  it.each([
    ['throws', 'throw new TypeError("stopped")', { name: 'TypeError', message: 'stopped' }],
    ['exits without a result', 'process.exit(1)', { message: 'The worker exited with code 1' }],
    ['is missing', 'import "file:///missing.js"', { code: 'ERR_MODULE_NOT_FOUND' }],
  ])('refuses the file and logs why when the worker %s', async (_, script, cause) => {
    workers.script = script;

    const logged = vi.spyOn(console, 'error').mockReturnValue();
    const result = officeText({ bytes: docxFile({ body: '' }), filename: 'a.docx', kind: 'docx' });

    await expect(result).rejects.toMatchObject({
      name: 'OfficeFileError',
      reason: 'invalid',
      cause,
    });

    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining(cause),
    );
  });

  it('refuses the file and logs why when a worker cannot start', async () => {
    const cause = new Error('no workers');

    workers.startError = cause;

    const logged = vi.spyOn(console, 'error').mockReturnValue();
    const result = officeText({ bytes: docxFile({ body: '' }), filename: 'a.docx', kind: 'docx' });

    await expect(result).rejects.toMatchObject({
      name: 'OfficeFileError',
      reason: 'invalid',
      cause,
    });

    expect(logged).toHaveBeenCalledExactlyOnceWith(expect.any(String), cause);
  });

  it('refuses the file as too large when the worker runs out of memory', async () => {
    workers.script =
      'throw Object.assign(new Error("out of memory"), { code: "ERR_WORKER_OUT_OF_MEMORY" })';

    const result = officeText({ bytes: docxFile({ body: '' }), filename: 'a.docx', kind: 'docx' });

    await expect(result).rejects.toMatchObject({ name: 'OfficeFileError', reason: 'too-large' });
  });

  it('reads a workbook close to the size limit', async () => {
    const row = (index: number) =>
      `<row r="${index}">${text(`A${index}`, 'x'.repeat(1_000))}</row>`;

    const rows = Array.from({ length: 49_000 }, (_, index) => row(index + 1));

    const bytes = xlsxFile({
      sheets: [{ name: 'Q1', xml: `<sheetData>${rows.join('')}</sheetData>` }],
    });

    const result = await officeText({ bytes, filename: 'budget.xlsx', kind: 'xlsx' });

    expect(result).toMatch(/^Sheet "Q1":\nx{1000}\n/);
  });

  it('sends the worker only what it reads', async () => {
    const props = {
      bytes: docxFile({ body: paragraph('Hello') }),
      filename: 'report.docx',
      kind: 'docx' as const,
      onProgress: () => undefined,
    };

    await expect(officeText(props)).resolves.toBe('Hello');
  });

  it('reads a waiting file once the files before it are stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    workers.script = 'for(;;);';

    const slow = Array.from({ length: availableParallelism() }, () =>
      officeText({ bytes: docxFile({ body: '' }), filename: 'slow.docx', kind: 'docx' }),
    );

    const stopped = Promise.allSettled(slow);

    const next = officeText({
      bytes: docxFile({ body: paragraph('Next') }),
      filename: 'next.docx',
      kind: 'docx',
    });

    await vi.advanceTimersByTimeAsync(0);

    workers.script = undefined;

    await vi.advanceTimersByTimeAsync(OFFICE_TIMEOUT_MS);

    await expect(next).resolves.toBe('Next');
    expect((await stopped).map(({ status }) => status)).toEqual(slow.map(() => 'rejected'));
  });

  it('reads one file per CPU core at a time, and gets to all of them', async () => {
    workers.most = 0;

    const texts = Array.from({ length: availableParallelism() * 2 }, (_, index) => `File ${index}`);

    const results = await Promise.all(
      texts.map((body) =>
        officeText({
          bytes: docxFile({ body: paragraph(body) }),
          filename: 'report.docx',
          kind: 'docx',
        }),
      ),
    );

    expect(results).toEqual(texts);
    expect(workers.most).toBe(availableParallelism());
  });

  it("leaves the caller's bytes usable", async () => {
    const bytes = docxFile({ body: paragraph('Hello') });
    const before = bytes.slice();

    await officeText({ bytes, filename: 'report.docx', kind: 'docx' });

    expect(bytes).toEqual(before);
  });
});
