// Tab „Kanäle“: Raster, Aufklappen, „ist oben“ → kanal_haken, Zusammenspiel mit dem Stand vom Laptop, Kopieren.
import { test, expect } from '@playwright/test';
import { openApp, CONTENT, clone } from '../helpers.mjs';

const zeile = (page, id) => page.locator(`#kn-${id}`);

test('Kanäle: Sternbild → Tab; Raster zeigt Formen; kein seitliches Überlaufen', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await page.locator('#orb').click();
  await expect(page.locator('.st-lab', { hasText: 'kanäle' })).toContainText('1 heute dran');
  await page.locator('.st-sat[data-to="kanaele"]').click();
  await expect(page.locator('#s-kanaele')).toHaveClass(/on/);
  await expect(page.locator('.kn-zelle .kn-m.on')).toHaveCount(1);
  await expect(page.locator('.kn-zelle .kn-m.dran')).toHaveCount(1);
  await expect(page.locator('.kn-zelle .kn-m.vor')).toHaveCount(1);
  for (const id of ['plan', 'kanaele', 'vorrat']) {
    await page.locator(`[data-act="kn-tab"][data-id="${id}"]`).click();
    expect(await page.locator('#sc-kanaele').evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
  expect(app.errors).toEqual([]);
});

test('„ist oben“ schreibt nur kanal_haken, zählt sofort und lässt sich zurücknehmen', async ({ page }) => {
  const app = await openApp(page, { time: '19:10' });
  await app.go('kanaele');
  await page.locator('.kn-zelle .kn-m.dran').click();
  const z = zeile(page, 'k_aaaaaaaaa2');
  await z.locator('[data-act="kn-oben"]').click();
  await expect(z).toHaveClass(/fertig/);
  await expect(page.locator('.kn-zelle .kn-m.dran')).toHaveCount(0);
  await app.settle();
  expect(app.fake.get('kanal_haken').items.k_aaaaaaaaa2).toMatchObject({ titel: 'Folge 2', t: '2026-12-09T18:10:00.000Z' });
  expect(app.fake.get('cfg_kanaele')._rev).toBe(1);
  await page.clock.runFor(1000);
  await z.locator('[data-act="kn-oben"]').click();
  await expect(page.locator('.kn-zelle .kn-m.dran')).toHaveCount(1);
  await app.settle();
  expect(app.fake.get('kanal_haken').items.k_aaaaaaaaa2.rueckgaengig).toBe(true);
  expect(app.errors).toEqual([]);
});

test('Schon übernommener Haken: der Stand vom Laptop gilt, auch wenn Claude danach korrigiert', async ({ page }) => {
  const c = clone(CONTENT.kanaele), t = '2026-12-09T09:00:00.000Z';
  Object.assign(c.beitraege[1], { haken_t: t }); // Status bleibt „fertig“ = von Claude korrigiert
  const app = await openApp(page, { time: '19:10', rows: { cfg_kanaele: c, kanal_haken: { _rev: 1, items: { k_aaaaaaaaa2: { t } } } } });
  await app.go('kanaele');
  await expect(page.locator('.kn-zelle .kn-m.dran')).toHaveCount(1);
});

test('Text kopieren legt den Originaltext in die Zwischenablage; ohne Daten bleibt der Tab ruhig', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async s => { window.__kopie = s; } } }));
  const app = await openApp(page, { time: '10:00' });
  await app.go('kanaele');
  await page.locator('.kn-zelle .kn-m.dran').click();
  await page.locator('[data-act="kn-kop"][data-n="Titel 1"]').click();
  await expect(page.locator('[data-act="kn-kop"][data-n="Titel 1"]')).toContainText('ist kopiert');
  expect(await page.evaluate(() => window.__kopie)).toBe('Ein Test Titel');
  await page.evaluate(() => { window.__app.A.content.kanaele = null; window.__app.A.render(true); });
  await expect(page.locator('#ln-kanaele')).toContainText('noch keine daten');
  expect(app.errors).toEqual([]);
});
