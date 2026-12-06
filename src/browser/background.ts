import { webOrigin } from '../core/settings.ts';
import { partLevel, supportedCategories, type Category } from '../core/protection.ts';
import { validId, validSource, type AnalysisResult } from './messages.ts';
import { settingsStore } from './storage.ts';
import { extension, mobile } from './extension-api.ts';
import type { InferenceTransport } from './inference-protocol.ts';

function trustedUi(sender: chrome.runtime.MessageSender): boolean {
  return ['popup.html', 'options.html'].some((path) => sender.url === extension.runtime.getURL(path));
}

async function applyModesty(command: unknown): Promise<void> {
  if (!command || typeof command !== 'object' || !('action' in command)) throw new Error('Invalid setting');
  const value = 'value' in command ? command.value : undefined;
  switch (command.action) {
    case 'preset':
      if (value === 'basic' || value === 'religious' || value === 'strict' || value === 'custom') return settingsStore.choosePreset(value);
      break;
    case 'audience':
      if (value === 'everyone' || value === 'women' || value === 'men') return settingsStore.updateModesty({ audience: value });
      break;
    case 'sensitivity':
    case 'padding':
      if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= (command.action === 'padding' ? 40 : 100)) {
        return settingsStore.updateModesty({ [command.action]: value });
      }
      break;
    case 'fullImage':
    case 'concealFailures':
    case 'strictCoverage':
    case 'fullOnUncertain':
      if (typeof value === 'boolean') return settingsStore.updateModesty({ [command.action]: value });
      break;
    case 'category': {
      const category = 'category' in command ? command.category as Category : undefined;
      if (typeof value === 'boolean' && category && supportedCategories.has(category)) {
        return settingsStore.updateModesty(({ categories }) => ({ categories: value
          ? [...new Set([...categories, category])] : categories.filter((key) => key !== category) }));
      }
      break;
    }
    case 'reset': return settingsStore.resetModesty();
  }
  throw new Error('Invalid setting');
}

export function registerBackground(inference: InferenceTransport, capacity: number) {
  const active = new Map<string, AbortController>();
  extension.tabs.onRemoved.addListener((tabId) => {
    for (const [id, controller] of active) if (id.startsWith(`${tabId}/`)) controller.abort();
  });
  extension.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== extension.runtime.id || !message || typeof message !== 'object') return;
    if (message.type === 'modesty-settings' && trustedUi(sender)) {
      void applyModesty(message.command).then(() => reply(true), () => reply(false));
      return true;
    }
    if (message.type === 'model-status' && trustedUi(sender)) {
      void inference.status().then(reply, () => reply({ state: 'error' }));
      return true;
    }
    const tab = sender.tab;
    const frameUrl = sender.url ?? '';
    const site = webOrigin(tab?.url) ?? webOrigin(frameUrl);
    if (tab?.id === undefined || !webOrigin(frameUrl) || !site) return;
    if (message.type === 'page-site') { reply(site); return; }
    if (!validId(message.id)) return;
    const documentId = sender.documentId ?? (validId(message.document) ? message.document : undefined);
    if (!documentId) return;
    const id = `${tab.id}/${sender.frameId ?? 0}/${documentId}/${message.id}`;
    if (message.type === 'cancel-image') {
      active.get(id)?.abort();
      reply(true);
      return;
    }
    if (message.type === 'prioritize-image' && tab.active && active.has(id)) {
      inference.control({ type: 'prioritize', id });
      return;
    }
    if (message.type !== 'analyze-image' || !validSource(message.source, frameUrl, mobile) || active.has(id)) return;
    if (active.size >= capacity) { reply({ outcome: 'busy' }); return; }
    const controller = new AbortController();
    active.set(id, controller);
    const cancel = () => inference.control({ type: 'cancel', id });
    controller.signal.addEventListener('abort', cancel, { once: true });
    void (async (): Promise<AnalysisResult> => {
      const { settings, siteEnabled } = await settingsStore.read(site);
      if (!settings.enabled || !siteEnabled || controller.signal.aborted) return { outcome: 'unsupported' };
      return inference.analyze({
        type: 'analyze', id, source: message.source, priority: tab.active ? (message.visible === true ? 0 : 1) : 2,
        parts: partLevel(settings.modesty),
      }, controller.signal);
    })().then(reply, () => reply({ outcome: 'error' })).finally(() => {
      active.delete(id);
      controller.signal.removeEventListener('abort', cancel);
    });
    return true;
  });
}
