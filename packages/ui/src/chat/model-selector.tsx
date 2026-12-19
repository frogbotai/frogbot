'use client';

import { type KeyboardEvent, memo, useCallback, useId, useMemo, useRef, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '../components/popover.js';
import { SearchInput } from '../components/search-input.js';
import { Slider } from '../components/slider.js';
import { Tooltip } from '../components/tooltip.js';
import { useControlledState } from '../hooks/use-controlled-state.js';
import CheckIcon from '../icons/icons/CheckIcon.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import ChevronLeftIcon from '../icons/icons/ChevronLeftIcon.js';
import ChevronRightIcon from '../icons/icons/ChevronRightIcon.js';
import { compactModelSearch, matchesModelSearch, normalizeModelSearch } from './model-search.js';
import { ProviderLogo } from './provider-logo.js';
import { providers } from './providers.js';
import { useTriggerTooltip } from './use-trigger-tooltip.js';

export type ModelSelectorReasoning = {
  key: string;
  label: string;
};

export type ModelSelectorModel = {
  id: string;
  name: string;
  provider?: string;
  providerName?: string;
  reasoning?: readonly ModelSelectorReasoning[];
};

/** A line shown with one provider's models, such as "Using ChatGPT plan" and a link. */
export type ModelSelectorNotice = {
  text: string;
  link?: { label: string; url: string };
};

export type ModelSelectorProps = {
  models?: readonly ModelSelectorModel[];
  /** Notices by provider, shown with that provider's models. */
  notices?: Partial<Record<string, ModelSelectorNotice>>;
  selectedModelId: string;
  selectedReasoning?: string;
  onModelChange: (id: string) => void;
  onReasoningChange: (key: string | undefined) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

type ModelSelectorView = 'controls' | 'list';

const focusOnMount = (node: HTMLElement | null) => {
  node?.focus();
};

function groupLabel(models: readonly ModelSelectorModel[], provider: string | undefined) {
  if (provider === undefined) return 'Other';

  const first = models.find((model) => model.provider === provider);

  if (first?.providerName) return first.providerName;

  return Object.hasOwn(providers, provider) ? providers[provider].name : provider;
}

export const ModelSelector = memo(function ModelSelector({
  models,
  notices,
  selectedModelId,
  selectedReasoning,
  onModelChange,
  onReasoningChange,
  open: openProp,
  onOpenChange,
}: ModelSelectorProps) {
  const [open, setOpen] = useControlledState({
    defaultValue: false,
    onChange: onOpenChange,
    value: openProp,
  });

  const [view, setView] = useState<ModelSelectorView>('controls');
  const [query, setQuery] = useState('');
  const [shownOpen, setShownOpen] = useState(false);
  const tip = useTriggerTooltip(open);

  if (open !== shownOpen) {
    setShownOpen(open);

    if (open) {
      setQuery('');
      setView('list');
    }
  }

  if (!models?.length) return null;

  const selected = models.find(({ id }) => id === selectedModelId);
  const name = selected?.name ?? selectedModelId;
  const reasoning = selected?.reasoning ?? [];
  const stops = ['Default', ...reasoning.map(({ label }) => label)];
  const level = reasoning.findIndex(({ key }) => key === selectedReasoning) + 1;
  const hasReasoning = reasoning.length > 0;

  const showView = (next: ModelSelectorView) => {
    setQuery('');
    setView(next);
  };

  const chooseModel = (id: string) => {
    if (id !== selectedModelId) onModelChange(id);

    const chosen = models.find((model) => model.id === id);

    if (chosen?.reasoning?.length) {
      showView('controls');

      return;
    }

    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setShownOpen(next);

        if (next) showView(hasReasoning ? 'controls' : 'list');
      }}
    >
      <PopoverTrigger asChild>
        <Tooltip label="Select effort" disabled={!hasReasoning} {...tip.tooltip}>
          <button type="button" className="fb-model-selector__trigger fb-slide-none">
            <span className="fb-model-selector__name">{name}</span>
            {hasReasoning ? (
              <>
                {' '}
                <span className="fb-model-selector__level">{stops[level]}</span>
              </>
            ) : null}
            <ChevronDownIcon className="fb-model-selector__chevron" aria-hidden="true" />
          </button>
        </Tooltip>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="top"
        className="fb-model-selector__content"
        onCloseAutoFocus={tip.onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (!query) return;

          event.preventDefault();
          setQuery('');
        }}
      >
        {view === 'controls' ? (
          <ModelSelectorControls
            name={name}
            stops={stops}
            level={level}
            onOpenList={() => showView('list')}
            onLevelChange={(index) =>
              onReasoningChange(index === 0 ? undefined : reasoning[index - 1].key)
            }
          />
        ) : (
          <ModelSelectorList
            models={models}
            notices={notices}
            selectedModelId={selectedModelId}
            query={query}
            onQueryChange={setQuery}
            onBack={hasReasoning ? () => showView('controls') : undefined}
            onChoose={chooseModel}
          />
        )}
      </PopoverContent>
    </Popover>
  );
});

