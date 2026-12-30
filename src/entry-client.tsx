import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App';
import {
  NotFoundPage,
  PricingPage,
  PrivacyPage,
  SecurityPage,
  TermsPage,
} from './components/PublicPages';
import { normalizeRoutePath } from './lib/routes';
import './index.css';

const container = document.getElementById('root')!;
// Normalize a trailing /index.html (static hosts / old links) to the route root.
const rawPath = window.location.pathname.replace(/\/index\.html?$/i, '') || '/';
const path = normalizeRoutePath(rawPath);
const query = new URLSearchParams(window.location.search);

const rootOptions = {
  onUncaughtError: (error: unknown) => console.error('[tg-uncaught-error]', error),
  onCaughtError: (error: unknown) => console.error('[tg-caught-error]', error),
  onRecoverableError: (error: unknown) => console.warn('[tg-recoverable-error]', error),
};

/**
 * Query params that force the client into the authenticated workspace shell
 * even when the path is `/`. The server renders the public landing page for
 * `/`, so hydrating a workspace tree would mismatch; use a clean client render
 * for those entry URLs.
 */
function forcesWorkspaceShell(): boolean {
  return (
    query.get('autostart') === '1' ||
    Boolean(query.get('billing')) ||
    Boolean(query.get('invite')) ||
    Boolean(query.get('inviteToken'))
  );
}

function mount(): void {
  const isWorkspaceRoute = path === '/app' || path.startsWith('/app/');

  if (path === '/pricing') {
    hydrateRoot(container, <PricingPage />, rootOptions);
    return;
  }
  if (path === '/security') {
    hydrateRoot(container, <SecurityPage />, rootOptions);
    return;
  }
  if (path === '/privacy') {
    hydrateRoot(container, <PrivacyPage />, rootOptions);
    return;
  }
  if (path === '/terms') {
    hydrateRoot(container, <TermsPage />, rootOptions);
    return;
  }
  if (path === '/' && !forcesWorkspaceShell()) {
    hydrateRoot(container, <App initialPath={path} />, rootOptions);
    return;
  }
  if (isWorkspaceRoute || path === '/') {
    // Workspace state is user/device specific (session, local prefs, billing
    // return, invite acceptance), so the server shell is replaced by a clean
    // client render rather than hydrated.
    createRoot(container, rootOptions).render(<App initialPath={path} />);
    return;
  }
  hydrateRoot(container, <NotFoundPage path={path} />, rootOptions);
}

mount();
