import { useEffect, useLayoutEffect } from 'react';
import { LabProvider, useLab } from './state.jsx';
import { useInternalLinks, useRoute } from './router.js';
import { BootScreen, SiteFooter, SiteHeader } from './components/chrome.jsx';
import { ToastHost } from './components/interactive.jsx';
import LabPage from './pages/LabPage.jsx';
import ArticlePage from './pages/ArticlePage.jsx';
import { cx } from './lib/format.js';

/* ---------------------------------------------------------------------------
 * Scroll manager: owns scroll on route changes.
 *  - no hash  -> jump to the top of the new page
 *  - hash     -> align the target under the sticky header, and keep it pinned
 *                while lazily-loaded results change page height (until the
 *                reader takes over with wheel / touch / keys / pointer).
 * ------------------------------------------------------------------------- */
/* editorial.css opts into smooth scrolling for in-page anchors; route-level
 * jumps and hash pinning must be instant. Prefer the explicit 'instant'
 * behaviour and fall back to overriding the computed behaviour for browsers
 * that reject it. */
let instantSupported = null;

function canScrollInstant() {
  if (instantSupported !== null) return instantSupported;
  try {
    window.scrollTo({ top: window.scrollY, left: window.scrollX, behavior: 'instant' });
    instantSupported = true;
  } catch {
    instantSupported = false;
  }
  return instantSupported;
}

function withAutoBehavior(run) {
  const root = document.documentElement;
  const prev = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  try {
    run();
  } finally {
    window.setTimeout(() => {
      root.style.scrollBehavior = prev;
    }, 80);
  }
}

function jumpToTop() {
  if (canScrollInstant()) {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } else {
    withAutoBehavior(() => window.scrollTo(0, 0));
  }
}

function jumpToElement(el) {
  if (canScrollInstant()) {
    el.scrollIntoView({ block: 'start', behavior: 'instant' });
  } else {
    withAutoBehavior(() => el.scrollIntoView({ block: 'start' }));
  }
}

function ScrollManager({ location }) {
  // Layout effect: align before the browser paints the new route, so a route
  // change never flashes a frame at the previous page's scroll offset.
  useLayoutEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const hash = location.hash || '';
    if (!hash) {
      jumpToTop();
      return undefined;
    }

    const id = hash.replace(/^#/, '');
    if (!id) return undefined;

    let released = false;
    let raf = 0;
    let tries = 0;
    let ro = null;
    let roTimer = 0;
    let stopTimer = 0;

    const align = () => {
      if (released) return false;
      const el = document.getElementById(id);
      if (!el) return false;
      jumpToElement(el);
      return true;
    };

    const tryScroll = () => {
      raf = 0;
      if (released) return;
      if (align()) return;
      tries += 1;
      if (tries < 40) raf = requestAnimationFrame(tryScroll);
    };

    const release = () => {
      if (released) return;
      released = true;
      if (ro) ro.disconnect();
      window.clearTimeout(roTimer);
      window.clearTimeout(stopTimer);
      window.removeEventListener('wheel', release);
      window.removeEventListener('touchmove', release);
      window.removeEventListener('pointerdown', release);
      window.removeEventListener('keydown', release);
    };

    // Try immediately (still inside the commit) and keep retrying per frame
    // until the target exists.
    tryScroll();

    // While content streams in (evaluations, model races), keep the target put.
    roTimer = window.setTimeout(() => {
      if (released || typeof ResizeObserver === 'undefined') return;
      ro = new ResizeObserver(() => {
        if (released) return;
        align();
      });
      ro.observe(document.body);
    }, 60);

    // For an explicit smooth navigation (e.g. active nav link) finish with glide
    // if the browser supports it and motion is allowed; instant otherwise.
    if (location.smooth && !reduce) {
      stopTimer = window.setTimeout(() => {
        if (released) return;
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 0);
    }

    window.addEventListener('wheel', release, { passive: true });
    window.addEventListener('touchmove', release, { passive: true });
    window.addEventListener('pointerdown', release, { passive: true });
    window.addEventListener('keydown', release);
    stopTimer = window.setTimeout(release, 12000);

    return () => {
      window.clearTimeout(stopTimer);
      cancelAnimationFrame(raf);
      release();
    };
  }, [location.key, location.hash, location.smooth]);

  return null;
}

function Shell() {
  const { meta, metaError, loadMeta } = useLab();
  const location = useRoute();
  useInternalLinks();

  useEffect(() => {
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    document.title =
      location.page === 'article'
        ? 'Field Notes · Churn Lab — what I tried on two churn CSVs'
        : 'Churn Lab · Interactive churn tests & field notes';
  }, [location.page]);

  if (!meta) return <BootScreen error={metaError} onRetry={loadMeta} />;

  return (
    <div className={cx('site-shell', `is-${location.page}`)}>
      <a className="site-skip mono" href="#site-main">
        Skip to content
      </a>
      <SiteHeader page={location.page} />
      <main className="site-main" id="site-main">
        {location.page === 'article' ? (
          <ArticlePage location={location} />
        ) : (
          <LabPage location={location} />
        )}
      </main>
      <SiteFooter page={location.page} />
      <ScrollManager location={location} />
      <ToastHost />
    </div>
  );
}

export default function App() {
  return (
    <LabProvider>
      <Shell />
    </LabProvider>
  );
}
