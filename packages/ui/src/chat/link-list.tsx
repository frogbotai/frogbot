'use client';

import { useState } from 'react';

import LinkSquareIcon from '../icons/icons/LinkSquareIcon.js';
import { useChatProvider } from './provider.js';

/** One link row: the page, its title, an optional snippet and the icon its tool result carries. */
export type LinkListItem = {
  url: string;
  title?: string;
  snippet?: string;
  /** The site's icon from the tool result, tried before `ChatProvider`'s `faviconUrl`. Only `https` URLs load. */
  favicon?: string;
};

export type LinkListProps = {
  items: readonly LinkListItem[];
  className?: string;
};

function linkHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}

function httpsUrl(url: string | undefined) {
  try {
    return url && new URL(url).protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

function Favicon({ favicon, host, url }: { favicon?: string; host: string; url: string }) {
  const faviconUrl = useChatProvider()?.faviconUrl;
  const [failed, setFailed] = useState<readonly string[]>([]);
  const src = [httpsUrl(favicon), faviconUrl?.(url)].find(
    (source) => source !== undefined && !failed.includes(source),
  );

  if (!src) {
    return (
      <span className="fb-link-list__initial" aria-hidden>
        {host.charAt(0).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      className="fb-link-list__favicon"
      src={src}
      alt=""
      onError={() => setFailed([...failed, src])}
    />
  );
}

/** Rows of links, each opening in a new tab, with the result's icon, then `faviconUrl`'s, then the site's initial. */
export function LinkList({ className, items }: LinkListProps) {
  return (
    <ul className={`fb-link-list${className ? ` ${className}` : ''}`}>
      {items.map((item, index) => {
        const host = linkHost(item.url) ?? item.url;

        return (
          <li key={`${item.url}-${index}`} className="fb-link-list__item">
            <a className="fb-link-list__link" href={item.url} target="_blank" rel="noreferrer">
              <Favicon favicon={item.favicon} host={host} url={item.url} />
              <span className="fb-link-list__text">
                <span className="fb-link-list__line">
                  {item.title && <span className="fb-link-list__title">{item.title}</span>}
                  <span className="fb-link-list__host">{host}</span>
                  <LinkSquareIcon className="fb-link-list__open" aria-hidden />
                </span>
                {item.snippet && <span className="fb-link-list__snippet">{item.snippet}</span>}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
