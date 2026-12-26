import { strToU8 } from 'fflate';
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
  last: undefined as WorkerThreads.Worker | undefined,
  running: 0,
  most: 0,
}));

vi.mock('worker_threads', async (importOriginal) => {
  const actual = await importOriginal<typeof WorkerThreads>();

  class Worker extends actual.Worker {
    constructor(url: URL, options: WorkerThreads.WorkerOptions) {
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
  vi.useRealTimers();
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
    ['throws', 'throw new TypeError("stopped")', expect.any(TypeError)],
    ['exits without a result', 'process.exit(1)', undefined],
  ])('refuses the file when the worker %s', async (_, script, cause) => {
    workers.script = script;

    const result = officeText({ bytes: docxFile({ body: '' }), filename: 'a.docx', kind: 'docx' });

    await expect(result).rejects.toMatchObject({
      name: 'OfficeFileError',
      reason: 'invalid',
      cause,
    });
  });

  it('reads at most four files at a time, and gets to all of them', async () => {
    workers.most = 0;

    const texts = Array.from({ length: 10 }, (_, index) => `File ${index}`);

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
    expect(workers.most).toBe(4);
  });

  it("leaves the caller's bytes usable", async () => {
    const bytes = docxFile({ body: paragraph('Hello') });
    const before = bytes.slice();

    await officeText({ bytes, filename: 'report.docx', kind: 'docx' });

    expect(bytes).toEqual(before);
  });
});
