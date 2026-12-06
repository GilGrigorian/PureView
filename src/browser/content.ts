import { encodeBytes, ImageLimitError, maxBytes, readImageBytes } from '../core/image-bytes.ts';
import { maskPlan } from '../core/mask-plan.ts';
import { failureDisposition, partLevel, type Analysis, type Modesty } from '../core/protection.ts';
import { QueueFullError, WorkQueue } from '../core/queue.ts';
import { SourceRevision } from '../core/revision.ts';
import { defaults, webOrigin, type Settings } from '../core/settings.ts';
import { emptyPage, remoteImageUrl, type AnalysisResult, type ImageSource } from './messages.ts';
import { ImageMasks, clearBackground, paint, readBackground, renderBackground, type BackgroundInfo, type Surface } from './render.ts';
import { settingsStore } from './storage.ts';
import { extension, mobile } from './extension-api.ts';

type Entry = {
  element: HTMLElement;
  surface: Surface;
  revision: SourceRevision;
  background?: BackgroundInfo;
  result?: AnalysisResult;
  job?: string;
  controller?: AbortController;
  jobVisible?: boolean;
  retryAt: number;
  errors: number;
  near: boolean;
  countedMask: boolean;
  countedAnalysis: boolean;
  mask?: { analysis: Analysis; modesty: Modesty; plan: ReturnType<typeof maskPlan> };
};

const excluded = 'head, script, style, link, meta, title, template, noscript, source, track';
const queue = new WorkQueue(!mobile && navigator.hardwareConcurrency >= 8 ? 4 : 2, mobile ? 6 : 12);
const masks = new ImageMasks();
const tracked = new Map<HTMLElement, Entry>();
const near = new Set<Entry>();
const pendingScan = new Set<HTMLElement>();
const dirty = new Set<Entry>();
let activity = { ...emptyPage };
let settings: Settings = defaults;
let requiredParts = partLevel(settings.modesty);
let site: string | undefined;
let enabled = true;
let settingsRevision = 0;
let nextJob = 0;
const documentId = mobile ? crypto.getRandomValues(new Uint32Array(4)).join('-') : undefined;
let raf = 0;

function visible(element: HTMLElement): boolean {
  const bounds = element.getBoundingClientRect();
  return bounds.right > 0 && bounds.bottom > 0 && bounds.left < innerWidth && bounds.top < innerHeight;
}

