import { afterEach, describe, expect, it, vi } from 'vitest';

import { downloadBlob } from '../../../../packages/ui/src/lib/download-blob';

describe('downloadBlob', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('saves the blob under its name, and frees the URL only after the browser has read it', () => {
    vi.useFakeTimers();

    const blob = new Blob(['a,b']);
    const createObjectURL = vi.fn(() => 'blob:people');
    const revokeObjectURL = vi.fn();
    const clicked: { download: string; href: string }[] = [];

    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));

    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ download: this.download, href: this.href });
    });

    downloadBlob(blob, 'people.csv');

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clicked).toEqual([{ download: 'people.csv', href: 'blob:people' }]);

    vi.advanceTimersByTime(999);

    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:people');
  });
});
