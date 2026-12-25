import {
  type AnchorHTMLAttributes,
  type ElementType,
  Fragment,
  memo,
  type MouseEvent,
  type ReactNode,
  useMemo,
} from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

import { useSidePanel } from '../components/side-panel-host.js';
import { CodeBlock } from './code-block.js';
import { useLinkedRecord } from './linked-records.js';
import { markdownBlocks } from './markdown-blocks.js';
import { MarkdownTable } from './markdown-table.js';
import { recordEntry } from './panel/entries.js';
import { useChatProvider } from './provider.js';
import { cellSize } from './table-layout.js';

export interface MarkdownProps {
  children: string;
}

function safeUrl(url: string) {
  return /^(https?:|mailto:|\/|#)/i.test(url);
}

function textOf(node: MarkdownNode | undefined): string {
  return node?.value ?? node?.children?.map(textOf).join('') ?? '';
}

function sizeProps(node: MarkdownNode | undefined) {
  const size = cellSize(textOf(node));

  return size ? { [`data-${size}`]: '' } : {};
}

function styled(Tag: ElementType, className: string) {
  return function Styled({ node: _, ...props }: ExtraProps & { children?: ReactNode }) {
    return <Tag className={className} {...props} />;
  };
}

const components: Components = {
  p: styled('p', 'fb-markdown__paragraph'),
  hr: styled('hr', 'fb-markdown__rule'),
  ol: styled('ol', 'fb-markdown__ordered-list'),
  li: styled('li', 'fb-markdown__list-item'),
  ul: styled('ul', 'fb-markdown__unordered-list'),
  strong: styled('strong', 'fb-markdown__strong'),
  em: styled('span', 'fb-markdown__emphasis'),
  blockquote: styled('blockquote', 'fb-markdown__blockquote'),
  del: styled('span', 'fb-markdown__strikethrough'),
  h1: styled('h1', 'fb-markdown__heading-1'),
  h2: styled('h2', 'fb-markdown__heading-2'),
  h3: styled('h3', 'fb-markdown__heading-3'),
  h4: styled('h4', 'fb-markdown__heading-4'),
  h5: styled('h5', 'fb-markdown__heading-5'),
  h6: styled('h6', 'fb-markdown__heading-6'),
  thead: styled('thead', 'fb-markdown__table-head'),
  tr: styled('tr', 'fb-markdown__table-row'),
  code: ({ children, className, node: _, ...props }) => {
    const value = String(children);
    const code = value.replace(/\n$/, '');
    if (!value.includes('\n')) {
      return (
        <code className="fb-markdown__inline-code" {...props}>
          {code}
        </code>
      );
    }

    const language = className?.match(/language-([\w+#-]+)/)?.[1];

    return <CodeBlock code={code} language={language} />;
  },
  pre: ({ children }) => <>{children}</>,
  a: ({ children, href, node: _, ...props }) => {
    if (!href || !safeUrl(href)) return <Fragment>{children}</Fragment>;

    return (
      <MarkdownLink href={href} {...props}>
        {children}
      </MarkdownLink>
    );
  },
  table: ({ children, node: _, ...props }) => <MarkdownTable {...props}>{children}</MarkdownTable>,
  th: ({ node, ...props }) => (
    <th className="fb-markdown__table-header" {...sizeProps(node)} {...props} />
  ),
  td: ({ node, ...props }) => (
    <td className="fb-markdown__table-cell" {...sizeProps(node)} {...props} />
  ),
};

type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };

const CELL_BREAK = /^<br\s*\/?>$/i;

function remarkCellBreaks() {
  const walk = (node: MarkdownNode, inCell: boolean) => {
    node.children?.forEach((child, index, children) => {
      if (inCell && child.type === 'html' && CELL_BREAK.test(child.value ?? '')) {
        children[index] = { type: 'break' };
      } else {
        walk(child, inCell || child.type === 'tableCell');
      }
    });
  };

  return (tree: MarkdownNode) => walk(tree, false);
}

const remarkPlugins = [remarkGfm, remarkBreaks, remarkCellBreaks];

const keepUrl = (url: string) => url;

const MarkdownBlock = memo(function MarkdownBlock({ children }: { children: string }) {
  return (
    <ReactMarkdown components={components} remarkPlugins={remarkPlugins} urlTransform={keepUrl}>
      {children}
    </ReactMarkdown>
  );
});

function isPlainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function MarkdownLink({
  children,
  href,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { children?: ReactNode; href: string }) {
  const provider = useChatProvider();
  const panel = useSidePanel();
  const linked = provider?.recordFromHref?.(href);
  const record = panel && provider?.recordPanel ? linked : undefined;

  useLinkedRecord(linked);

  return (
    <a
      className="fb-markdown__link"
      href={href}
      rel="noreferrer"
      target={href.startsWith('http') && !record ? '_blank' : undefined}
      {...props}
      onClick={(event) => {
        if (!record || !panel || !isPlainClick(event)) return;

        event.preventDefault();

        void panel.open(
          recordEntry({ ...record, label: event.currentTarget.textContent || String(record.id) }),
        );
      }}
    >
      {children}
    </a>
  );
}

export function Markdown({ children }: MarkdownProps) {
  const blocks = useMemo(() => markdownBlocks(children), [children]);

  return (
    <div className="fb-markdown">
      {blocks.map((block, index) => (
        <MarkdownBlock key={index}>{block}</MarkdownBlock>
      ))}
    </div>
  );
}
