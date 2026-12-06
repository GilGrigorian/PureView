import { extension, mobile } from '../browser/extension-api.ts';
import { emptyPage, type ModestyCommand, type PageStatus } from '../browser/messages.ts';
import { settingsStore } from '../browser/storage.ts';
import { categoryGroups, limbCategories, supportedCategories, type Audience, type Category, type Preset } from '../core/protection.ts';
import { defaults, webOrigin, type Settings } from '../core/settings.ts';
import type { ModelStatus } from '../detection/engine.ts';
import { direction, locales, type MessageKey } from './localization.ts';
import { communityLinks } from './community.ts';

const media = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
const popup = root.dataset.page === 'popup';
const field = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
let preferences = { settings: defaults, siteEnabled: true };
let origin: string | undefined;
let tabId: number | undefined;
let refreshRevision = 0;
let readingStatus = false;
let latestStatus: [PageStatus | undefined, ModelStatus] = [undefined, { state: 'idle' }];

const t = (key: MessageKey) => locales[preferences.settings.language][key];
const put = (id: string, value: string) => {
  const node = field(id);
  if (node && node.textContent !== value) node.textContent = value;
};

function applyAppearance() {
  const { language, theme } = preferences.settings;
  root.lang = language;
  root.dir = direction(language);
  root.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme;
  const privacy = field<HTMLAnchorElement>('privacy-link');
  if (privacy) privacy.href = language === 'en' ? 'privacy.md' : `privacy-${language}.md`;
  for (const node of document.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t(node.dataset.t as MessageKey);
  for (const node of document.querySelectorAll<HTMLElement>('[data-label]')) {
    const label = t(node.dataset.label as MessageKey);
    node.setAttribute('aria-label', label);
    if (node instanceof HTMLButtonElement) node.title = label;
  }
}

function sliders() {
  for (const id of ['sensitivity', 'padding']) {
    const input = field<HTMLInputElement>(id);
    if (input) put(`${id}-value`, new Intl.NumberFormat(root.lang, { style: 'percent' }).format(Number(input.value) / 100));
  }
}

function render() {
  applyAppearance();
  const { settings, siteEnabled } = preferences;
  const { modesty } = settings;
  const checks = { enabled: settings.enabled, 'site-enabled': !!origin && siteEnabled, 'full-image': modesty.fullImage,
    'conceal-failures': modesty.concealFailures, 'strict-coverage': modesty.strictCoverage,
    'full-on-uncertain': modesty.fullOnUncertain, backgrounds: settings.backgrounds };
  for (const [id, checked] of Object.entries(checks)) {
    const input = field<HTMLInputElement>(id);
    if (input) input.checked = checked;
  }
  const site = field<HTMLInputElement>('site-enabled');
  if (site) site.disabled = !origin;
  const fullFallback = field<HTMLInputElement>('full-on-uncertain');
  if (fullFallback) fullFallback.disabled = !modesty.strictCoverage;
  const preset = document.querySelector<HTMLInputElement>(`input[value="${settings.preset}"][name="preset"]`);
  if (preset) preset.checked = true;
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-category]')) input.checked = modesty.categories.includes(input.value as Category);
  put('site-name', origin ? new URL(origin).host : t('noSite'));
  put('preset-description', t(`${settings.preset}Hint`));
  for (const [id, value] of Object.entries({
    sensitivity: modesty.sensitivity, padding: modesty.padding, audience: modesty.audience, language: settings.language, theme: settings.theme,
  })) {
    const control = field<HTMLInputElement | HTMLSelectElement>(id);
    if (control) control.value = String(value);
  }
  sliders();
  if (popup) showStatus(...latestStatus);
}

function showStatus(page: PageStatus | undefined, model: ModelStatus) {
  const numbers = new Intl.NumberFormat(root.lang);
  put('analyzed', numbers.format((page ?? emptyPage).analyzed));
  put('censored', numbers.format((page ?? emptyPage).censored));
  let title: MessageKey = 'enabledStatus';
  let detail: MessageKey = 'localOnly';
  let state = 'on';
  if (!preferences.settings.enabled) { state = 'off'; title = 'disabledStatus'; }
  else if (!origin) { state = 'off'; title = 'unsupportedSite'; }
  else if (!preferences.siteEnabled) { state = 'off'; title = 'siteOff'; }
  else if (!page) { state = 'off'; title = 'unsupportedSite'; detail = 'reloadPage'; }
  else if (model.state === 'loading') { state = 'loading'; title = 'loading'; detail = 'loadingHint'; }
  else if (model.state === 'error') { state = 'error'; title = 'error'; detail = 'errorHint'; }
  else if (page.pending) detail = 'working';
  else if (page.failures) detail = 'failures';
  else if (model.state === 'ready') detail = model.backend === 'webgpu' ? 'readyGpu' : 'readyCpu';
  const status = document.querySelector<HTMLElement>('.status');
  if (status) status.dataset.state = state;
  put('status-title', t(title));
  put('status-detail', t(detail));
}

async function poll() {
  if (readingStatus) return;
  readingStatus = true;
  try {
    latestStatus = await Promise.all([
      tabId === undefined ? undefined : extension.tabs.sendMessage(tabId, { type: 'page-status' }, { frameId: 0 }).catch(() => undefined),
      extension.runtime.sendMessage({ type: 'model-status' }).catch(() => ({ state: 'error' })),
    ]);
    showStatus(...latestStatus);
  } finally { readingStatus = false; }
}

