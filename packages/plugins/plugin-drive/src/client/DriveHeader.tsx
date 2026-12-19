'use client';

import {
  Breadcrumb,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@frogbotai/ui';
import { DashboardIcon, FilterIcon, ListIcon, PlusSignIcon } from '@frogbotai/ui/icons';

import type { DriveArtifactKindInfo, DriveTypeFilter, DriveView } from '../types.js';
import type { DriveLocation } from './adapter.js';

export const DRIVE_VIEWS: { view: DriveView; label: string }[] = [
  { view: 'all', label: 'All' },
  { view: 'yours', label: 'Yours' },
  { view: 'shared', label: 'Shared with me' },
  { view: 'recent', label: 'Recent' },
  { view: 'starred', label: 'Starred' },
  { view: 'trash', label: 'Trash' },
];

export type DriveCrumb = {
  key: string;
  label: string;
  title?: string;
  onSelect?: () => void;
};

export type DriveHeaderProps = {
  activeType: DriveTypeFilter;
  activeView: DriveView;
  canCreateArtifact: boolean;
  canWrite: boolean;
  creatableKinds: readonly DriveArtifactKindInfo[];
  crumbs: DriveCrumb[];
  inTrash: boolean;
  layout: 'list' | 'grid';
  location: DriveLocation;
  searchPlaceholder: string;
  typeChips: readonly { value: DriveTypeFilter; label: string }[];
  onGo: (next: DriveLocation, options?: { replace?: boolean }) => void;
  onNewArtifact: (kind: DriveArtifactKindInfo) => void;
  onNewFolder: () => void;
  onNewMarkdownFallback: () => void;
  onSearch: (q: string) => void;
  onToggleLayout: () => void;
  onUpload: (folder: boolean) => void;
};

/** Unified top bar, view tabs, type filter chips, search, sort and layout toggle for Drive. */
export function DriveHeader({
  activeType,
  activeView,
  canCreateArtifact,
  canWrite,
  creatableKinds,
  crumbs,
  inTrash,
  layout,
  location,
  onGo,
  onNewArtifact,
  onNewFolder,
  onNewMarkdownFallback,
  onSearch,
  onToggleLayout,
  onUpload,
  searchPlaceholder,
  typeChips,
}: DriveHeaderProps) {
  const filter = (type: DriveTypeFilter) =>
    onGo({ ...location, type: type === 'all' ? undefined : type });

  return (
    <>
      <header className="fb-drive__top">
        <div className="fb-drive__title-row">
          <Breadcrumb className="fb-drive__crumbs" items={crumbs} />
          <SearchInput
            aria-label={searchPlaceholder}
            autoComplete="off"
            className="fb-input fb-drive__search"
            onChange={onSearch}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && location.q) {
                event.preventDefault();
                onSearch('');
              }
            }}
            placeholder={searchPlaceholder}
            value={location.q ?? ''}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="fb-drive__new" disabled={!canWrite}>
                <PlusSignIcon aria-hidden />
                New
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {creatableKinds.length > 0 && canCreateArtifact ? (
                <>
                  {creatableKinds.map((kind) => (
                    <DropdownMenuItem key={kind.slug} onSelect={() => onNewArtifact(kind)}>
                      {`New ${kind.label.toLowerCase()}`}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                </>
              ) : (
                <>
                  <DropdownMenuItem onSelect={onNewMarkdownFallback}>New document</DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onSelect={onNewFolder}>New folder</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onUpload(false)}>Upload files</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onUpload(true)}>Upload folder</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <nav aria-label="Drive views" className="fb-drive__tabs">
          {DRIVE_VIEWS.map(({ label, view: target }) => {
            const current = activeView === target;

            return (
              <button
                aria-current={current ? 'page' : undefined}
                aria-label={label}
                className="fb-drive__tab fb-slide-up-1"
                key={target}
                onClick={() =>
                  onGo({
                    ...(target === 'all' ? {} : { view: target }),
                    ...(location.sort ? { sort: location.sort } : {}),
                  })
                }
                type="button"
              >
                {target === 'shared' ? (
                  <>
                    Shared<span> with me</span>
                  </>
                ) : (
                  label
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <div className="fb-drive__toolbar">
        {!inTrash ? (
          <div aria-label="Filter by type" className="fb-drive__chips" role="group">
            {typeChips.map((chip) => (
              <button
                aria-pressed={activeType === chip.value}
                className="fb-drive__chip fb-slide-up-1"
                key={chip.value}
                onClick={() => filter(chip.value)}
                type="button"
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="fb-drive__tools">
          {!inTrash ? (
            <Select value={activeType} onValueChange={(value) => filter(value as DriveTypeFilter)}>
              <SelectTrigger
                aria-label="Filter by type"
                className="fb-drive__type-select"
                data-filtered={activeType !== 'all'}
              >
                <FilterIcon aria-hidden className="fb-drive__filter-icon" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeChips.map((chip) => (
                  <SelectItem key={chip.value} value={chip.value}>
                    {chip.value === 'all' ? 'All types' : chip.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {activeView !== 'recent' && activeView !== 'starred' ? (
            <Select
              onValueChange={(sort) => onGo({ ...location, sort: sort as DriveLocation['sort'] })}
              value={location.sort ?? 'name'}
            >
              <SelectTrigger aria-label="Sort" className="fb-drive__sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="-name">Name Z–A</SelectItem>
                <SelectItem value="-updatedAt">Newest</SelectItem>
                <SelectItem value="updatedAt">Oldest</SelectItem>
              </SelectContent>
            </Select>
          ) : null}
          <Button
            aria-label={layout === 'list' ? 'Show as grid' : 'Show as list'}
            title={layout === 'list' ? 'Show as grid' : 'Show as list'}
            onClick={onToggleLayout}
            size="icon"
            variant="ghost"
          >
            {layout === 'list' ? <DashboardIcon aria-hidden /> : <ListIcon aria-hidden />}
          </Button>
        </div>
      </div>
    </>
  );
}
