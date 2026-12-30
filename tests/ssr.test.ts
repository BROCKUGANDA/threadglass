import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../src/entry-server';

test('SSR renders the landing page with metadata and status 200', () => {
  const result = render('/');
  assert.equal(result.status, 200);
  assert.ok(result.html.length > 1000);
  assert.match(result.html, /THREADGLASS/);
  assert.match(result.head.title, /THREADGLASS/);
  assert.match(result.head.canonical, /^https:\/\/threadglass\.aiazimara\.com\/$/);
  assert.equal(result.head.robots, undefined);
});

test('SSR renders public content routes with their own titles', () => {
  for (const [path, expected] of [
    ['/pricing', /Pricing/i],
    ['/security', /Security/i],
    ['/privacy', /Privacy/i],
    ['/terms', /Terms/i],
  ] as const) {
    const result = render(path);
    assert.equal(result.status, 200, path);
    assert.match(result.head.title, expected, path);
    assert.ok(result.html.length > 300, path);
  }
});

test('SSR renders the workspace shell as noindex and unknown routes as 404', () => {
  const app = render('/app/billing');
  assert.equal(app.status, 200);
  assert.equal(app.head.robots, 'noindex, nofollow');
  assert.ok(app.html.length > 500);

  const missing = render('/definitely-not-a-route');
  assert.equal(missing.status, 404);
  assert.equal(missing.head.robots, 'noindex, nofollow');
  assert.match(missing.html, /could not be found/i);
});

test('SSR output strips query strings when computing metadata', () => {
  const result = render('/pricing?utm_source=test');
  assert.equal(result.status, 200);
  assert.equal(result.head.canonical, 'https://threadglass.aiazimara.com/pricing');
});
