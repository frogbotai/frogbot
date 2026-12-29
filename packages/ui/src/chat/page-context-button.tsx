'use client';

import { useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '../components/popover.js';
import { Tooltip } from '../components/tooltip.js';
import BookOpenIcon from '../icons/icons/BookOpenIcon.js';
import CheckIcon from '../icons/icons/CheckIcon.js';
import PlusSignIcon from '../icons/icons/PlusSignIcon.js';
import XIcon from '../icons/icons/XIcon.js';
import { useTriggerTooltip } from './use-trigger-tooltip.js';

export interface PageContextTab {
  active: boolean;
  id: number;
  title: string;
  url: string;
}

export interface PageContextButtonProps {
  addPageContext: (tabId: number) => Promise<void>;
  getOpenTabs: () => Promise<{ success: boolean; tabs?: PageContextTab[] }>;
  isLoading: boolean;
  removePageContext: (tabId: number) => void;
  selectedTabIds: Set<number>;
}

export function PageContextButton({
  addPageContext,
  getOpenTabs,
  isLoading,
  removePageContext,
  selectedTabIds,
}: PageContextButtonProps) {
  const [open, setOpen] = useState(false);
  const [tabs, setTabs] = useState<PageContextTab[]>([]);
  const tip = useTriggerTooltip(open);

  const changeOpen = async (next: boolean) => {
    if (!next) {
      setOpen(false);

      return;
    }

    const result = await getOpenTabs();

    if (!result.success || !result.tabs) return;

    setTabs(result.tabs);
    setOpen(true);
  };

  const toggleTab = (tabId: number) => {
    if (selectedTabIds.has(tabId)) removePageContext(tabId);
    else void addPageContext(tabId);
  };

  return (
    <div className="fb-page-context-button">
      <Popover open={open} onOpenChange={(next) => void changeOpen(next)}>
        <PopoverTrigger asChild>
          <Tooltip label="Add tab context" {...tip.tooltip}>
            <button
              type="button"
              aria-label="Add tab context"
              className="fb-page-context-button__trigger fb-slide-up-1"
              disabled={isLoading}
            >
              <BookOpenIcon className="fb-page-context-button__trigger-icon" />
            </button>
          </Tooltip>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={10}
          className="fb-page-context-button__menu"
          onCloseAutoFocus={tip.onCloseAutoFocus}
        >
          <div className="fb-page-context-button__header">
            <h3 className="fb-page-context-button__title">Add tabs</h3>
            <button
              type="button"
              aria-label="Close tab menu"
              onClick={() => setOpen(false)}
              className="fb-page-context-button__close fb-slide-up-1"
            >
              <XIcon className="fb-page-context-button__close-icon" />
            </button>
          </div>
          <div className="fb-page-context-button__tabs">
            {tabs.map((tab) => {
              const faviconUrl = tab.url
                ? `https://www.google.com/s2/favicons?domain=${new URL(tab.url).hostname}&sz=32`
                : null;

              return (
                <div
                  key={tab.id}
                  aria-checked={selectedTabIds.has(tab.id)}
                  onClick={() => toggleTab(tab.id)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    toggleTab(tab.id);
                  }}
                  role="checkbox"
                  tabIndex={0}
                  className="fb-page-context-button__tab fb-slide-right-1"
                >
                  {faviconUrl ? (
                    <img src={faviconUrl} alt="" className="fb-page-context-button__favicon" />
                  ) : (
                    <div className="fb-page-context-button__favicon-placeholder" />
                  )}
                  <p className="fb-page-context-button__tab-title">{tab.title}</p>
                  <div
                    className={`fb-page-context-button__selection${selectedTabIds.has(tab.id) ? ' fb-page-context-button__selection--selected' : ''}`}
                  >
                    {selectedTabIds.has(tab.id) ? (
                      <CheckIcon size={10} className="fb-page-context-button__check" />
                    ) : (
                      <PlusSignIcon size={16} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
