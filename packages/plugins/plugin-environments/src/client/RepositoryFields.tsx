'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@frogbotai/ui';
import { BranchIcon, ChevronDownIcon, PlusSignIcon, XIcon } from '@frogbotai/ui/icons';
import { useLayoutEffect, useRef } from 'react';

import { resolveRepositories } from '../repositories.js';
import type { Repository } from '../types.js';

export function validateRepositories(repositories: Repository[]) {
  const values = repositories.map(({ url, branch, directory }) => ({
    url: url.trim(),
    ...(branch?.trim() && { branch: branch.trim() }),
    ...(directory?.trim() && { directory: directory.trim() }),
  }));

  resolveRepositories(values);

  return values;
}

export function repositoryFolder(url: URL | null) {
  return url?.pathname
    .replace(/\/+$/, '')
    .split('/')
    .pop()
    ?.replace(/\.git$/i, '');
}

function checkoutKey({ url, branch, directory }: Repository) {
  const parsed = URL.parse(url);
  const folder = directory?.trim() || repositoryFolder(parsed);

  return JSON.stringify([
    parsed?.href.replace(/\/+$/, ''),
    branch?.trim() || '',
    folder?.toLowerCase(),
  ]);
}

type Props = {
  repositories: Repository[];
  recent?: Repository[];
  onChange: (next: Repository[]) => void;
};

export function RepositoryFields({ repositories, recent = [], onChange }: Props) {
  const group = useRef<HTMLDivElement>(null);
  const focus = useRef<number | null>(null);
  const selected = new Set(repositories.map(checkoutKey));
  const choices = recent.filter((item) => !selected.has(checkoutKey(item)));

  useLayoutEffect(() => {
    if (focus.current === null) return;

    const input =
      group.current?.querySelectorAll<HTMLInputElement>('input[type="url"]')[focus.current];

    const target = input ?? group.current?.querySelector<HTMLButtonElement>('.fb-workspace__add');

    target?.focus();
    focus.current = null;
  }, [repositories.length]);

  function append(repo: Repository) {
    focus.current = repositories.length;
    onChange([...repositories, repo]);
  }

  return (
    <div className="fb-workspace__repositories" ref={group}>
      <div className="fb-workspace__header">
        <h3>Repositories</h3>
        {choices.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" variant="ghost">
                Recent <ChevronDownIcon size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="fb-workspace__recent">
              {choices.map((repo, i) => (
                <DropdownMenuItem key={i} onSelect={() => append(repo)}>
                  <BranchIcon size={15} />
                  <span>
                    {repo.url.replace(/^https:\/\//i, '').replace(/\.git$/, '')}
                    {repo.branch && ' · ' + repo.branch}
                    {repo.directory && ' → ' + repo.directory}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          className="fb-workspace__add"
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => append({ url: '' })}
          aria-label="Add repository"
        >
          <PlusSignIcon size={15} /> Add
        </Button>
      </div>

      {repositories.length === 0 && <p>Leave this empty to start with a blank workspace.</p>}
      {repositories.map((repo, i) => {
        function update(patch: Partial<Repository>) {
          onChange(repositories.map((row, index) => (i === index ? { ...row, ...patch } : row)));
        }

        return (
          <fieldset
            className="fb-workspace__repository"
            key={i}
            aria-label={'Repository ' + (i + 1)}
          >
            <div className="fb-workspace__url">
              <label>
                Repository URL
                <input
                  type="url"
                  placeholder="https://gitlab.com/team/project.git"
                  autoComplete="off"
                  spellCheck={false}
                  value={repo.url}
                  onChange={(e) => update({ url: e.target.value })}
                />
              </label>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                title="Remove repository"
                aria-label={'Remove repository ' + (i + 1)}
                onClick={() => {
                  focus.current = Math.min(i, repositories.length - 2);
                  onChange(repositories.filter((_, index) => index !== i));
                }}
              >
                <XIcon size={16} />
              </Button>
            </div>
            <label>
              Branch
              <input
                placeholder="Default branch"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                value={repo.branch ?? ''}
                onChange={(e) => update({ branch: e.target.value })}
              />
            </label>
            <label>
              Folder
              <input
                placeholder={repositoryFolder(URL.parse(repo.url)) || 'Repository name'}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                value={repo.directory ?? ''}
                onChange={(e) => update({ directory: e.target.value })}
              />
            </label>
          </fieldset>
        );
      })}
    </div>
  );
}
