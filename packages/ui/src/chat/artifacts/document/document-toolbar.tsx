'use client';

import { $createCodeNode, $isCodeNode } from '@lexical/code-core';
import { $isLinkNode, TOGGLE_LINK_COMMAND } from '@lexical/link';
import {
  $isListNode,
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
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
import { $findTableNode } from '@lexical/table';
import { $findMatchingParent, $getNearestNodeOfType, mergeRegister } from '@lexical/utils';
import {
  $createParagraphNode,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isRootNode,
  BLUR_COMMAND,
  COMMAND_PRIORITY_LOW,
  FOCUS_COMMAND,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
  type TextFormatType,
} from 'lexical';
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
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
import ListNumberedIcon from '../../../icons/icons/ListNumberedIcon.js';
import SparkleIcon from '../../../icons/icons/SparkleIcon.js';
import TableIcon from '../../../icons/icons/TableIcon.js';
import { $insertTable } from './document-table.js';
import { linkAddress } from './link-address.js';

const baseClass = 'fb-document-toolbar';
const GAP = 8;

type Block =
  'paragraph' | 'h1' | 'h2' | 'h3' | 'quote' | 'code' | 'bullet' | 'number' | 'check' | 'other';

const BLOCKS = [
  { block: 'paragraph', label: 'Text' },
  { block: 'h1', label: 'Heading 1' },
  { block: 'h2', label: 'Heading 2' },
  { block: 'h3', label: 'Heading 3' },
  { block: 'quote', label: 'Quote' },
  { block: 'code', label: 'Code block' },
] as const;

const LISTS = [
  {
    block: 'bullet',
    label: 'Bulleted list',
    command: INSERT_UNORDERED_LIST_COMMAND,
    Icon: ListIcon,
  },
  {
    block: 'number',
    label: 'Numbered list',
    command: INSERT_ORDERED_LIST_COMMAND,
    Icon: ListNumberedIcon,
  },
  { block: 'check', label: 'Checklist', command: INSERT_CHECK_LIST_COMMAND, Icon: CheckListIcon },
] as const;

const MARKS: readonly { format: TextFormatType; label: string; glyph: ReactNode }[] = [
  { format: 'bold', label: 'Bold', glyph: <b>B</b> },
  { format: 'italic', label: 'Italic', glyph: <i>I</i> },
  { format: 'strikethrough', label: 'Strikethrough', glyph: <s>S</s> },
  { format: 'code', label: 'Code', glyph: <CodeIcon aria-hidden size={16} /> },
];

type Shown = {
  block: Block;
  caret: boolean;
  formats: ReadonlySet<TextFormatType>;
  inTable: boolean;
  link: boolean;
};

function $readShown(): Shown | undefined {
  const selection = $getSelection();

  if (!$isRangeSelection(selection)) return undefined;

  const anchor = selection.anchor.getNode();
  const top = anchor.getKey() === 'root' ? anchor : anchor.getTopLevelElementOrThrow();
  const caret = selection.isCollapsed();

  if (caret && !(($isParagraphNode(top) || $isRootNode(top)) && top.isEmpty())) return undefined;

  const list = $getNearestNodeOfType(anchor, ListNode);
  const block: Block = $isListNode(list)
    ? (LISTS.find(({ block }) => block === list.getListType())?.block ?? 'other')
    : $isHeadingNode(top)
      ? ((['h1', 'h2', 'h3'] as const).find((tag) => tag === top.getTag()) ?? 'other')
      : $isQuoteNode(top)
        ? 'quote'
        : $isCodeNode(top)
          ? 'code'
          : top.getType() === 'paragraph'
            ? 'paragraph'
            : 'other';

  return {
    block,
    caret,
    inTable: Boolean($findTableNode(anchor)),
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
          : block === 'code'
            ? $createCodeNode()
            : $createHeadingNode(block),
    );
  });
}

function scrollParent(node: HTMLElement): HTMLElement | undefined {
  for (let current = node.parentElement; current; current = current.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(current).overflowY)) return current;
  }

  return undefined;
}

function selectionRect(root: HTMLElement): DOMRect | undefined {
  const selection = root.ownerDocument.getSelection();

  if (!selection || selection.rangeCount === 0) return undefined;

  const range = selection.getRangeAt(0);

  if (!root.contains(range.commonAncestorContainer)) return undefined;
  if (typeof range.getBoundingClientRect !== 'function') return undefined;

  const rect = range.getBoundingClientRect();
  const line = range.startContainer;
  const block = line instanceof Element ? line : line.parentElement;

  return rect.height === 0 && block ? block.getBoundingClientRect() : rect;
}

/**
 * The formatting toolbar that floats over a selection in the document editor: text style, inline
 * marks, link, lists, Insert table and Ask, which moves focus to the chat with the selection
 * attached. A click into an empty line shows the block actions alone, so a table or list can start
 * there, even in an empty document.
 */
