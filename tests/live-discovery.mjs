// Opt-in live checks. Run with the local frontend and API serving live data.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.name));
  for (const path of [
    'destinations',
    'explore',
    'hotels',
    'food-dining',
    'things-to-do',
    'food-dining?category=cafe',
  ]) {
    const response = page.waitForResponse((r) => r.url().includes('/api/places/search?') && r.ok(), {
      timeout: 100000,
    });
    await page.goto(
      'http://localhost:3000/' + path + (path.includes('?') ? '&' : '?') + 'q=Kochi%2C%20Kerala',
      { waitUntil: 'domcontentloaded' },
    );
    const { places, status } = await (await response).json();
    assert.equal(status, 'ok');
    assert(places.length >= 6);
    assert(places.every((p) => p.discoverySource === 'provider' && p.distanceKm <= 12 && p.description));
    assert.equal(new Set(places.map((p) => p.id)).size, places.length);
    const photos = places.filter((p) => p.imageUrl).map((p) => p.imageUrl);
    assert.equal(new Set(photos).size, photos.length);
    const cards = page.locator('article.venue');
    await cards.nth(5).waitFor();
    assert(!places.some((p) => /high school, fort kochi/i.test(p.name)));
    const before = await cards.count();
    const img = cards.locator('img').first();
    if (await img.count()) {
      await img.scrollIntoViewIfNeeded();
      const decoded = await img.evaluate((el) =>
        el
          .decode()
          .then(() => el.naturalWidth)
          .catch(() => 0),
      );
      console.log('First image decoded width', decoded);
    }
    if (path === 'explore') {
      assert(before >= 18);
      for (const category of ['cafe', 'restaurant']) {
        if (places.filter((p) => p.category === category).length >= 6)
          assert.equal(
            await page
              .locator(
                'section[aria-label="' +
                  (category === 'cafe' ? 'Caf\u00e9s' : 'Restaurants') +
                  '"] article.venue',
              )
              .count(),
            6,
          );
      }
    }
    const more = page.getByRole('button', { name: 'Load More' }).first();
    await more.click();
    await cards.nth(before).waitFor();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        path + ' overflow ' + width,
      );
      if (process.env.VOYANTA_SCREENSHOTS) {
        await page.screenshot({
          path:
            'test-results/' +
            path.split('?')[0] +
            (path.includes('?') ? '-cafes' : '') +
            '-' +
            width +
            '.png',
        });
      }
      const url = await cards.first().locator('a[href*="maps/dir"]').getAttribute('href');
      assert(/destination=-?[0-9.]+,-?[0-9.]+/.test(url));
    }
    console.log(
      path,
      places[0].retrievedAt,
      [...new Set(places.map((p) => p.primaryProvider))],
      places.length,
      photos.length,
      'photos',
      before,
      '->',
      await cards.count(),
      places.slice(0, 6).map((p) => p.name),
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
