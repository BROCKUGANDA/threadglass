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
const path = normalizeRoutePath(window.location.pathname);

const rootOptions = {
  onUncaughtError: (error: unknown) => console.error('[tg-uncaught-error]', error),
  onCaughtError: (error: unknown) => console.error('[tg-caught-error]', error),
  onRecoverableError: (error: unknown) => console.warn('[tg-recoverable-error]', error),
};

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
  if (path === '/') {
    hydrateRoot(container, <App initialPath={path} />, rootOptions);
    return;
  }
  if (isWorkspaceRoute) {
    // Workspace state is user/device specific (session, local prefs), so the
    // server-rendered app shell is replaced by a clean client render.
    createRoot(container, rootOptions).render(<App initialPath={path} />);
    return;
  }
  hydrateRoot(container, <NotFoundPage path={path} />, rootOptions);
}

mount();
