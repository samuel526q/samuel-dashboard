// Infrastruktur-Smoke: App lädt mit Fake-Supabase, keine JS-Fehler, kein Request an echte Hosts.
import { test, expect } from '@playwright/test';
import { FakeSupabase, installFakeSupabase } from '../fake-supabase.mjs';

test('App startet mit Fake-Supabase ohne JS-Fehler', async ({ page }) => {
  const fake = new FakeSupabase();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const foreign = [];
  page.on('request', r => { const u = new URL(r.url()); if (!['127.0.0.1', 'fake-supabase.test'].includes(u.hostname) && !u.hostname.endsWith('jsdelivr.net') && !u.hostname.endsWith('cdnjs.cloudflare.com') && !u.hostname.includes('fonts.')) foreign.push(r.url()); });
  await installFakeSupabase(page, fake);
  await page.goto('./');
  await expect.poll(() => page.evaluate(() => !!(window.__app && window.__app.ready))).toBe(true);
  expect(fake.requests.filter(r => r.method === 'GET').length).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});
