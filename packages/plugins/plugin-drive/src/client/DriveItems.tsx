'use client';

import {
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frogbotai/ui';
import { MoreHorizontalIcon, StarIcon } from '@frogbotai/ui/icons';
import { formatBytes } from '@frogbotai/ui/shared';
import {
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { DriveEntry, DriveItem } from '../types.js';
import { TileMeta, TilePreview } from './DriveTile.js';
import { DRAG_TYPE, fileKind, formatDate, itemKey, toItem } from './format.js';
import { EntryIcon } from './icons.js';

/** One action in an item's ••• menu. */
export type DriveItemAction = {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
  separated?: boolean;
};

/** Drive's bulk operations apply to every selected item or none of them. */
export function DriveSelection({
  entries,
  onClear,
  children,
}: {
  entries: readonly DriveEntry[];
  onClear: () => void;
  children: ReactNode;
}) {
  if (!entries.length) return null;
  const restricted = entries.filter((entry) => entry.canEdit === false).length;

  return (
    <div aria-label="Selection" className="fb-drive__selection" role="toolbar">
      <span>
        {entries.length} selected
        {restricted
          ? restricted === entries.length
            ? ' · View only'
            : ` · ${restricted} view only`
          : null}
      </span>
      {restricted ? null : children}
      <Button onClick={onClear} size="sm" variant="ghost">
        Clear
      </Button>
    </div>
  );
}

export type DriveItemsProps = {
  items: readonly DriveEntry[];
  layout: 'list' | 'grid';
  selected: ReadonlySet<string>;
  onSelect: (keys: Set<string>) => void;
  /** Opens a file or artifact in the panel, or a folder in the page. */
  onOpen: (entry: DriveEntry) => void;
  onRename: (entry: DriveEntry, name: string) => void;
  /** Moves dragged items into a folder. Without it, nothing drags. */
  onMove?: (items: DriveItem[], to: DriveEntry) => void;
  onTrash: (entries: DriveEntry[]) => void;
  actions: (entry: DriveEntry) => DriveItemAction[];
  renaming?: string;
  onRenaming: (key: string | undefined) => void;
  /** Shows each item's type instead of its size, as Recent and Starred do. */
  showLocation?: boolean;
  /** The date column's heading. Defaults to `Modified`. */
  dateLabel?: string;
};

function RenameInput({
  entry,
  onDone,
}: {
  entry: DriveEntry;
  onDone: (name: string | undefined) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(entry.name);

  useEffect(() => {
    const input = ref.current;

    if (!input) return;

    input.focus();

    const dot = entry.kind === 'file' ? entry.name.lastIndexOf('.') : -1;

    input.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  }, [entry]);

  const finish = () => {
    const name = value.trim();

    onDone(name && name !== entry.name ? name : undefined);
  };

  return (
    <input
      aria-label={`Rename ${entry.name}`}
      className="fb-drive__rename"
      onBlur={finish}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter') finish();

        if (event.key === 'Escape') onDone(undefined);
      }}
      ref={ref}
      value={value}
    />
  );
}

function ItemMenu({ entry, actions }: { entry: DriveEntry; actions: DriveItemAction[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`More actions for ${entry.name}`}
        className="fb-drive__more fb-slide-up-1"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <MoreHorizontalIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        {actions.map((action) => (
          <Fragment key={action.label}>
            {action.separated ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              className={action.destructive ? 'fb-drive__menu-danger' : undefined}
              onSelect={action.onSelect}
            >
              {action.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Drive's folders, files and artifacts as a grid or a list. In grid view, folders sit as compact
 * drop-target cards above visual file & artifact thumbnail cards. A click selects a row and opens
 * it (a file or artifact in the panel, a folder in the page); Ctrl or Cmd adds to the selection
 * and Shift selects a range. Enter opens, Delete trashes, F2 renames. Items drag onto folders.
 */
export function DriveItems({
  actions,
  dateLabel = 'Modified',
  items,
  layout,
  onMove,
  onOpen,
  onRename,
  onRenaming,
  onSelect,
  onTrash,
  renaming,
  selected,
  showLocation,
}: DriveItemsProps) {
  const anchor = useRef<string | undefined>(undefined);
  const [dropTarget, setDropTarget] = useState<string>();
  const folders = items.filter((entry) => entry.kind === 'folder');
  const rest = items.filter((entry) => entry.kind !== 'folder');
  const keys = (layout === 'grid' ? [...folders, ...rest] : items).map(itemKey);
  const chosen = items.filter((entry) => selected.has(itemKey(entry)));
  const canChangeSelection = chosen.every((entry) => entry.canEdit !== false);
  const canDrag = (entry: DriveEntry) =>
    Boolean(onMove) &&
    entry.canEdit !== false &&
    renaming !== itemKey(entry) &&
    (!selected.has(itemKey(entry)) || canChangeSelection);

  const range = (key: string) => {
    const start = anchor.current;

    if (!start || !selected.has(start) || !keys.includes(start)) return false;

    const from = keys.indexOf(start);
    const to = keys.indexOf(key);

    onSelect(new Set(keys.slice(Math.min(from, to), Math.max(from, to) + 1)));

    return true;
  };

  const click = (event: MouseEvent, entry: DriveEntry) => {
    const key = itemKey(entry);

    if (event.shiftKey && range(key)) return;

    anchor.current = key;

    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      const next = new Set(selected);

      if (next.has(key)) next.delete(key);
      else next.add(key);

      onSelect(next);

      return;
    }

    onSelect(new Set([key]));
    onOpen(entry);
  };

  const mouseDown = (event: MouseEvent) => {
    if (event.detail > 1 && !(event.target instanceof HTMLInputElement)) event.preventDefault();
  };

  const toggle = (entry: DriveEntry, checked: boolean) => {
    const key = itemKey(entry);
    const next = new Set(selected);

    if (checked) next.add(key);
    else next.delete(key);

    anchor.current = key;
    onSelect(next);
  };

  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (renaming) return;

    const focused = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
    const target =
      items.find((entry) => itemKey(entry) === focused) ??
      (chosen.length === 1 ? chosen[0] : undefined);

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      anchor.current = undefined;
      onSelect(new Set(keys));
    } else if (event.key === 'Enter' && target) {
      event.preventDefault();
      onOpen(target);
    } else if (event.key === ' ' && target) {
      event.preventDefault();
      if (!event.shiftKey || !range(itemKey(target))) {
        toggle(target, !selected.has(itemKey(target)));
      }
    } else if (
      (event.key === 'Delete' || (event.key === 'Backspace' && (event.metaKey || event.ctrlKey))) &&
      chosen.length > 0
    ) {
      event.preventDefault();
      if (canChangeSelection) onTrash(chosen);
    } else if (event.key === 'F2' && target && target.canEdit !== false && onMove) {
      event.preventDefault();
      onRenaming(itemKey(target));
    } else if (event.key === 'Escape' && selected.size > 0) {
      onSelect(new Set());
    }
  };

  const dragStart = (event: DragEvent, entry: DriveEntry) => {
    if (!canDrag(entry)) {
      event.preventDefault();

      return;
    }

    const moving = selected.has(itemKey(entry)) ? chosen.map(toItem) : [toItem(entry)];

    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(moving));
    event.dataTransfer.effectAllowed = 'move';
  };

  const dropProps = (entry: DriveEntry) => {
    if (!onMove || entry.kind !== 'folder' || entry.canEdit === false) return {};

    const key = itemKey(entry);

    return {
      onDragLeave: () => setDropTarget((current) => (current === key ? undefined : current)),
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTarget(key);
      },
      onDrop: (event: DragEvent) => {
        setDropTarget(undefined);

        const raw = event.dataTransfer.getData(DRAG_TYPE);

        if (!raw) return;

        event.preventDefault();

        const moving = (JSON.parse(raw) as DriveItem[]).filter((item) => itemKey(item) !== key);

        const restricted = new Set(items.filter((row) => row.canEdit === false).map(itemKey));

        if (moving.some((item) => restricted.has(itemKey(item)))) return;

        if (moving.length > 0) onMove(moving, entry);
      },
    };
  };

  const name = (entry: DriveEntry): ReactNode =>
    renaming === itemKey(entry) && entry.canEdit !== false ? (
      <RenameInput
        entry={entry}
        onDone={(next) => {
          onRenaming(undefined);

          if (next) onRename(entry, next);
        }}
      />
    ) : (
      <span className="fb-drive__name" title={entry.name}>
        {entry.name}
      </span>
    );

  const row = (entry: DriveEntry, extraClass?: string) => {
    const key = itemKey(entry);
    const isSelected = selected.has(key);

    return {
      key,
      'aria-selected': isSelected,
      className: `fb-drive__item${extraClass ? ` ${extraClass}` : ''}${
        isSelected ? ' fb-drive__item--selected' : ''
      }${dropTarget === key ? ' fb-drive__item--drop' : ''}`,
      'data-key': key,
      draggable: canDrag(entry),
      onClick: (event: MouseEvent) => click(event, entry),
      onDragStart: (event: DragEvent) => dragStart(event, entry),
      role: 'row',
      tabIndex: 0,
      ...dropProps(entry),
    };
  };

  const check = (entry: DriveEntry) => (
    <span
      className="fb-drive__check"
      onClickCapture={(event) => {
        if (!event.shiftKey || !range(itemKey(entry))) return;

        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      role="presentation"
    >
      <Checkbox
        aria-label={`Select ${entry.name}`}
        checked={selected.has(itemKey(entry))}
        onCheckedChange={(checked) => toggle(entry, checked === true)}
      />
    </span>
  );

  if (layout === 'grid') {
    return (
      <div
        aria-label="Files"
        aria-multiselectable
        className="fb-drive__grid-wrap"
        onKeyDown={keyDown}
        onMouseDown={mouseDown}
        role="grid"
        tabIndex={-1}
      >
        {folders.length > 0 ? (
          <div className="fb-drive__section">
            <h2 className="fb-drive__section-title">Folders</h2>
            <div className="fb-drive__folders-grid">
              {folders.map((entry) => {
                const { key, ...props } = row(entry, 'fb-drive__folder-card');

                return (
                  <div key={key} {...props}>
                    <span className="fb-drive__folder-icon">
                      <EntryIcon entry={entry} />
                      {check(entry)}
                    </span>
                    <div className="fb-drive__folder-body">{name(entry)}</div>
                    {entry.starred ? (
                      <StarIcon aria-label="Starred" className="fb-drive__star" />
                    ) : null}
                    <ItemMenu actions={actions(entry)} entry={entry} />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        {rest.length > 0 ? (
          <div className="fb-drive__section">
            {folders.length > 0 ? <h2 className="fb-drive__section-title">Items</h2> : null}
            <div className="fb-drive__grid">
              {rest.map((entry) => {
                const { key, ...props } = row(entry, 'fb-drive__card');

                return (
                  <div key={key} {...props}>
                    <div className="fb-drive__card-preview">
                      <TilePreview entry={entry} />
                      {check(entry)}
                    </div>
                    <div className="fb-drive__card-footer">
                      <EntryIcon entry={entry} />
                      <div className="fb-drive__tile-body">
                        <div className="fb-drive__tile-name">{name(entry)}</div>
                        <TileMeta entry={entry} />
                      </div>
                      {entry.starred ? (
                        <StarIcon aria-label="Starred" className="fb-drive__star" />
                      ) : null}
                      <ItemMenu actions={actions(entry)} entry={entry} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      aria-label="Files"
      aria-multiselectable
      className="fb-drive__list"
      onKeyDown={keyDown}
      onMouseDown={mouseDown}
      role="grid"
      tabIndex={-1}
    >
      <div className="fb-drive__head" role="row">
        <span role="columnheader" className="fb-drive__col-name">
          Name
        </span>
        <span role="columnheader" className="fb-drive__col-meta">
          {dateLabel}
        </span>
        <span role="columnheader" className="fb-drive__col-size">
          {showLocation ? 'Type' : 'Size / Type'}
        </span>
        <span aria-hidden className="fb-drive__col-menu" />
      </div>
      {items.map((entry) => {
        const { key, ...props } = row(entry);

        return (
          <div key={key} {...props}>
            <span role="gridcell" className="fb-drive__col-name">
              {check(entry)}
              <EntryIcon entry={entry} />
              {name(entry)}
              {entry.starred ? <StarIcon aria-label="Starred" className="fb-drive__star" /> : null}
            </span>
            <span role="gridcell" className="fb-drive__col-meta">
              {formatDate(entry.deletedAt ?? entry.updatedAt)}
            </span>
            <span role="gridcell" className="fb-drive__col-size">
              {showLocation || entry.kind !== 'file'
                ? fileKind(entry)
                : typeof entry.filesize === 'number'
                  ? formatBytes(entry.filesize)
                  : ''}
            </span>
            <span role="gridcell" className="fb-drive__col-menu">
              <ItemMenu actions={actions(entry)} entry={entry} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
