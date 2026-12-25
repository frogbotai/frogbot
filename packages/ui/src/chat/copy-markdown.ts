import MarkdownIt from 'markdown-it';

import { copyText } from '../lib/copy-text.js';

const markdown = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
});

const markdownPatterns = [
  /\*\*[^*]+\*\*/,
  /\*[^*]+\*/,
  /^#+\s/m,
  /^[\s]*[-*+]\s/m,
  /^\s*\d+\.\s/m,
  /`[^`]+`/,
  /```[\s\S]*?```/,
  /\[([^\]]+)]\(([^)]+)\)/,
];

export async function copyMarkdown(text: string): Promise<boolean> {
  const rich = markdownPatterns.some((pattern) => pattern.test(text));

  if (!rich || !navigator.clipboard || typeof ClipboardItem === 'undefined') return copyText(text);

  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([markdown.render(text)], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ]);

    return true;
  } catch {
    return copyText(text);
  }
}
