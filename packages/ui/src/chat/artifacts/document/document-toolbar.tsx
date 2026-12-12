'use client';

import { $isLinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link';
import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createHeadingNode,
  $createQuoteNode,
  $isHeadingNode,
  $isQuoteNode,
} from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import { $findMatchingParent, $getNearestNodeOfType, mergeRegister } from '@lexical/utils';
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
  type TextFormatType,
} from 'lexical';
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/dropdown-menu.js';
import CheckListIcon from '../../../icons/icons/CheckListIcon.js';
import ChevronDownIcon from '../../../icons/icons/ChevronDownIcon.js';
import CodeIcon from '../../../icons/icons/CodeIcon.js';
import LinkIcon from '../../../icons/icons/LinkIcon.js';
import ListIcon from '../../../icons/icons/ListIcon.js';
import SparkleIcon from '../../../icons/icons/SparkleIcon.js';

const baseClass = 'fb-document-toolbar';
const GAP = 8;

type Block = 'paragraph' | 'h1' | 'h2' | 'h3' | 'quote' | 'bullet' | 'check' | 'other';

const BLOCKS = [
  { block: 'paragraph', label: 'Text' },
  { block: 'h1', label: 'Heading 1' },
  { block: 'h2', label: 'Heading 2' },
  { block: 'h3', label: 'Heading 3' },
  { block: 'quote', label: 'Quote' },
] as const;

const MARKS: readonly { format: TextFormatType; label: string; glyph: ReactNode }[] = [
  { format: 'bold', label: 'Bold', glyph: <b>B</b> },
  { format: 'italic', label: 'Italic', glyph: <i>I</i> },
  { format: 'strikethrough', label: 'Strikethrough', glyph: <s>S</s> },
  { format: 'code', label: 'Code', glyph: <CodeIcon aria-hidden size={16} /> },
];

type Shown = {
  block: Block;
  formats: ReadonlySet<TextFormatType>;
  link: boolean;
};

function $readShown(): Shown | undefined {
  const selection = $getSelection();

  if (!$isRangeSelection(selection) || selection.isCollapsed()) return undefined;

  const anchor = selection.anchor.getNode();
  const top = anchor.getKey() === 'root' ? anchor : anchor.getTopLevelElementOrThrow();
  const list = $getNearestNodeOfType(anchor, ListNode);
  const block: Block = $isListNode(list)
    ? list.getListType() === 'check'
      ? 'check'
      : list.getListType() === 'bullet'
        ? 'bullet'
        : 'other'
    : $isHeadingNode(top)
      ? ((['h1', 'h2', 'h3'] as const).find((tag) => tag === top.getTag()) ?? 'other')
      : $isQuoteNode(top)
        ? 'quote'
        : top.getType() === 'paragraph'
          ? 'paragraph'
          : 'other';

  return {
    block,
    formats: new Set(
      MARKS.map(({ format }) => format).filter((format) => selection.hasFormat(format)),
    ),
    link: Boolean($findMatchingParent(anchor, $isLinkNode)),
  };
}

function setBlock(editor: LexicalEditor, block: (typeof BLOCKS)[number]['block']) {
  editor.update(() => {
    const selection = $getSelection();

    if (!$isRangeSelection(selection)) return;

    $setBlocksType(selection, () =>
      block === 'paragraph'
        ? $createParagraphNode()
        : block === 'quote'
          ? $createQuoteNode()
          : $createHeadingNode(block),
    );
  });
}

function domRange(root: HTMLElement): Range | undefined {
  const selection = root.ownerDocument.getSelection();

  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return undefined;

  const range = selection.getRangeAt(0);

  return root.contains(range.commonAncestorContainer) ? range : undefined;
}

/**
 * The formatting toolbar that floats over a selection in the document editor: text style, inline
 * marks, link, lists and Ask, which moves focus to the chat with the selection attached.
 */