async function loadSource(source: string, signal: AbortSignal): Promise<ImageSource | undefined> {
  if (source.length > maxBytes * 1.4 + 128) return;
  try {
    const url = new URL(source, document.baseURI);
    if (!['https:', 'http:', 'blob:', 'data:'].includes(url.protocol) || url.username || url.password) return;
    if (url.protocol === 'data:' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(source)) {
      const bytes = source.slice(source.indexOf(',') + 1);
      if (bytes.length <= Math.ceil(maxBytes / 3) * 4) return { bytes };
      return;
    }
    const response = await fetch(url, {
      credentials: 'same-origin', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
    const bytes = await readImageBytes(response);
    if (!mobile) return { bytes: encodeBytes(bytes) };
    return { bytes: bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer };
  } catch (error) {
    if (error instanceof ImageLimitError) return;
    if (!signal.aborted && remoteImageUrl(source, location.href)) return { url: source };
    if (mobile && !signal.aborted) throw error;
  }
}

function needsRetry(result: AnalysisResult | undefined) {
  if (result?.outcome === 'error') return true;
  const parts = result?.outcome === 'ok' ? result.analysis.parts : undefined;
  return !!parts?.transient && !!parts.uncertainFrom && requiredParts >= parts.uncertainFrom;
}

function display(entry: Entry) {
  if (!enabled || !entry.element.isConnected) return;
  const { element, surface, result } = entry;
  if (!result) { paint(element, surface, 'pending'); return; }
  if (mobile && needsRetry(result)) { paint(element, surface, entry.errors < 2 ? 'pending' : 'blocked'); return; }
  if (result.outcome !== 'ok') {
    paint(element, surface, failureDisposition(settings.modesty));
    return;
  }
  const { analysis } = result;
  if ((analysis.parts?.level ?? 0) < requiredParts) { paint(element, surface, 'pending'); return; }
  const { modesty } = settings;
  if (entry.mask?.analysis !== analysis || entry.mask.modesty !== modesty) {
    entry.mask = { analysis, modesty, plan: maskPlan(analysis, modesty) };
  }
  const { regions, full, padding } = entry.mask.plan;
  if (!regions.length && !full) {
    if (surface === 'image') masks.remove(element);
    else clearBackground(element);
    paint(element, surface, 'clear');
    return;
  }
  const censored = element instanceof HTMLImageElement
    ? masks.render(element, regions, padding, full)
    : !!entry.background && renderBackground(element, entry.background, analysis, regions, padding, full);
  if (censored && !entry.countedMask) { entry.countedMask = true; activity.censored++; }
}

function setSource(entry: Entry, source: string, force = false) {
  if (!entry.revision.replace(source, force)) return;
  if (entry.surface === 'image') masks.remove(entry.element);
  else clearBackground(entry.element);
  entry.result = undefined;
  entry.mask = undefined;
  entry.job = undefined;
  entry.controller = undefined;
  entry.retryAt = 0;
  entry.errors = 0;
  entry.countedMask = false;
  entry.countedAnalysis = false;
  display(entry);
}

function addEntry(element: HTMLElement, surface: Surface): Entry {
  const entry = { element, surface, revision: new SourceRevision(), near: false, countedMask: false, countedAnalysis: false, retryAt: 0, errors: 0 };
  tracked.set(element, entry);
  intersection.observe(element);
  viewport?.observe(element);
  resize.observe(element);
  paint(element, surface, 'pending');
  return entry;
}

function forget(entry: Entry) {
  setSource(entry, '', true);
  paint(entry.element, entry.surface, undefined);
  intersection.unobserve(entry.element);
  viewport?.unobserve(entry.element);
  resize.unobserve(entry.element);
  near.delete(entry);
  tracked.delete(entry.element);
  dirty.delete(entry);
}

function inspect(element: HTMLElement, render: boolean) {
  if (!enabled || !element.isConnected) return;
  let entry = tracked.get(element);
  if (element instanceof HTMLImageElement) {
    entry ??= addEntry(element, 'image');
    const source = element.currentSrc;
    setSource(entry, source);
    if (!source && element.complete && (element.getAttribute('src') || element.getAttribute('srcset'))) {
      if (!entry.result) { entry.result = { outcome: 'unsupported' }; activity.failures++; }
      display(entry);
    }
  } else if (settings.backgrounds && !element.closest(excluded)) {
    const background = readBackground(element);
    if (!background) { if (entry) forget(entry); return; }
    entry ??= addEntry(element, 'background');
    render ||= !!entry.background && Object.keys(background).some((key) => {
      const field = key as keyof BackgroundInfo;
      return background[field] !== entry?.background?.[field];
    });
    entry.background = background;
    setSource(entry, background.source || background.image);
    if (!background.source && !entry.result) {
      entry.result = { outcome: 'unsupported' };
      activity.failures++;
      render = true;
    }
  }
  if (!entry) return;
  if (render && entry.result) display(entry);
  if (entry.near) schedule(entry);
}

function schedule(entry: Entry) {
  const { element, revision } = entry;
  if (!enabled || document.hidden || !entry.near || !revision.source || !element.isConnected) return;
  if (entry.result?.outcome === 'unsupported') return;
  if (entry.result?.outcome === 'error' && (entry.errors >= 2 || Date.now() < entry.retryAt)) return;
  if (entry.result?.outcome === 'ok' && (entry.result.analysis.parts?.level ?? 0) >= requiredParts) {
    const parts = entry.result.analysis.parts;
    if (!parts?.transient || !parts.uncertainFrom || requiredParts < parts.uncertainFrom || entry.errors >= 2 || Date.now() < entry.retryAt) return;
  }
  if (element instanceof HTMLImageElement && !element.complete) return;
  const onScreen = visible(element);
  if (entry.job) {
    if (onScreen && !entry.jobVisible) {
      entry.jobVisible = true;
      queue.reprioritize(entry.job, 0);
      void extension.runtime.sendMessage({ type: 'prioritize-image', id: entry.job, document: documentId }).catch(() => undefined);
    }
    return;
  }
  const id = String(++nextJob);
  const { signal: revisionSignal, current } = revision.attempt();
  const controller = new AbortController();
  const signal = AbortSignal.any([revisionSignal, controller.signal]);
  const source = revision.source;
  const requestedParts = requiredParts;
  const previous = entry.result;
  entry.job = id;
  entry.controller = controller;
  entry.jobVisible = onScreen;
  const cancel = () => { void extension.runtime.sendMessage({ type: 'cancel-image', id, document: documentId }).catch(() => undefined); };
  void queue.submit(id, onScreen ? 0 : 1, signal, async (): Promise<AnalysisResult> => {
    if (element instanceof HTMLImageElement && !element.naturalWidth) return { outcome: 'unsupported' };
    const data = await loadSource(source, signal);
    signal.throwIfAborted();
    if (!data) return { outcome: 'unsupported' };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      return await extension.runtime.sendMessage({ type: 'analyze-image', source: data, id, document: documentId, visible: visible(element) });
    } finally { signal.removeEventListener('abort', cancel); }
  }).catch((error: unknown): AnalysisResult => ({ outcome: error instanceof QueueFullError ? 'busy' : 'error' }))
    .then((result) => {
      if (signal.aborted || !current() || !enabled || !element.isConnected) return;
      if (element instanceof HTMLImageElement && element.currentSrc !== source) { inspect(element, false); return; }
      if (entry.surface === 'background') {
        const latest = readBackground(element);
        if (latest?.source !== source) { inspect(element, false); return; }
        entry.background = latest;
      }
      if (!result || result.outcome === 'busy') return;
      if (result.outcome === 'ok' && element instanceof HTMLImageElement) {
        const expected = element.naturalWidth / element.naturalHeight;
        if (Math.abs(Math.log(expected / (result.analysis.width / result.analysis.height))) > .025) result = { outcome: 'unsupported' };
      }
      if (result.outcome !== 'ok' && previous?.outcome === 'ok' && (!mobile || result.outcome !== 'error')) {
        const known = previous.analysis.parts;
        const knownLevel = known?.level ?? 0;
        if (requestedParts > knownLevel) {
          result = { outcome: 'ok', analysis: { ...previous.analysis, parts: {
            level: requestedParts, regions: known?.regions ?? [], uncertainFrom: known?.uncertainFrom ?? (knownLevel === 0 ? 1 : knownLevel === 1 ? 2 : 3),
            transient: result.outcome === 'error',
          } } };
        }
      }
      entry.result = result;
      const transient = result.outcome === 'error' || (result.outcome === 'ok' && result.analysis.parts?.transient);
      if (transient) {
        entry.errors++;
        entry.retryAt = Date.now() + 5_500;
      } else entry.errors = 0;
      if (result.outcome === 'ok' && !entry.countedAnalysis) { entry.countedAnalysis = true; activity.analyzed++; }
      if (result.outcome === 'unsupported' || (transient && entry.errors === 2)) activity.failures++;
      display(entry);
    }).finally(() => {
      if (entry.job === id) {
        entry.job = undefined;
        entry.controller = undefined;
      }
    });
}

const intersection = new IntersectionObserver((entries) => {
  const arrived: Entry[] = [];
  for (const { target, isIntersecting } of entries) {
    const entry = tracked.get(target as HTMLElement);
    if (!entry) continue;
    entry.near = isIntersecting;
    if (isIntersecting) { near.add(entry); arrived.push(entry); }
    else { near.delete(entry); entry.controller?.abort(); }
  }
  const order = arrived.map((entry) => ({ entry, priority: visible(entry.element) ? 0 : 1 }));
  order.sort((a, b) => a.priority - b.priority);
  for (const { entry } of order) inspect(entry.element, true);
}, { rootMargin: '300px' });

const viewport = mobile ? new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const entry = tracked.get(target as HTMLElement);
    if (entry && isIntersecting) schedule(entry);
  }
}) : undefined;

