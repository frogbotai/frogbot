import { describe, expect, it } from 'vitest';

import { unslidButtons } from '../../../scripts/lib/unslidButtons.mjs';

const lines = (...source: string[]) => unslidButtons('Fixture.tsx', source.join('\n'));

describe('unslidButtons', () => {
  it('names the line of a multi-line <button> with no slide', () => {
    expect(
      lines(
        'export function A() {',
        '  return (',
        '    <button',
        '      type="button"',
        '      onClick={() => (1 > 0 ? null : null)}',
        '    >',
        '      x',
        '    </button>',
        '  );',
        '}',
      ),
    ).toEqual([3]);
  });

  it('accepts a direction class, fb-slide-none, or a class inside an expression', () => {
    expect(
      lines(
        'export function A({ on }: { on: boolean }) {',
        '  return (',
        '    <>',
        '      <button className="fb-slide-up-1" type="button">a</button>',
        '      <button className="fb-slide-none" type="button">b</button>',
        '      <button className={`x ${on ? "y" : ""} fb-slide-right-1`} type="button">c</button>',
        '      <button className={on ? "fb-slide-left-1" : "fb-slide-none"} type="button">d</button>',
        '    </>',
        '  );',
        '}',
      ),
    ).toEqual([]);
  });

  it('does not let a later button lend its class to one with an apostrophe in a comment', () => {
    expect(
      lines(
        'export function A() {',
        '  return (',
        '    <>',
        '      <button',
        "        // it's the close button, so it stays where it is",
        '        type="button"',
        '      >',
        '        x',
        '      </button>',
        '      <button className="fb-slide-up-1" type="button">',
        '        y',
        '      </button>',
        '    </>',
        '  );',
        '}',
      ),
    ).toEqual([4]);
  });

  it('does not take a slide class written in a comment inside the tag', () => {
    expect(
      lines(
        'export function A() {',
        '  return (',
        '    <button',
        '      /* not fb-slide-up-1 yet */',
        '      type="button"',
        '    >',
        '      x',
        '    </button>',
        '  );',
        '}',
      ),
    ).toEqual([3]);
  });

  it('catches an unslid button whose handler holds an apostrophe', () => {
    expect(
      lines(
        'export function A({ go }: { go: (word: string) => void }) {',
        '  return (',
        '    <>',
        '      <button onClick={() => go("don\'t")} type="button">',
        '        x',
        '      </button>',
        '      <button className="fb-slide-up-1" type="button">y</button>',
        '    </>',
        '  );',
        '}',
      ),
    ).toEqual([4]);
  });

  it('ignores <button> written in a comment, a string or JSX text', () => {
    expect(
      lines(
        '/** Renders a <button> per option; see the `<button>` docs. */',
        "export const hint = 'Wrap it in a <button> element';",
        '// a <button> here',
        'export function A() {',
        '  return <p>Don\'t use a &lt;button&gt;; <button className="fb-slide-none" type="button">x</button></p>;',
        '}',
      ),
    ).toEqual([]);
  });

  it('skips state buttons, but a tablist role is not a state attribute', () => {
    expect(
      lines(
        'export function A({ on }: { on: boolean }) {',
        '  return (',
        '    <>',
        '      <button role="tab" type="button">a</button>',
        '      <button aria-pressed={on} type="button">b</button>',
        '      <button role={\'switch\'} aria-checked={on} type="button">c</button>',
        '      <button role="tablist" type="button">d</button>',
        '      <button className="fb-slide-up-10" type="button">e</button>',
        '    </>',
        '  );',
        '}',
      ),
    ).toEqual([7, 8]);
  });

  it('treats a role that may be undefined as no state, so the button still names a slide', () => {
    expect(
      lines(
        'export function A({ role, on }: { role?: "radio"; on: boolean }) {',
        '  return <button role={role} aria-checked={role && on} type="button">a</button>;',
        '}',
      ),
    ).toEqual([2]);
  });

  it('checks Radix triggers and close buttons that render their own button, not asChild ones', () => {
    expect(
      lines(
        'export function A() {',
        '  return (',
        '    <>',
        '      <DropdownMenuTrigger className="fb-x">a</DropdownMenuTrigger>',
        '      <Primitive.Close className="fb-x">b</Primitive.Close>',
        '      <PopoverTrigger asChild><Button>c</Button></PopoverTrigger>',
        '      <DialogClose className="fb-x fb-slide-up-1">d</DialogClose>',
        '      <TabsTrigger value="a">e</TabsTrigger>',
        '    </>',
        '  );',
        '}',
      ),
    ).toEqual([4, 5]);
  });
});
