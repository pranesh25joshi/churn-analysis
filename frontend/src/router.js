import { useEffect, useState } from 'react';

/* Two real routes: "/" (the Lab) and "/article" (the field notes).
 * Navigation goes through the History API; browser back/forward and reload
 * keep working because the FastAPI server serves the SPA shell for both. */

const ROUTE_EVENT = 'churnlab:route';

export function normalizePath(pathname) {
  const clean = String(pathname || '/').replace(/\/+$/, '');
  return clean || '/';
}

export function parseLocation(loc = window.location) {
  const path = normalizePath(loc.pathname);
  let hash = loc.hash || '';
  if (hash) {
    try {
      hash = decodeURIComponent(hash);
    } catch {
      /* keep raw hash */
    }
  }
  return {
    path,
    hash,
    search: loc.search || '',
    page: path === '/article' ? 'article' : 'lab',
  };
}

function currentSnapshot(nav = false, smooth = false) {
  return { ...parseLocation(), nav, smooth, key: Date.now() + Math.random() };
}

export function navigate(to, { replace = false, smooth = false, state = null } = {}) {
  let url;
  try {
    url = new URL(to, window.location.href);
  } catch {
    return;
  }
  if (url.origin !== window.location.origin) {
    window.location.href = to;
    return;
  }
  const href = `${url.pathname}${url.search}${url.hash}`;
  try {
    if (replace) window.history.replaceState(state, '', href);
    else window.history.pushState(state, '', href);
  } catch {
    window.location.href = href;
    return;
  }
  window.dispatchEvent(new CustomEvent(ROUTE_EVENT, { detail: currentSnapshot(true, smooth) }));
}

/* Current route. Re-renders on pushState navigation and on popstate. */
export function useRoute() {
  const [loc, setLoc] = useState(() => ({ ...parseLocation(), nav: false, smooth: false, key: 0 }));

  useEffect(() => {
    const onChange = (event) => {
      if (event?.detail?.path) {
        setLoc(event.detail);
      } else {
        setLoc(currentSnapshot(false, false));
      }
    };
    window.addEventListener('popstate', onChange);
    window.addEventListener(ROUTE_EVENT, onChange);
    return () => {
      window.removeEventListener('popstate', onChange);
      window.removeEventListener(ROUTE_EVENT, onChange);
    };
  }, []);

  return loc;
}

/* One document-level listener so every internal <a href="/..."> works like a
 * real multi-page site without full reloads. Modified clicks (new tab etc.)
 * and external links are left to the browser. */
export function useInternalLinks() {
  useEffect(() => {
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target?.closest?.('a[href]');
      if (!anchor) return;
      if (anchor.hasAttribute('download')) return;
      const target = anchor.getAttribute('target');
      if (target && target !== '_self') return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') === false && !href.startsWith('/')) return;
      let url;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname !== '/' && url.pathname !== '/article' && !url.pathname.startsWith('/article/')) return;
      event.preventDefault();
      navigate(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
}
