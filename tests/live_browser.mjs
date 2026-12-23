import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const base = 'http://localhost:31989';
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const logs = [];
let failures = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (
      u.origin === base ||
      ['thumb.wikimedia.org', 'upload.wikimedia.org', 'tile.openstreetmap.org'].includes(u.hostname)
    )
      return route.continue();
    return route.abort();
  });
  page.on('pageerror', (e) => {
    console.log('Runtime error', e.message);
    failures++;
  });
  const q = encodeURIComponent('Snehatheeram Beach');
  let placeId;
  for (const [view, api, key] of [
    ['/', 'featured', 'places'],
    ['/explore?q=' + q, 'places/search', 'places'],
    ['/explore?q=' + q + '&view=map', 'places/search', 'places'],
    ['/destinations?q=' + q, 'destinations', 'destinations'],
    ['/accommodation?q=' + q, 'places/search', 'places'],
    ['/food-dining?q=' + q, 'places/search', 'places'],
    ['/food-dining?q=' + q + '&category=cuisine', 'food/guide', 'dishes'],
    ['/things-to-do?q=' + q, 'places/search', 'places'],
    ['/place/', 'places/', 'place'],
  ]) {
    const url = view === '/place/' ? view + placeId : view;
    const response = page.waitForResponse((r) => r.url().startsWith(base + '/api/' + api), {
      timeout: 60000,
    });
    await page.goto(base + url, { waitUntil: 'domcontentloaded' });
    let result = await response;
    let data = await result.json();
    if (key === 'dishes' && data.message && !data.dishes?.length) {
      logs.push({
        url,
        received: new Date().toISOString(),
        sources: result.headers()['x-discovery-sources'],
        count: 0,
        message: data.message,
      });
      await page.waitForTimeout(61000);
      const retry = page.waitForResponse((r) => r.url().startsWith(base + '/api/' + api), { timeout: 60000 });
      await page.getByRole('button', { name: 'Retry regional dishes' }).click();
      result = await retry;
      data = await result.json();
    }
    const rows = (key === 'place' ? [data.place] : data[key] || []).filter(Boolean);
    if (view.startsWith('/explore') && !placeId) placeId = rows[0]?.id;
    const row = rows[0];
    const record = {
      url,
      received: new Date().toISOString(),
      sources: result.headers()['x-discovery-sources'],
      status: result.status(),
      count: rows.length,
      first: row?.name || row?.dishName,
      checks: [],
    };
    if (!row || !record.sources || !result.ok()) failures++;
    await page.waitForTimeout(650);

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 950 });
      if (row && view === '/explore?q=' + q)
        await page
          .locator('main article')
          .first()
          .evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForTimeout(650);
      const check = await page.evaluate(() => ({
        width: innerWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
        map: !!document.querySelector('.leaflet-container'),
        loadedImages: [...document.querySelectorAll('main img:not(.leaflet-tile)')].filter(
          (v) => v.naturalWidth > 120,
        ).length,
        visible: document.querySelector('main')?.innerText?.slice(0, 140),
      }));
      if (check.overflow > 2 || (view.includes('view=map') && !check.map)) failures++;
      record.checks.push(check);
      if (view.includes('/explore') || view.includes('cuisine') || view === '/place/')
        await page.screenshot({
          path:
            '.test-live-' +
            (view.includes('view=map') ? 'map' : api.replaceAll('/', '-')) +
            '-' +
            width +
            '.jpg',
        });
    }
    console.log(
      view,
      record.status,
      record.count,
      record.first,
      record.checks.map((c) => c.overflow),
    );
    logs.push(record);
    writeFileSync('live-browser-report.json', JSON.stringify(logs, null, 2));
    await page.setViewportSize({ width: 1440, height: 950 });
  }
  assert.equal(failures, 0);
} finally {
  await browser.close();
}