const resize = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const entry = tracked.get(target as HTMLElement);
    if (entry) dirty.add(entry);
  }
  requestScan();
});

function requestScan() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    for (const entry of dirty) inspect(entry.element, true);
    dirty.clear();
    let budget = 160;
    for (const element of pendingScan) {
      pendingScan.delete(element);
      inspect(element, true);
      if (--budget === 0) break;
    }
    if (pendingScan.size) requestScan();
  });
}

function scanTree(node: Element) {
  if (node instanceof HTMLElement) pendingScan.add(node);
  for (const child of node.querySelectorAll(settings.backgrounds ? '*' : 'img')) {
    if (child instanceof HTMLElement) pendingScan.add(child);
  }
  requestScan();
}

const styleParser = document.createElement('i').style;
function authorStyle(style: string | null): string {
  styleParser.cssText = style ?? '';
  for (const property of Array.from(styleParser)) {
    if (property.startsWith('--pureview-')) styleParser.removeProperty(property);
  }
  return styleParser.cssText;
}
const observer = new MutationObserver((mutations) => {
  let removed = false;
  for (const mutation of mutations) {
    const target = mutation.target;
    if (target instanceof SVGElement) continue;
    if (mutation.type === 'childList') {
      removed ||= mutation.removedNodes.length > 0;
      if (target instanceof HTMLPictureElement) invalidateImage(target.querySelector('img'));
      if (target instanceof HTMLStyleElement && document.documentElement) scanTree(document.documentElement);
      for (const node of mutation.addedNodes) if (node instanceof HTMLElement) scanTree(node);
    } else if (target instanceof Element) {
      const name = mutation.attributeName;
      if (name === 'style' && authorStyle(mutation.oldValue) === authorStyle(target.getAttribute('style'))) continue;
      if (target instanceof HTMLImageElement && ['src', 'srcset', 'sizes', 'crossorigin'].includes(name ?? '')) invalidateImage(target);
      else if (target instanceof HTMLSourceElement) invalidateImage(target.closest('picture')?.querySelector('img') ?? null);
      else if (target instanceof HTMLElement) scanTree(target);
    }
  }
  if (removed) {
    for (const entry of tracked.values()) if (!entry.element.isConnected) forget(entry);
  }
});

