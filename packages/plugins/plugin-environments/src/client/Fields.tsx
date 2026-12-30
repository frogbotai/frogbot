'use client';

import { Button } from '@frogbotai/ui';
import { DeleteIcon, PlusSignIcon } from '@frogbotai/ui/icons';
import { useState } from 'react';

import type { SavedEnvironmentInput } from '../saved/types.js';

export type Page =
  | 'Default repository'
  | 'Machine'
  | 'Network access'
  | 'Network secrets'
  | 'Scripts'
  | 'Environment variables';

type Props = {
  page: Page;
  value: SavedEnvironmentInput;
  change: (patch: Partial<SavedEnvironmentInput>) => void;
  trustedHosts: string[];
  variables: string;
  onVariables: (v: string) => void;
};

export function toVariables(text: string) {
  const entries = new Map<string, string>();

  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const split = line.indexOf('=');
    const name = line.slice(0, split).trim();
    if (split < 1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw Error('Line ' + (i + 1) + ' must be in NAME=value format.');
    }

    if (entries.has(name)) {
      throw Error(name + ' appears twice. Keep one value.');
    }

    entries.set(name, line.slice(split + 1));
  }

  return Object.fromEntries(entries);
}

function Hosts({
  value,
  onChange,
  label,
}: {
  value: string[];
  onChange: (names: string[]) => void;
  label: string;
}) {
  return (
    <label>
      {label}
      <textarea
        rows={3}
        spellCheck={false}
        autoCapitalize="none"
        placeholder="api.example.com"
        defaultValue={value.join('\n')}
        onChange={(e) => onChange(e.target.value.split(/[\s,]+/).filter(Boolean))}
      />
    </label>
  );
}