export function DocumentToolbar({ onAsk }: { onAsk?: () => void }) {
  const [editor] = useLexicalComposerContext();
  const [shown, setShown] = useState<Shown>();
  const [dragging, setDragging] = useState(false);
  const [linking, setLinking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (linking) linkInput.current?.focus();
  }, [linking]);

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(({ editorState }) => {
          const next = editor.isEditable() ? editorState.read($readShown) : undefined;

          setShown(next);
          if (!next) setLinking(false);
        }),
        editor.registerEditableListener((editable) => {
          if (!editable) setShown(undefined);
        }),
        editor.registerRootListener((root, previous) => {
          const down = (event: PointerEvent) => {
            if (event.button === 0) setDragging(true);
          };

          previous?.removeEventListener('pointerdown', down);
          root?.addEventListener('pointerdown', down);
        }),
      ),
    [editor],
  );

  useEffect(() => {
    if (!dragging) return;

    const up = () => setDragging(false);

    document.addEventListener('pointerup', up);

    return () => document.removeEventListener('pointerup', up);
  }, [dragging]);

  const place = useCallback(() => {
    const root = editor.getRootElement();
    const node = toolbar.current;
    const frame = node?.offsetParent;

    if (!root || !node || !(frame instanceof HTMLElement)) return;

    const range = domRange(root);

    if (!range || typeof range.getBoundingClientRect !== 'function') return;

    const rect = range.getBoundingClientRect();
    const origin = frame.getBoundingClientRect();
    const above = rect.top - origin.top - node.offsetHeight - GAP;
    const top = above >= 0 ? above : rect.bottom - origin.top + GAP;
    const widest = Math.max(0, frame.clientWidth - node.offsetWidth);

    setPosition({ top, left: Math.min(Math.max(0, rect.left - origin.left), widest) });
  }, [editor]);

  const visible = Boolean(shown) && !dragging;

  useLayoutEffect(() => {
    if (visible && !linking && !menuOpen) place();
  }, [visible, shown, linking, menuOpen, place]);

  if (!visible || !shown) return null;

  const run = (action: () => void) => () => {
    action();
    editor.focus();
  };

  const submitLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const url = new FormData(event.currentTarget).get('url');

    if (typeof url === 'string' && url.trim()) {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, url.trim());
    }

    setLinking(false);
    editor.focus();
  };

  const blockLabel = BLOCKS.find(({ block }) => block === shown.block)?.label ?? 'Text';

  return (
    <div
      aria-label="Formatting"
      className={baseClass}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
      ref={toolbar}
      role="toolbar"
      data-placed={position ? true : undefined}
      style={position ? { top: position.top, left: position.left } : undefined}
    >
      {linking ? (
        <form className={`${baseClass}__link`} onSubmit={submitLink}>
          <input
            aria-label="Link address"
            ref={linkInput}
            className={`${baseClass}__input`}
            name="url"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;

              event.preventDefault();
              setLinking(false);
              editor.focus();
            }}
            placeholder="Paste a link"
            type="url"
          />
        </form>
      ) : (
        <>
          <DropdownMenu
            onOpenChange={(open) => {
              setMenuOpen(open);
              if (!open) editor.focus();
            }}
          >
            <DropdownMenuTrigger
              className={`${baseClass}__button ${baseClass}__button--style fb-slide-up-1`}
              title="Text style"
            >
              {blockLabel}
              <ChevronDownIcon aria-hidden size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
              {BLOCKS.map(({ block, label }) => (
                <DropdownMenuItem key={block} onSelect={() => setBlock(editor, block)}>
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span aria-hidden className={`${baseClass}__separator`} />
          {MARKS.map(({ format, glyph, label }) => (
            <button
              aria-label={label}
              aria-pressed={shown.formats.has(format)}
              className={`${baseClass}__button fb-slide-up-1`}
              key={format}
              onClick={run(() => editor.dispatchCommand(FORMAT_TEXT_COMMAND, format))}
              title={label}
              type="button"
            >
              {glyph}
            </button>
          ))}
          <button
            aria-label={shown.link ? 'Remove link' : 'Link'}
            aria-pressed={shown.link}
            className={`${baseClass}__button fb-slide-up-1`}
            onClick={() =>
              shown.link
                ? run(() => editor.dispatchCommand(TOGGLE_LINK_COMMAND, null))()
                : setLinking(true)
            }
            title={shown.link ? 'Remove link' : 'Link'}
            type="button"
          >
            <LinkIcon aria-hidden size={16} />
          </button>
          <span aria-hidden className={`${baseClass}__separator`} />
          <button
            aria-label="Bulleted list"
            aria-pressed={shown.block === 'bullet'}
            className={`${baseClass}__button fb-slide-up-1`}
            onClick={run(() =>
              shown.block === 'bullet'
                ? editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
                : editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
            )}
            title="Bulleted list"
            type="button"
          >
            <ListIcon aria-hidden size={16} />
          </button>
          <button
            aria-label="Checklist"
            aria-pressed={shown.block === 'check'}
            className={`${baseClass}__button fb-slide-up-1`}
            onClick={run(() =>
              shown.block === 'check'
                ? editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
                : editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined),
            )}
            title="Checklist"
            type="button"
          >
            <CheckListIcon aria-hidden size={16} />
          </button>
          {onAsk ? (
            <>
              <span aria-hidden className={`${baseClass}__separator`} />
              <button
                className={`${baseClass}__button ${baseClass}__button--ask fb-slide-up-1`}
                onClick={onAsk}
                title="Ask the agent about the selection"
                type="button"
              >
                <SparkleIcon aria-hidden size={16} />
                Ask
              </button>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