export function DocumentToolbar({ onAsk }: { onAsk?: () => void }) {
  const [editor] = useLexicalComposerContext();
  const [shown, setShown] = useState<Shown>();
  const [dragging, setDragging] = useState(false);
  const [pointer, setPointer] = useState(false);
  const [linking, setLinking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [blurred, setBlurred] = useState(false);
  const [linkError, setLinkError] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  const toolbar = useRef<HTMLDivElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const errorId = useId();

  const keeps = useCallback(
    (next: EventTarget | null) =>
      next instanceof Node &&
      [editor.getRootElement(), toolbar.current, menu.current].some((area) => area?.contains(next)),
    [editor],
  );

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
        editor.registerCommand(
          BLUR_COMMAND,
          (event) => {
            if (!keeps(event.relatedTarget)) setBlurred(true);

            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
        editor.registerCommand(
          FOCUS_COMMAND,
          () => {
            setBlurred(false);

            return false;
          },
          COMMAND_PRIORITY_LOW,
        ),
        editor.registerEditableListener((editable) => {
          if (!editable) setShown(undefined);
        }),
        editor.registerRootListener((root, previous) => {
          const down = (event: PointerEvent) => {
            if (event.button !== 0) return;

            setDragging(true);
            setPointer(true);
          };

          const key = () => setPointer(false);

          previous?.removeEventListener('pointerdown', down);
          previous?.removeEventListener('keydown', key);
          root?.addEventListener('pointerdown', down);
          root?.addEventListener('keydown', key);
        }),
      ),
    [editor, keeps],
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

    const rect = selectionRect(root);

    if (!rect) return;

    const origin = frame.getBoundingClientRect();
    const ceiling = Math.max(origin.top, scrollParent(frame)?.getBoundingClientRect().top ?? 0);
    const fitsAbove = rect.top - node.offsetHeight - GAP >= ceiling;
    const top = fitsAbove
      ? rect.top - origin.top - node.offsetHeight - GAP
      : rect.bottom - origin.top + GAP;

    const widest = Math.max(0, frame.clientWidth - node.offsetWidth);

    setPosition({ top, left: Math.min(Math.max(0, rect.left - origin.left), widest) });
  }, [editor]);

  const visible = Boolean(shown) && !dragging && !blurred && (!shown?.caret || pointer);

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

    const typed = new FormData(event.currentTarget).get('url');
    const url = typeof typed === 'string' ? linkAddress(typed) : undefined;

    if (typeof typed === 'string' && typed.trim() && !url) {
      setLinkError(true);

      return;
    }

    if (url) editor.dispatchCommand(TOGGLE_LINK_COMMAND, url);

    setLinkError(false);
    setLinking(false);
    editor.focus();
  };

  const blockLabel = BLOCKS.find(({ block }) => block === shown.block)?.label ?? 'Text';

  return (
    <div
      aria-label="Formatting"
      className={baseClass}
      onBlur={(event) => {
        if (!keeps(event.relatedTarget)) setBlurred(true);
      }}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
      ref={toolbar}
      role="toolbar"
      data-placed={position ? true : undefined}
      style={position ? { top: position.top, left: position.left } : undefined}
    >
      {linking ? (
        <form className={`${baseClass}__link`} noValidate onSubmit={submitLink}>
          <input
            aria-label="Link address"
            ref={linkInput}
            className={`${baseClass}__input`}
            name="url"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;

              event.preventDefault();
              setLinking(false);
              setLinkError(false);
              editor.focus();
            }}
            aria-describedby={linkError ? errorId : undefined}
            aria-invalid={linkError || undefined}
            onChange={() => setLinkError(false)}
            placeholder="Paste a link"
            inputMode="url"
            type="text"
          />
          {linkError ? (
            <span className={`${baseClass}__error`} id={errorId}>
              Use a web, email or phone link
            </span>
          ) : null}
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
            <DropdownMenuContent
              align="start"
              ref={menu}
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              {BLOCKS.filter(({ block }) => !(shown.inTable && block === 'code')).map(
                ({ block, label }) => (
                  <DropdownMenuItem key={block} onSelect={() => setBlock(editor, block)}>
                    {label}
                  </DropdownMenuItem>
                ),
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <span aria-hidden className={`${baseClass}__separator`} />
          {shown.caret ? null : (
            <>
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
                onClick={() => {
                  if (shown.link) {
                    run(() => editor.dispatchCommand(TOGGLE_LINK_COMMAND, null))();

                    return;
                  }

                  setLinkError(false);
                  setLinking(true);
                }}
                title={shown.link ? 'Remove link' : 'Link'}
                type="button"
              >
                <LinkIcon aria-hidden size={16} />
              </button>
              <span aria-hidden className={`${baseClass}__separator`} />
            </>
          )}
          {LISTS.map(({ block, command, Icon, label }) => (
            <button
              aria-label={label}
              aria-pressed={shown.block === block}
              className={`${baseClass}__button fb-slide-up-1`}
              key={block}
              onClick={run(() =>
                shown.block === block
                  ? editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
                  : editor.dispatchCommand(command, undefined),
              )}
              title={label}
              type="button"
            >
              <Icon aria-hidden size={16} />
            </button>
          ))}
          {shown.inTable ? null : (
            <button
              aria-label="Insert table"
              className={`${baseClass}__button fb-slide-up-1`}
              onClick={run(() => editor.update($insertTable))}
              title="Insert table"
              type="button"
            >
              <TableIcon aria-hidden size={16} />
            </button>
          )}
          {onAsk && !shown.caret ? (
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