export function Fields({ page, value: r, change, trustedHosts, variables, onVariables }: Props) {
  const [ids, setIds] = useState(() => r.secrets.map((_, i) => i));
  const [next, setNext] = useState(r.secrets.length);
  const [saved] = useState(() => r.secrets.map((s) => s.value === undefined));
  if (page === 'Environment variables') {
    return (
      <>
        <p>
          One name and value per line. These are visible to the agent and stored with its machine.
          Use Network secrets for tokens.
        </p>
        <label>
          Variables
          <textarea
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            rows={10}
            placeholder={'NODE_ENV=development\nFEATURE_SEARCH=true'}
            value={variables}
            onChange={(e) => onVariables(e.target.value)}
          />
        </label>
        <p>Values are literal. Leave off shell quotes. Lines beginning with # are ignored.</p>
      </>
    );
  }

  if (page === 'Default repository') {
    return (
      <>
        <p>You can add, replace or remove repositories when you start a new workspace.</p>
        <label>
          Starting files
          <select
            value={r.source}
            onChange={(e) => change({ source: e.target.value as SavedEnvironmentInput['source'] })}
          >
            <option value="blank">Empty workspace</option>
            <option value="repo">Git repository</option>
          </select>
        </label>
        {r.source === 'blank' ? (
          <p>Start with the files included in the machine image.</p>
        ) : (
          <>
            <label>
              Repository URL
              <input
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://github.com/team/app.git"
                value={r.repo}
                onChange={(e) => change({ repo: e.target.value })}
              />
            </label>
            <label>
              Branch
              <input
                placeholder="Repository default"
                spellCheck={false}
                value={r.branch}
                onChange={(e) => change({ branch: e.target.value })}
              />
            </label>
            <p>
              Use an HTTPS address without credentials. For a private repo, add a network secret for
              its host. The machine image must include Git.
            </p>
          </>
        )}
      </>
    );
  }

  if (page === 'Machine') {
    return (
      <>
        <p>Each new chat starts its own machine with these settings.</p>
        <label>
          Container image
          <input
            autoComplete="off"
            value={r.image}
            placeholder="node:22"
            onChange={(e) => change({ image: e.target.value })}
          />
        </label>
        <div className="fb-environments__sizes">
          {(
            [
              ['cpus', 'CPUs'],
              ['memoryMb', 'Memory (MB)'],
              ['diskGb', 'Disk (GB)'],
            ] as const
          ).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                type="number"
                value={r[field] || ''}
                min={1}
                required
                onChange={(e) => change({ [field]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        <p>Choose an image with the tools your project needs, such as Git and ripgrep.</p>
      </>
    );
  }

  if (page === 'Network access') {
    return (
      <>
        <p>Setup runs first. Limited access includes package registries and Git hosts.</p>
        <label>
          Setup access
          <select
            value={r.setupNetwork}
            onChange={(e) =>
              change({ setupNetwork: e.target.value as SavedEnvironmentInput['setupNetwork'] })
            }
          >
            <option value="open">Open internet</option>
            <option value="limited">Limited access</option>
            <option value="custom">Only selected hosts</option>
            <option value="none" disabled={r.source === 'repo'}>
              No network access
            </option>
          </select>
        </label>
        {r.setupNetwork === 'custom' && (
          <Hosts
            label="Allowed setup hosts"
            value={r.setupHosts ?? []}
            onChange={(setupHosts) => change({ setupHosts })}
          />
        )}
        {r.source === 'repo' && r.setupNetwork === 'none' && (
          <p role="alert">Allow network access during setup to clone your repository.</p>
        )}
        <label>
          Agent access
          <select
            value={r.network}
            onChange={(e) =>
              change({ network: e.target.value as SavedEnvironmentInput['network'] })
            }
          >
            <option value="limited">Limited access</option>
            <option value="custom">Only selected hosts</option>
            <option value="none" disabled={r.secrets.length > 0}>
              No network access
            </option>
            <option value="open">Open internet</option>
          </select>
        </label>
        {r.secrets.length > 0 && r.network === 'none' && (
          <p role="alert">Allow network access for secret hosts or remove the secrets.</p>
        )}
        {r.network === 'custom' && (
          <Hosts label="Allowed hosts" value={r.hosts} onChange={(hosts) => change({ hosts })} />
        )}
        {(r.network === 'limited' || r.setupNetwork === 'limited') && (
          <details className="fb-environments__hosts">
            <summary>{trustedHosts.length} hosts in limited access</summary>
            <ul>
              {trustedHosts.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </details>
        )}
        {r.secrets.length > 0 && (
          <p>
            Secret hosts also have access.{' '}
            {Array.from(new Set(r.secrets.flatMap((s) => s.hosts))).join(', ')}
          </p>
        )}
      </>
    );
  }

  if (page === 'Scripts') {
    return (
      <>
        <p>
          {r.source === 'repo' && 'The repository is cloned before setup. '}
          Commands run in /workspace. Save files you want to keep there.
        </p>
        <label>
          Setup script · once per machine
          <textarea
            spellCheck={false}
            rows={6}
            placeholder="npm install"
            value={r.setup}
            onChange={(e) => change({ setup: e.target.value })}
          />
        </label>
        <label>
          Start script · each cold start
          <textarea
            spellCheck={false}
            rows={3}
            placeholder="npm run dev"
            value={r.start}
            onChange={(e) => change({ start: e.target.value })}
          />
        </label>
        <p>The start script runs in the background when the machine boots.</p>
      </>
    );
  }

  const edit = (i: number, patch: Partial<SavedEnvironmentInput['secrets'][number]>) =>
    change({
      secrets: r.secrets.map((s, j) => (i === j ? { ...s, ...patch } : s)),
    });

  return (
    <>
      <p>
        FrogBot substitutes a token only on requests to the listed hosts. The agent can use it
        there. Saved values are never shown again.
      </p>
      {r.secrets.map((s, i) => (
        <fieldset className="fb-environments__secret" key={ids[i]}>
          <div className="fb-environments__row">
            <strong>Token {i + 1}</strong>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={'Remove secret ' + (i + 1)}
              onClick={() => {
                setIds((keys) => keys.filter((_, j) => j !== i));
                change({ secrets: r.secrets.filter((_, j) => j !== i) });
              }}
            >
              <DeleteIcon size={16} />
            </Button>
          </div>
          <label>
            Variable name
            <input
              spellCheck={false}
              autoComplete="off"
              value={s.name}
              onChange={(e) => edit(i, { name: e.target.value })}
              placeholder="GITHUB_TOKEN"
            />
          </label>
          <label>
            {saved[ids[i]] ? 'Replace token' : 'Token'}
            <input
              type="password"
              autoComplete="new-password"
              value={s.value ?? ''}
              placeholder={saved[ids[i]] ? 'Saved · leave blank to keep' : 'Paste a token'}
              onChange={(e) =>
                edit(i, {
                  value: e.target.value || (saved[ids[i]] ? undefined : ''),
                })
              }
            />
          </label>
          <Hosts label="Allowed hosts" value={s.hosts} onChange={(hosts) => edit(i, { hosts })} />
        </fieldset>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => {
          setIds((keys) => [...keys, next]);
          setNext(next + 1);

          change({
            secrets: [...r.secrets, { name: '', value: '', hosts: [] }],
          });
        }}
      >
        <PlusSignIcon size={16} />
        Add secret
      </Button>
      <p>
        Re-enter a token if its name or hosts change. Replacing a token updates machines at their
        next start. Removing it prevents those machines from restarting. Revoke it at the provider
        to cut off running machines.
      </p>
    </>
  );
}
