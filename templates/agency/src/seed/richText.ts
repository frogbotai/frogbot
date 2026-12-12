/** A block of a sample document: a paragraph, or a heading written as `## Heading`. */
export type Block = string;

function text(value: string) {
  return {
    type: 'text' as const,
    text: value,
    detail: 0,
    format: 0,
    mode: 'normal' as const,
    style: '',
    version: 1,
  };
}

function node(block: Block) {
  const base = {
    direction: 'ltr' as const,
    format: '' as const,
    indent: 0,
    version: 1,
  };

  if (block.startsWith('## ')) {
    return {
      ...base,
      type: 'heading' as const,
      tag: 'h2' as const,
      children: [text(block.slice(3))],
    };
  }

  return {
    ...base,
    type: 'paragraph' as const,
    textFormat: 0,
    textStyle: '',
    children: [text(block)],
  };
}

/** Rich text in the editor's stored shape: one paragraph per string, `## ` strings as headings. */
export function richText(...blocks: Block[]) {
  return {
    root: {
      type: 'root' as const,
      direction: 'ltr' as const,
      format: '' as const,
      indent: 0,
      version: 1,
      children: blocks.map(node),
    },
  };
}
