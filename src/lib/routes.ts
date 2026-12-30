/**
 * Shared route table for the SSR public pages and the CSR workspace shell.
 */

export const WORKSPACE_PAGE_IDS = [
  'overview',
  'onboarding',
  'capabilities',
  'telemetry-3d',
  'config-wizard',
  'identities',
  'thread-map',
  'exposure-paths',
  'counterfactual',
  'pathspec',
  'findings',
  'remediation',
  'evidence',
  'integrations',
  'reports',
  'billing',
  'admin',
] as const;

export type WorkspacePageSlug = (typeof WORKSPACE_PAGE_IDS)[number];

export const PUBLIC_ROUTES = ['/', '/pricing', '/security', '/privacy', '/terms'] as const;
export type PublicRoute = (typeof PUBLIC_ROUTES)[number];

export function isWorkspacePageId(value: string | null | undefined): value is WorkspacePageSlug {
  return Boolean(value) && (WORKSPACE_PAGE_IDS as readonly string[]).includes(String(value));
}

/** Returns the workspace page for `/app/<page>` paths, or null for non-app paths. */
export function pageFromPath(pathname: string): WorkspacePageSlug | null {
  const clean = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
  if (clean === '/app') return 'overview';
  if (!clean.startsWith('/app/')) return null;
  const segment = clean.slice('/app/'.length).split('/')[0];
  return isWorkspacePageId(segment) ? segment : 'overview';
}

export function pathForPage(page: WorkspacePageSlug): string {
  return `/app/${page}`;
}

export function isPublicRoute(pathname: string): boolean {
  const clean = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
  return (PUBLIC_ROUTES as readonly string[]).includes(clean);
}

export function normalizeRoutePath(pathname: string): string {
  return (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/';
}