function ModelSelectorControls({
  name,
  stops,
  level,
  onOpenList,
  onLevelChange,
}: {
  name: string;
  stops: readonly string[];
  level: number;
  onOpenList: () => void;
  onLevelChange: (index: number) => void;
}) {
  return (
    <>
      <button
        ref={focusOnMount}
        type="button"
        className="fb-model-selector__model fb-slide-right-1"
        aria-label={`${name}, change model`}
        onClick={onOpenList}
      >
        <span className="fb-model-selector__model-name">{name}</span>
        <ChevronRightIcon className="fb-model-selector__icon" />
      </button>
      {stops.length > 1 ? (
        <div className="fb-model-selector__reasoning">
          <Slider
            aria-label="Reasoning"
            stops={stops}
            value={level}
            onValueChange={onLevelChange}
          />
        </div>
      ) : null}
    </>
  );
}

function ModelSelectorNoticeLine({ notice }: { notice: ModelSelectorNotice | undefined }) {
  if (!notice) return null;

  return (
    <p className="fb-model-selector__notice">
      <span>{notice.text}</span>
      {notice.link ? (
        <a
          className="fb-model-selector__notice-link"
          href={notice.link.url}
          target="_blank"
          rel="noreferrer"
        >
          {notice.link.label}
        </a>
      ) : null}
    </p>
  );
}