async function refresh() {
  const revision = ++refreshRevision;
  const next = await settingsStore.read(origin);
  if (revision === refreshRevision) { preferences = next; render(); }
}

function save(action: Promise<void>, done?: MessageKey) {
  void action.then(() => refresh()).then(() => { if (done) put('settings-message', t(done)); }, () => {
    put('settings-message', t('savedError'));
    if (popup) put('status-detail', t('savedError'));
  });
}

async function changeModesty(command: ModestyCommand) {
  const saved = await extension.runtime.sendMessage({ type: 'modesty-settings', command });
  if (saved !== true) throw new Error('Could not save preference');
}

function toggled(id: string, update: (on: boolean) => Promise<void>) {
  const input = field<HTMLInputElement>(id);
  input?.addEventListener('change', () => save(update(input.checked)));
}

for (const id of ['sensitivity', 'padding'] as const) {
  const input = field<HTMLInputElement>(id);
  input?.addEventListener('input', sliders);
  input?.addEventListener('change', () => save(changeModesty({ action: id, value: Number(input.value) })));
}
toggled('enabled', (on) => settingsStore.write('enabled', on));
toggled('site-enabled', (on) => origin ? settingsStore.setSite(origin, on) : Promise.resolve());
toggled('full-image', (on) => changeModesty({ action: 'fullImage', value: on }));
toggled('conceal-failures', (on) => changeModesty({ action: 'concealFailures', value: on }));
toggled('strict-coverage', (on) => changeModesty({ action: 'strictCoverage', value: on }));
toggled('full-on-uncertain', (on) => changeModesty({ action: 'fullOnUncertain', value: on }));
toggled('backgrounds', (on) => settingsStore.write('backgrounds', on));
for (const input of document.querySelectorAll<HTMLInputElement>('input[name="preset"]')) {
  input.addEventListener('change', () => save(changeModesty({ action: 'preset', value: input.value as Preset })));
}
const audience = field<HTMLSelectElement>('audience');
audience?.addEventListener('change', () => save(changeModesty({ action: 'audience', value: audience.value as Audience })));
for (const id of ['language', 'theme'] as const) {
  const select = field<HTMLSelectElement>(id);
  select?.addEventListener('change', () => save(settingsStore.write(id, select.value as Settings[typeof id])));
}
field('reset-modesty')?.addEventListener('click', () => save(changeModesty({ action: 'reset' }), 'restored'));
field('open-settings')?.addEventListener('click', () => {
  const open = mobile ? extension.tabs.create({ url: extension.runtime.getURL('options.html') }) : extension.runtime.openOptionsPage();
  void open.catch(() => put('status-detail', t('savedError')));
});
media.addEventListener('change', applyAppearance);
extension.storage.onChanged.addListener((_changes, area) => { if (area === 'local') void refresh(); });

const categories = field('categories');
const invitationKey = 'community-invitation-seen';
const invitation = field('community-invitation');
const dismissInvitation = () => {
  if (invitation) invitation.hidden = true;
  void extension.storage.local.set({ [invitationKey]: true }).catch(() => put('settings-message', t('savedError')));
};
for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-external]')) {
  link.href = communityLinks[link.dataset.external as keyof typeof communityLinks];
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
}
field('join-invitation')?.addEventListener('click', dismissInvitation);
field('skip-community')?.addEventListener('click', dismissInvitation);
if (categories) {
  for (const [group, entries] of Object.entries(categoryGroups)) {
    const card = document.createElement('fieldset');
    card.className = 'category-card';
    const title = document.createElement('legend');
    title.dataset.t = group;
    card.append(title);
    for (const category of entries) {
      const row = document.createElement('div');
      row.className = 'category-row';
      const supported = supportedCategories.has(category);
      const label = document.createElement(supported ? 'label' : 'span');
      const name = document.createElement('span');
      name.dataset.t = category;
      if (label instanceof HTMLLabelElement) {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id = `category-${category}`;
        input.value = category;
        input.dataset.category = '';
        label.htmlFor = input.id;
        input.addEventListener('change', () => save(changeModesty({ action: 'category', category, value: input.checked })));
        label.append(input);
      } else row.classList.add('unavailable');
      label.append(name);
      row.append(label);
      const experimental = limbCategories.some((limb) => limb === category);
      if (!supported || experimental) {
        const state = document.createElement('span');
        state.className = 'category-state';
        state.id = `status-${category}`;
        state.dataset.t = experimental ? 'experimental' : 'unavailable';
        row.querySelector('input')?.setAttribute('aria-describedby', state.id);
        row.append(state);
      }
      card.append(row);
    }
    categories.append(card);
  }
}

if (popup) {
  const [tab] = await extension.tabs.query({ active: true, ...(mobile ? {} : { lastFocusedWindow: true }) }).catch(() => []);
  origin = webOrigin(tab?.url);
  tabId = tab?.id;
}
await refresh();
if (invitation) {
  const state = await extension.storage.local.get([invitationKey]).catch(() => ({ [invitationKey]: true }));
  invitation.hidden = state[invitationKey] === true;
}
if (popup) { void poll(); window.setInterval(() => { if (!document.hidden) void poll(); }, 750); }
