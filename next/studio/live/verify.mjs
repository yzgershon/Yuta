import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

export async function verifyLiveNotch(browser, base) {
  const page = await browser.newPage({ viewport: { width: 302, height: 702 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('popup', (popup) => {
    errors.push('Opened a new window');
    void popup.close();
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (
      url.protocol === 'blob:' ||
      url.protocol === 'data:' ||
      (url.origin === base && route.request().method() === 'GET')
    )
      return route.continue();
    errors.push('Unexpected external request or submission');
    return route.abort();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          window.hasCopied = true;
        },
      },
    });
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const slider = (name) => page.getByRole('slider', { name, exact: true });
  const editor = page.getByRole('textbox');
  const conversation = page.getByRole('log');
  const sample = (name) => page.locator('.la-samples button').filter({ hasText: name });
  const phone = page.getByRole('switch', { name: 'Simulate connected phone' });
  const state = (name) => page.locator('.la-screen[data-state="' + name + '"]').waitFor();
  async function measure(width) {
    await page.setViewportSize({ width, height: 702 });
    await page.waitForFunction(() => {
      const island = document.querySelector('.la-island');
      const content = document.querySelector('.la-content');
      const frame = document.querySelector('.la-anchor');
      const wanted = Math.min(+frame.dataset.width, frame.clientWidth);
      return (
        Math.abs(content.clientWidth - wanted) < 2 &&
        Math.abs(island.clientHeight - content.offsetHeight) < 2 &&
        Math.abs(island.clientWidth - content.clientWidth) < 2
      );
    });
    const layout = await page.evaluate(() => {
      const screen = document.querySelector('.la-screen').getBoundingClientRect();
      const notch = document.querySelector('.la-island').getBoundingClientRect();
      const tools = document.querySelector('.la-screen-tools').getBoundingClientRect();
      const ellipses = Array.from(
        document.querySelectorAll(
          '.la-level,.la-header,.la-source,.la-message header strong,.la-name small,.la-tabs button,.la-option strong,.la-lines'
        )
      ).filter((el) => el.scrollWidth > el.clientWidth + 1 && !el.closest('.la-inbox'));
      return {
        viewportOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        drift: Math.round(Math.abs((screen.left + screen.right - notch.left - notch.right) / 2)),
        overhang: Math.max(0, screen.left - notch.left, notch.right - screen.right, notch.bottom - tools.top),
        overflow: ellipses.map((el) => el.className),
      };
    });
    assert.deepEqual(
      layout,
      { viewportOverflow: 0, drift: 0, overhang: 0, overflow: [] },
      'Layout at ' + width + 'px'
    );
  }
  try {
    await page.goto(base);
    await page.getByRole('link', { name: 'Live notch' }).click();
    await state('message');
    for (const width of [302, 350, 410, 768, 925, 1100, 302]) {
      await measure(width);
      assert(await page.locator('.la-lines').evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
      assert.equal(await page.locator('.la-more').count(), 0);
    }
    await sample('Film club').click();
    await page.getByText('Read more').click();
    assert.match(await conversation.innerText(), /closing scene/);
    assert(await conversation.evaluate((el) => el.scrollHeight > el.clientHeight));

    await sample('Weekend plans').click();
    await button('Reply').click();
    assert(await editor.evaluate((el) => document.activeElement === el));
    await editor.fill('   ');
    assert(await button('Send to Weekend plans').isDisabled());
    await editor.fill('On my way.');
    await editor.press('Shift+Enter');
    await editor.press('B');
    assert.equal(await editor.inputValue(), 'On my way.\nB');
    await editor.press('Escape');
    assert(await button('Reply').evaluate((el) => document.activeElement === el));
    await button('Reply').click();
    assert.equal(await editor.inputValue(), 'On my way.\nB');
    await phone.click();
    await editor.press('Enter');
    await page.getByText(/Phone offline/).waitFor();
    assert.equal(await editor.inputValue(), 'On my way.\nB');
    await phone.click();
    await page.getByText(/Retry when ready/).waitFor();
    assert.equal(await conversation.locator('.la-outgoing').count(), 0);
    // Interrupt a pending send and immediately reconnect. No automatic retry.
    await page.evaluate(async () => {
      document.querySelector('.la-compose button').click();
      await Promise.resolve();
      const connection = document.querySelector('.la-connect');
      connection.click();
      await Promise.resolve();
      connection.click();
    });
    await page.getByText(/Retry when ready/).waitFor();
    await button('Send to Weekend plans').click();
    await sample('Maya Chen').click();
    await button('Reply').click();
    assert.equal(await editor.inputValue(), '');
    await editor.fill('By the station.');
    await editor.press('Enter');
    await conversation.getByText('By the station.').waitFor();
    assert.doesNotMatch(await conversation.innerText(), /On my way/);
    await button('Inbox').click();
    await page.locator('.la-inbox button').filter({ hasText: 'Weekend plans' }).click();
    assert.equal(await conversation.locator('.la-outgoing').count(), 1);
    assert.match(await conversation.innerText(), /On my way/);
    assert.doesNotMatch(await conversation.innerText(), /By the station/);
    await button('Back to inbox').click();
    assert.equal(await page.locator('.la-unread').count(), 0);
    assert.equal(await page.evaluate(() => Boolean(window.hasCopied)), false);

    // A playing song waits through an active conversation. Sending the reply
    // releases it without taking the user to the device's messaging app.
    await sample('Maya Chen').click();
    await button('Reply').click();
    await editor.fill('I can wait.');
    await button('Start background music').click();
    await button('Pause background music').waitFor();
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.3);
    await state('message');
    assert.equal(await editor.inputValue(), 'I can wait.');
    await editor.press('Enter');
    await page.getByText('Sent in preview').waitFor();
    await page.mouse.move(1, 1);
    await state('music');
    const audio = page.locator('#soundtrack');
    assert(await audio.evaluate((el) => el.duration > 40 && el.src.startsWith('data:audio/')));
    assert.equal(await button('Sound off').getAttribute('aria-pressed'), 'false');
    assert.match(await page.locator('.la-source').innerText(), /This PC/);
    await button('Pause').click();
    await button('Play').waitFor();
    await slider('Track position').press('Home');
    await slider('Track position').press('PageUp');
    const beforeSwitch = await audio.evaluate((el) => el.currentTime);
    assert(beforeSwitch > 1 && beforeSwitch < 10);
    await button('Galaxy S24').click();
    await button('Pause').waitFor();
    assert.match(await page.locator('.la-source').innerText(), /Galaxy S24/);
    assert((await audio.evaluate((el) => el.currentTime)) >= beforeSwitch - 0.2);
    assert.equal(await page.locator('.spectrum i').count(), 22);
    assert(
      await page
        .locator('.spectrum i')
        .first()
        .evaluate((el) => !el.style.transform)
    );
    await measure(302);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction(
      () => Number(document.querySelector('.la-screen').style.getPropertyValue('--energy')) > 0.02
    );
    const spectrum = await page
      .locator('.spectrum i')
      .evaluateAll((bars) => bars.map((b) => b.style.transform));
    assert(new Set(spectrum).size > 6);
    await page.waitForFunction(
      (values) =>
        Array.from(document.querySelectorAll('.spectrum i')).filter((el, i) => el.style.transform !== values[i])
          .length > 6,
      spectrum
    );
    // Test both ways a real track changes. The four-pixel idle geometry
    // must never constrain a new title, even for the first visible frame.
    const island = page.locator('.la-island');
    const dimensions = () => island.evaluate((el) => [el.clientWidth, el.clientHeight]);
    const palette = () =>
      page
        .locator('.la-screen')
        .evaluate((el) => ['--song-a', '--song-b', '--song-c'].map((key) => el.style.getPropertyValue(key)));
    const waitForPlayer = () =>
      page.waitForFunction(() => {
        const box = document.querySelector('.la-island');
        return box.clientWidth === 374 && box.clientHeight === box.querySelector('.la-content').offsetHeight;
      });
    const waitForStrip = () =>
      page.waitForFunction(() => {
        const box = document.querySelector('.la-island');
        return box.clientHeight === 4 && box.clientWidth === 138;
      });
    const colors = await palette();
    await measure(1100);
    await waitForPlayer();
    const normal = await dimensions();
    await button('Flat notch').click();
    await waitForStrip();
    assert.deepEqual(await dimensions(), [138, 4]);
    await page.evaluate(() => {
      const shell = document.querySelector('.la-island');
      window.firstTitleSize = null;
      const sample = () => {
        const title = shell.querySelector('.la-enter:has(.la-player)');
        if (title && Number(getComputedStyle(title).opacity) > 0) {
          window.firstTitleSize = [shell.clientWidth, shell.clientHeight];
        } else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await button('Next song').click();
    await page.locator('[data-track="tidal"] .la-player').waitFor();
    await page.waitForFunction(() => window.firstTitleSize);
    const firstTitle = await page.evaluate(() => window.firstTitleSize);
    assert(firstTitle[0] >= normal[0] - 3 && firstTitle[1] >= normal[1] - 3);
    await waitForPlayer();
    assert.deepEqual(await dimensions(), normal);
    assert.match(await page.locator('.la-source').innerText(), /Galaxy S24/);
    assert.notDeepEqual(await palette(), colors);
    await page.waitForFunction(() => {
      const screen = document.querySelector('.la-screen');
      return (
        ['--bass', '--mid', '--high'].every((name) => Number(screen.style.getPropertyValue(name)) > 0) &&
        screen.querySelector('.la-thread').hasAttribute('d')
      );
    });
    const curve = await page.locator('.la-thread').first().getAttribute('d');
    await page.waitForFunction((d) => document.querySelector('.la-thread').getAttribute('d') !== d, curve);
    await button('Collapse player').click();
    await waitForStrip();
    await audio.evaluate((el) => {
      el.currentTime = el.duration - 0.25;
    });
    await page.locator('[data-track="ember"] .la-player').waitFor();
    await waitForPlayer();
    assert.deepEqual(await dimensions(), normal);
    await button('Flat notch').click();
    await button('Expand player for Ember').click();
    await button('Skip track').click();
    await page.locator('[data-track="breathe"] .la-player').waitFor();
    await measure(302);
    assert.deepEqual(await palette(), colors);
    await button('Collapse player').click();
    await button('Expand player for Breathe').click();
    await state('music');
    await button('Pause sample').click();
    await page.waitForFunction(() => document.querySelector('.spectrum')?.dataset.playing === 'false');
    await page.waitForFunction(() => !document.querySelector('.la-screen').style.getPropertyValue('--bass'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button('Collapse player').click();
    await button('Open messages').waitFor();
    await page
      .locator('input[type=file]')
      .setInputFiles(fileURLToPath(new URL('./breathe.mp3', import.meta.url)));
    await page.locator('.la-track').getByText('Local audio').waitFor();
    assert(await audio.evaluate((el) => el.src.startsWith('blob:')));
    await button('Use sample').click();
    await page.locator('.la-track').getByText('Breathe', { exact: true }).waitFor();
    await button('Pause sample').click();

    await button('Glow').click();
    await slider('Volume').press('End');
    await page.locator('.la-hud').getByText('100%').waitFor();
    await button('Mute').click();
    await page.locator('.la-hud').getByText('Muted').waitFor();
    await button('Unmute').click();
    await slider('Brightness').press('Home');
    await slider('Brightness').press('PageUp');
    assert.equal(await page.locator('.la-meter').getAttribute('stroke-dashoffset'), '90');
    await slider('Glow strength').press('Home');
    assert.equal(await page.locator('.la-edge').evaluate((el) => getComputedStyle(el).opacity), '0');
    assert.equal(await page.locator('.la-aura').evaluate((el) => getComputedStyle(el).opacity), '0');
    await slider('Glow strength').press('End');
    await button('Charging').click();
    await page.locator('.la-power').getByText('72%').waitFor();
    await button('Bluetooth').click();
    await page.locator('.la-buds').getByText('82%').waitFor();
    await button('Flow').click();
    await page.getByText('Transcribed').waitFor();
    // Oversized lights must not turn the outer frame into a scrollable area.
    await page.locator('.la-screen').evaluate((el) => {
      el.scrollLeft = 32;
    });
    assert.equal(await page.locator('.la-screen').evaluate((el) => el.scrollLeft), 0);
    await measure(302);
    await button('Full view').click();
    await page.setViewportSize({ width: 1536, height: 810 });
    assert(
      await page
        .locator('.la-screen')
        .evaluate((el) => el.offsetWidth === innerWidth && el.offsetHeight === innerHeight)
    );
    await slider('Brightness').press('End');
    await page.locator('.la-hud').getByText('100%').waitFor();
    await page.setViewportSize({ width: 302, height: 702 });
    await button('Change wallpaper').click();
    await page.locator('.la-focus .la-screen[data-wall=silk]').waitFor();
    await button('Play tour').click();
    await button('Stop tour').waitFor();
    await button('Reply').click();
    await button('Play tour').waitFor();
    await editor.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await button('Full view').waitFor();
    assert.equal(new URL(page.url()).pathname, '/live/index.html');
    assert.deepEqual(errors, []);
    console.log(
      'Live notch passed: full messages, offline retry, isolated replies, queued music, flat-to-full track changes, spectrum, album lighting, audio file, light controls, full view and tour interruption.'
    );
  } finally {
    await page.close();
  }
}
