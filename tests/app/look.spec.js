// Look „Nah dran“ (v4.2): Standard, Umschalten ohne Neuladen, Leiste unten, Knoten ziehen, echte Gesundheitsdaten.
import { test, expect } from '@playwright/test';
import { openApp, nd, DAY } from '../helpers.mjs';

const look = page => page.evaluate(() => document.documentElement.dataset.look);

test('Look: „Nah dran“ ist Standard; Umschalten unter Einstellungen wirkt sofort und bleibt nach dem Neuladen', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  expect(await look(page)).toBe('nah');
  await app.go('settings');
  await page.locator('#ln-settings [data-act="sek"][data-id="aussehen"]').click();
  await page.locator('[data-act="set-look"][data-v="silber"]').click();
  expect(await look(page)).toBe('silber');
  await expect(page.locator('[data-act="set-look"][data-v="silber"]')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  expect(await look(page)).toBe('silber');
  expect(app.fake.writtenKeys().filter(k => /look|font|tempo/.test(k))).toEqual([]); // nur dieses Gerät
  expect(app.errors).toEqual([]);
});

test('Leiste unten wechselt die Tabs; Körper zeigt keine Beispielwerte', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('heute');
  await page.locator('#dock [data-to="koerper"]').click();
  await expect(page.locator('#s-koerper')).toHaveClass(/on/);
  await expect(page.locator('#dock [aria-current=page]')).toHaveText('körper');
  await expect(page.locator('.g-demo')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('Knoten nach rechts ziehen hakt ab, zu kurz gezogen nicht', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  await app.go('heute');
  const zieh = dx => page.evaluate(dx => {
    const el = document.querySelector('.hb-row[data-id="aufstehen"] > .knot'), r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const ev = (typ, cx) => { const t = new Touch({ identifier: 1, target: el, clientX: cx, clientY: y }); el.dispatchEvent(new TouchEvent(typ, { touches: typ === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true })); };
    ev('touchstart', x); ev('touchmove', x + dx / 2); ev('touchmove', x + dx); ev('touchend', x + dx);
  }, dx);
  await zieh(40); await app.settle();
  await expect(nd(page, 'aufstehen')).not.toHaveClass(/is-done/);
  await zieh(120); await app.settle();
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-done/);
  expect(app.val(`log_${DAY}`).items.aufstehen.done).toBe(true);
  expect(app.errors).toEqual([]);
});
