import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

export async function verifyPhotos(page, url) {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const old = button('View Old Harbour Hotel');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 950 });
    for (const [path, selector] of [
      ['/', ' .city'],
      ['/destinations', '.guide'],
      ['/explore', '.venue'],
      ['/attractions', '.venue'],
      ['/food', '.recipe'],
      ['/restaurants', '.venue'],
      ['/hotels', '.venue'],
    ]) {
      console.log('Photo check', width, path);
      await page.goto(url + path);
      const cards = page.locator('main ' + selector);
      await cards.first().waitFor({ timeout: 12000 });
      assert.equal(await page.locator('.leaflet-container').count(), 0);
      assert.equal(await cards.count(), await cards.locator('.photo-frame').count());
      for (const frame of (await cards.locator('.photo-frame').all()).slice(0, 6)) {
        await frame.scrollIntoViewIfNeeded();
        if ((await frame.getAttribute('data-kind')) === 'unavailable') {
          assert.equal(await frame.locator('img').count(), 0);
          assert.ok(await frame.locator('svg').isVisible());
          continue;
        }
        await frame.locator('img').evaluate((el) => el.decode());
        assert.ok(
          await frame.evaluate(
            (el) =>
              el.clientHeight > 70 && el.querySelector('img').naturalWidth > 0 && el.dataset.kind === 'exact',
          ),
        );
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (path === '/food') {
        await button('View Puttu and kadala curry').click();
        await page.locator('dialog img').evaluate((el) => el.decode());
        await button('Close dialog').click();
      }
      if (path === '/restaurants' || path === '/hotels') {
        await cards
          .first()
          .evaluate((el) =>
            window.scrollBy({ top: el.getBoundingClientRect().top - 130, behavior: 'instant' }),
          );
        await pause(350);
        await page.screenshot({ path: '.test-' + path.slice(1) + '-' + width + '.jpg' });
      }
    }
    await old.locator('[data-kind="exact"]').waitFor({ timeout: 5000 });
    await old.locator('img').click();
    await page
      .getByRole('heading', { name: 'Old Harbour Hotel', exact: true })
      .first()
      .waitFor({ timeout: 8000 });
    assert.equal(await page.locator('.leaflet-container').count(), 0);
    await page.locator('main .photo-frame[aria-busy=false]').first().waitFor();
    await pause(350);
    await page.screenshot({ path: '.test-detail-' + width + '.jpg' });
    assert.match(
      await page.getByRole('link', { name: 'Get Directions' }).first().getAttribute('href'),
      /destination=9\.\d+,76\.\d+/,
    );
    await button('View on Map').first().click();
    await page.locator('dialog .leaflet-marker-icon').first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page
      .getByRole('heading', { name: 'More photographs' })
      .locator('..')
      .locator('button')
      .first()
      .click({ timeout: 5000 });
    await page.locator('dialog img').evaluate((el) => el.decode());
    await button('Close dialog').click();
    const pattern = /\/travel\/(cards\/editorial-|editorial\/)old\.jpg$/;
    let requests = 0;
    await page.route(pattern, async (route) => {
      requests++;
      if (width === 390) await pause(7500);
      await route.fulfill({ status: 404, body: '' }).catch(() => {});
    });
    await page.goto(url + '/hotels', { waitUntil: 'domcontentloaded' });
    await old.scrollIntoViewIfNeeded();
    await old.locator('[data-kind="unavailable"][aria-busy="false"]').waitFor({ timeout: 10000 });
    assert.ok(requests > 0);
    if (width === 390) assert.equal(requests, 1);
    await page.unroute(pattern);
  }
  await page.setViewportSize({ width: 1440, height: 950 });
  console.log('Desktop and mobile photos, dialogs, directions, 404 and stalled request passed');
}
