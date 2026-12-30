import React from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';
import {
  NotFoundPage,
  PricingPage,
  PrivacyPage,
  SecurityPage,
  TermsPage,
} from './components/PublicPages';
import { normalizeRoutePath } from './lib/routes';

export interface SsrHead {
  title: string;
  description: string;
  canonical: string;
  robots?: string;
}

export interface SsrResult {
  status: number;
  html: string;
  head: SsrHead;
}

const SITE_URL = 'https://threadglass.aiazimara.com';

const PUBLIC_META: Record<
  string,
  { title: string; description: string }
> = {
  '/': {
    title: 'THREADGLASS — Identity Attack-Path Intelligence & PathSpec Assurance',
    description:
      'See where a single compromised identity can travel. THREADGLASS maps transitive trust across humans, AI agents, MCP servers, OAuth grants and service accounts, simulates blast radius, and proves least-privilege fixes with executable PathSpec tests.',
  },
  '/pricing': {
    title: 'Pricing — THREADGLASS',
    description:
      'Foundation is free forever. Professional and Enterprise unlock Counterfactual Exposure Lab, Remediation Studio, Evidence Vault, AI Security Analyst and higher workspace limits with a 14-day trial.',
  },
  '/security': {
    title: 'Security — THREADGLASS',
    description:
      'How THREADGLASS protects workspace data: scrypt password hashing, HttpOnly sessions, same-origin API guards, rate limiting, hash-chained evidence and counterfactual-only remediation.',
  },
  '/privacy': {
    title: 'Privacy Policy — THREADGLASS',
    description: 'What THREADGLASS stores, what it does not do with your data, and the choices available to you.',
  },
  '/terms': {
    title: 'Terms of Service — THREADGLASS',
    description: 'Terms for using THREADGLASS workspaces, paid plans, trials and counterfactual remediation simulation.',
  },
};

const WORKSPACE_META = {
  title: 'Workspace — THREADGLASS',
  description:
    'THREADGLASS identity attack-path workspace: Thread Map, Exposure Paths, Counterfactual Lab, PathSpec Studio, Remediation Studio and Evidence Vault.',
};

export function render(url: string): SsrResult {
  const path = normalizeRoutePath(url.split('?')[0]);
  const canonical = `${SITE_URL}${path === '/' ? '/' : path}`;

  if (path === '/pricing') {
    return {
      status: 200,
      html: renderToString(<PricingPage />),
      head: { ...PUBLIC_META['/pricing'], canonical },
    };
  }
  if (path === '/security') {
    return {
      status: 200,
      html: renderToString(<SecurityPage />),
      head: { ...PUBLIC_META['/security'], canonical },
    };
  }
  if (path === '/privacy') {
    return {
      status: 200,
      html: renderToString(<PrivacyPage />),
      head: { ...PUBLIC_META['/privacy'], canonical },
    };
  }
  if (path === '/terms') {
    return {
      status: 200,
      html: renderToString(<TermsPage />),
      head: { ...PUBLIC_META['/terms'], canonical },
    };
  }
  if (path === '/' || path === '/index.html') {
    return {
      status: 200,
      html: renderToString(<App initialPath="/" />),
      head: { ...PUBLIC_META['/'], canonical: `${SITE_URL}/` },
    };
  }
  if (path === '/app' || path.startsWith('/app/')) {
    return {
      status: 200,
      html: renderToString(<App initialPath={path} />),
      head: { ...WORKSPACE_META, canonical, robots: 'noindex, nofollow' },
    };
  }
  return {
    status: 404,
    html: renderToString(<NotFoundPage path={path} />),
    head: {
      title: 'Page not found — THREADGLASS',
      description: 'The page you requested could not be found.',
      canonical,
      robots: 'noindex, nofollow',
    },
  };
}
