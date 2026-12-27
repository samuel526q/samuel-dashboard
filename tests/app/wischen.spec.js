// Wischen links/rechts zwischen den Tabs (Touch), Heute-Pager erst am Rand, Schieber/Eingaben ausgenommen.
import { test, expect } from '@playwright/test';
import { openApp } from '../helpers.mjs';

async function wisch(page, sel, dx, dy = 0) {
  await page.evaluate(({ sel, dx, dy }) => {
    const el = document.querySelector(sel); const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 300);
    const t = (cx, cy) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(x, y)], changedTouches: [t(x, y)], bubbles: true }));
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(x + dx, y + dy)], bubbles: true }));
  }, { sel, dx, dy });
}

test('Wischen: Reihenfolge heute → workout → körper → to-dos → kanäle; nach links = rechts daneben; senkrecht und kurz zählt nicht', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('workout');
  await wisch(page, '#s-workout .scroll', -160);
  await expect(page.locator('#s-koerper')).toHaveClass(/on/);
  await wisch(page, '#s-koerper .scroll', 30);          // zu kurz
  await wisch(page, '#s-koerper .scroll', 90, 200);     // eher senkrecht
  await expect(page.locator('#s-koerper')).toHaveClass(/on/);
  await wisch(page, '#s-koerper .scroll', -160);
  await expect(page.locator('#s-todos')).toHaveClass(/on/);
  await expect(page.locator('#dock [aria-current=page]')).toHaveText('aufgaben');
  await wisch(page, '#sc-todos', -160);
  await expect(page.locator('#s-kanaele')).toHaveClass(/on/);
  await expect(page.locator('#dock [aria-current=page]')).toHaveText('kanäle');
  await page.clock.runFor(800);
  await wisch(page, '#sc-kanaele', -160);               // letzter Tab: bleibt
  await expect(page.locator('#s-kanaele')).toHaveClass(/on/);
  await page.clock.runFor(800);
  await wisch(page, '#sc-kanaele', 160);
  await expect(page.locator('#s-todos')).toHaveClass(/on/);
  await page.clock.runFor(800);
  await wisch(page, '#sc-todos', 160);
  await wisch(page, '#s-koerper .scroll', 160);
  await wisch(page, '#s-workout .scroll', 160);
  await expect(page.locator('#s-heute')).toHaveClass(/on/);
  await page.clock.runFor(800);
  await expect(page.locator('.screen.on')).toHaveCount(1);
  await wisch(page, '#sc-heute', 160);                  // erster Tab: bleibt
  await expect(page.locator('#s-heute')).toHaveClass(/on/);
  expect(app.errors).toEqual([]);
});