function invalidateImage(image: HTMLImageElement | null) {
  if (!image) return;
  const entry = tracked.get(image);
  if (entry) setSource(entry, '', true);
  pendingScan.add(image);
  requestScan();
}

function imageEvent(event: Event) {
  const target = event.target;
  if (!enabled) return;
  if (target instanceof HTMLLinkElement && target.relList.contains('stylesheet')) {
    scanTree(document.documentElement);
  } else if (target instanceof HTMLImageElement) {
    invalidateImage(target);
    inspect(target, true);
  }
}

async function refreshSettings() {
  const revision = ++settingsRevision;
  const next = await settingsStore.read(site).catch(() => undefined);
  if (!next || revision !== settingsRevision) return;
  settings = next.settings;
  requiredParts = partLevel(settings.modesty);
  enabled = settings.enabled && next.siteEnabled;
  document.documentElement?.toggleAttribute('data-pureview-off', !enabled);
  if (!enabled) {
    observer.disconnect();
    for (const entry of tracked.values()) forget(entry);
    pendingScan.clear();
    activity = { ...emptyPage };
    observeUntilRoot();
    return;
  }
  for (const entry of tracked.values()) {
    if (entry.surface === 'background' && !settings.backgrounds) forget(entry);
    else {
      display(entry);
      if (entry.near) schedule(entry);
    }
  }
  start();
}

function observeUntilRoot() {
  if (document.documentElement) return;
  const bootstrap = new MutationObserver(() => {
    if (!document.documentElement) return;
    bootstrap.disconnect();
    if (!enabled) document.documentElement.setAttribute('data-pureview-off', '');
  });
  bootstrap.observe(document, { childList: true });
}

function start() {
  observer.observe(document, {
    subtree: true, childList: true, attributes: true, attributeOldValue: true,
    attributeFilter: ['src', 'srcset', 'sizes', 'media', 'type', 'crossorigin', 'class', 'id', 'style', 'width', 'height'],
  });
  if (document.documentElement) scanTree(document.documentElement);
}

document.addEventListener('load', imageEvent, true);
document.addEventListener('error', imageEvent, true);
function retryNear() {
  for (const entry of near) {
    if (!needsRetry(entry.result)) continue;
    entry.errors = 0;
    entry.retryAt = 0;
    display(entry);
    schedule(entry);
  }
}

if (mobile) window.addEventListener('online', retryNear);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    for (const entry of near) entry.controller?.abort();
  } else {
    if (mobile) retryNear();
    for (const entry of near) if (visible(entry.element)) inspect(entry.element, false);
    for (const entry of near) schedule(entry);
  }
});
window.addEventListener('resize', () => { if (enabled && document.documentElement) scanTree(document.documentElement); });
window.addEventListener('pagehide', () => { for (const entry of tracked.values()) forget(entry); });
window.addEventListener('pageshow', () => { if (enabled) start(); });
let renderedUrl = location.href;
window.setInterval(() => {
  if (!enabled || document.hidden) return;
  const navigated = renderedUrl !== location.href;
  renderedUrl = location.href;
  for (const entry of near) inspect(entry.element, navigated);
}, 400);

extension.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id === extension.runtime.id && sender.url === extension.runtime.getURL('popup.html') && message?.type === 'page-status') {
    reply({ ...activity, pending: [...near].filter((entry) => !!entry.job).length });
  }
});
extension.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const needsRefresh = Object.keys(changes).some((key) => key !== 'setting:language' && key !== 'setting:theme'
    && (!key.startsWith('disabled-site:') || key === `disabled-site:${site}`));
  if (needsRefresh) void refreshSettings();
});
start();
void (async () => {
  site = window === window.top ? location.origin : await extension.runtime.sendMessage({ type: 'page-site' }).catch(() => undefined);
  site = webOrigin(site) ?? location.origin;
  await refreshSettings();
})();
