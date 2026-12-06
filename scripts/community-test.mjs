import assert from 'node:assert/strict';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromeDist } from './artifacts.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= resolve('.cache/browsers');
const { chromium } = await import('playwright-core');
await mkdir('.cache/browser-profiles', { recursive: true });
const profile = await mkdtemp('.cache/browser-profiles/community-');
const extension = resolve(chromeDist);
const context = await chromium.launchPersistentContext(resolve(profile), {
  channel: 'chromium', headless: true, viewport: { width: 320, height: 800 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const outgoing = [];
  await context.route(/^https?:\/\//, async (route) => {
    outgoing.push(route.request().url());
    await route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const root = `chrome-extension://${new URL(worker.url()).hostname}`;
  await worker.evaluate(() => chrome.storage.local.set({ 'modesty-profile': { preset: 'strict' } }));
  const popup = await context.newPage();
  await popup.goto(`${root}/popup.html`);
  await popup.waitForSelector('#community-invitation:not([hidden])');
  assert(await popup.locator('#enabled').isChecked());
  await popup.locator('#skip-community').click();
  await popup.reload();
  await popup.waitForSelector('#community-invitation[hidden]', { state: 'attached' });
  assert(await popup.locator('input[value="strict"]').isChecked());
  assert(await popup.locator('#enabled').isChecked());
  const settings = await context.newPage();
  await settings.goto(`${root}/options.html`);
  for (const language of ['en', 'he', 'ar']) {
    await settings.locator('#language').selectOption(language);
    await settings.waitForSelector(`html[lang="${language}"][dir="${language === 'en' ? 'ltr' : 'rtl'}"]`);
    assert(await settings.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const source = await context.newPage();
    await source.goto(`${root}/source.html`);
    await source.waitForSelector(`html[lang="${language}"]`);
    assert.equal(await source.locator('#privacy-link').getAttribute('href'), language === 'en' ? 'privacy.md' : `privacy-${language}.md`);
    await source.close();
  }
  assert.equal(outgoing.length, 0, 'Opening and translating extension UI must not contact any website');
  const before = await worker.evaluate(() => chrome.storage.local.get(['modesty-profile', 'setting:enabled']));
  for (const [kind, expected] of [['community', 'https://119bcd99.sibforms.com/serve/'], ['support', 'https://paypal.me/LooplayStudios']]) {
    const link = settings.locator(`[data-external="${kind}"]`);
    assert((await link.getAttribute('href')).startsWith(expected));
    assert.equal(await link.getAttribute('target'), '_blank');
    const tab = context.waitForEvent('page');
    await link.click();
    const external = await tab;
    await external.waitForLoadState().catch(() => undefined);
    await external.close();
    assert(outgoing.some(url => url.startsWith(expected)));
  }
  assert.equal(await settings.locator('[data-external="contact"]').getAttribute('href'), 'mailto:info@looplaystudios.com');
  await worker.evaluate(() => chrome.storage.local.remove('community-invitation-seen'));
  await popup.reload();
  await popup.waitForSelector('#community-invitation:not([hidden])');
  const joined = context.waitForEvent('page');
  await popup.locator('#join-invitation').click();
  await (await joined).close();
  await popup.reload();
  await popup.waitForSelector('#community-invitation[hidden]', { state: 'attached' });
  assert.deepEqual(await worker.evaluate(() => chrome.storage.local.get(['modesty-profile', 'setting:enabled'])), before);
  assert.equal((await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'model-status' }))).state, 'idle');
  console.log('Verified optional onboarding, skip/join persistence, explicit external navigation, Arabic/Hebrew RTL at 320px, and unchanged protection preferences. External requests were intercepted.');
} finally {
  await context.close();
}