function ModelSelectorList({
  models,
  notices,
  selectedModelId,
  query,
  onQueryChange,
  onBack,
  onChoose,
}: {
  models: readonly ModelSelectorModel[];
  notices?: Partial<Record<string, ModelSelectorNotice>>;
  selectedModelId: string;
  query: string;
  onQueryChange: (query: string) => void;
  onBack?: () => void;
  onChoose: (id: string) => void;
}) {
  const groupId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const hasFocused = useRef(false);

  const hasSelection = models.some(({ id }) => id === selectedModelId);

  const focusInitialOption = useCallback((node: HTMLElement | null) => {
    if (!node || hasFocused.current) return;

    hasFocused.current = true;
    node.focus();
  }, []);

  const searchRef = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;

      if (!hasSelection) focusInitialOption(node);
    },
    [hasSelection, focusInitialOption],
  );

  const labels = useMemo(
    () =>
      new Map(
        [...new Set(models.map(({ provider }) => provider))].map((provider) => [
          provider,
          groupLabel(models, provider),
        ]),
      ),
    [models],
  );

  const searchableModels = useMemo(
    () =>
      models.map((model) => ({
        model,
        values: [model.name, model.id, model.provider ?? '', labels.get(model.provider) ?? ''].map(
          (value) => ({
            normalized: normalizeModelSearch(value),
            compact: compactModelSearch(value),
          }),
        ),
      })),
    [models, labels],
  );

  const nameCounts = useMemo(
    () =>
      models.reduce(
        (result, { name }) => result.set(name, (result.get(name) ?? 0) + 1),
        new Map<string, number>(),
      ),
    [models],
  );

  const filteredModels = searchableModels
    .filter(({ values }) => matchesModelSearch(query, values))
    .map(({ model }) => model);

  const groups = filteredModels.reduce<Map<string | undefined, ModelSelectorModel[]>>(
    (result, model) => result.set(model.provider, [...(result.get(model.provider) ?? []), model]),
    new Map(),
  );

  const hasGroups = new Set(models.map(({ provider }) => provider)).size > 1;
  const count = filteredModels.length;
  const status = count ? `${count} ${count === 1 ? 'model' : 'models'}` : 'No models found';

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const input = inputRef.current;

    if (!input || event.nativeEvent.isComposing || event.key === 'Process') return;

    const options = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('.fb-model-selector__option') ?? []),
    ];

    if (event.target === input) {
      if (event.key === 'ArrowDown' && options.length) {
        event.preventDefault();
        options[0].focus();
      }

      if (event.key === 'Enter' && count) {
        event.preventDefault();
        onChoose(filteredModels[0].id);
      }

      return;
    }

    const index = options.indexOf(event.target as HTMLButtonElement);

    if (index !== -1 && event.key === 'ArrowDown') {
      event.preventDefault();
      options[index + 1]?.focus();

      return;
    }

    if (index !== -1 && event.key === 'ArrowUp') {
      event.preventDefault();
      (options[index - 1] ?? input).focus();

      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const printable = [...event.key].length === 1 && event.key !== ' ';

    if (!printable && event.key !== 'Backspace') return;

    event.preventDefault();
    input.focus();
    onQueryChange(printable ? query + event.key : [...query].slice(0, -1).join(''));
  };

  const renderOption = (model: ModelSelectorModel) => {
    const current = model.id === selectedModelId;
    const duplicate = (nameCounts.get(model.name) ?? 0) > 1;

    return (
      <button
        key={model.id}
        ref={current ? focusInitialOption : undefined}
        type="button"
        className="fb-model-selector__option fb-slide-right-1"
        title={model.id}
        aria-current={current || undefined}
        onClick={() => onChoose(model.id)}
      >
        <ProviderLogo provider={model.provider} />
        <span className="fb-model-selector__option-label">
          <span className="fb-model-selector__option-name">{model.name}</span>
          {duplicate ? <span className="fb-model-selector__option-id">{model.id}</span> : null}
        </span>
        {current ? <CheckIcon className="fb-model-selector__check" strokeWidth={4} /> : null}
      </button>
    );
  };

  return (
    <div className="fb-model-selector__list-view" onKeyDown={handleKeyDown}>
      {onBack ? (
        <button type="button" className="fb-model-selector__back fb-slide-left-1" onClick={onBack}>
          <ChevronLeftIcon className="fb-model-selector__icon" />
          <span>Back</span>
        </button>
      ) : null}
      <SearchInput
        ref={searchRef}
        aria-label="Search models"
        placeholder="Search models"
        autoComplete="off"
        spellCheck={false}
        className="fb-model-selector__search"
        value={query}
        onChange={onQueryChange}
      />
      <div ref={listRef} className="fb-model-selector__list">
        {hasGroups
          ? [...groups].map(([provider, providerModels], index) => (
              <div
                key={provider ?? ''}
                role="group"
                aria-labelledby={`${groupId}-${index}`}
                className="fb-model-selector__group"
              >
                <span id={`${groupId}-${index}`} className="fb-model-selector__group-label">
                  {labels.get(provider)}
                </span>
                <ModelSelectorNoticeLine notice={provider ? notices?.[provider] : undefined} />
                {providerModels.map(renderOption)}
              </div>
            ))
          : [
              <ModelSelectorNoticeLine
                key="notice"
                notice={models[0]?.provider ? notices?.[models[0].provider] : undefined}
              />,
              ...filteredModels.map(renderOption),
            ]}
        {count ? null : <div className="fb-model-selector__empty">No models found</div>}
      </div>
      <div role="status" aria-live="polite" className="fb-model-selector__status">
        {status}
      </div>
    </div>
  );
}
