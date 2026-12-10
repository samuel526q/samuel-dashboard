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

test('Wischen: nach links = Tab rechts daneben, nach rechts = links daneben; senkrecht und kurz zählt nicht; Heute-Pager erst am Rand', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('workout');
  await wisch(page, '#s-workout .scroll', -160);
  await expect(page.locator('#s-koerper')).toHaveClass(/on/);
  await wisch(page, '#s-koerper .scroll', 30);          // zu kurz
  await wisch(page, '#s-koerper .scroll', 90, 200);     // eher senkrecht
  await expect(page.locator('#s-koerper')).toHaveClass(/on/);
  await wisch(page, '#s-koerper .scroll', 160);
  await expect(page.locator('#s-workout')).toHaveClass(/on/);
  await wisch(page, '#s-workout .scroll', 160);
  await expect(page.locator('#s-heute')).toHaveClass(/on/);
  await wisch(page, '#sc-heute', -160);                 // Pager steht bei „Heute“ → bleibt im Tab (Pager wischt selbst zu den To-Dos)
  await expect(page.locator('#s-heute')).toHaveClass(/on/);
  await page.evaluate(() => { const p = document.querySelector('#s-heute .pager'); p.scrollLeft = p.scrollWidth; });
  await wisch(page, '#sc-todos', -160);                 // bei den To-Dos weiter nach links → Workout
  await expect(page.locator('#s-workout')).toHaveClass(/on/);
  expect(app.errors).toEqual([]);
});
