import { afterEach, describe, expect, it } from 'vitest';

import { copyWithTextarea } from '../../../../packages/ui/src/lib/copy-text';

function throwingExec() {
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: () => {
      throw new Error('SecurityError');
    },
  });
}

afterEach(() => {
  Reflect.deleteProperty(document, 'execCommand');
});

describe('copyWithTextarea', () => {
  it('removes the textarea even when execCommand throws', () => {
    throwingExec();

    expect(() => copyWithTextarea('secret')).toThrow('SecurityError');
    expect(document.querySelector('textarea')).toBeNull();
  });
});
