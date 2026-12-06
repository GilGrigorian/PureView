import type { InferenceTransport } from './inference-protocol.ts';

const offscreen = 'offscreen.html';
let creating: Promise<void> | undefined;

async function existingDocument() {
  return (await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT], documentUrls: [chrome.runtime.getURL(offscreen)],
  })).length > 0;
}

async function ensureDocument() {
  creating ??= (async () => {
    if (await existingDocument()) return;
    await chrome.offscreen.createDocument({
      url: offscreen, reasons: [chrome.offscreen.Reason.BLOBS],
      justification: 'Decode image blobs for on-device ONNX inference in a single shared runtime.',
    });
  })().finally(() => { creating = undefined; });
  await creating;
}

export const inference: InferenceTransport = {
  async analyze(scan, signal) {
    await ensureDocument();
    signal.throwIfAborted();
    return chrome.runtime.sendMessage({ target: 'inference', ...scan });
  },
  async status() {
    if (await existingDocument()) return chrome.runtime.sendMessage({ target: 'inference', type: 'status' });
    return { state: creating ? 'loading' : 'idle' };
  },
  control(command) {
    void chrome.runtime.sendMessage({ target: 'inference', ...command }).catch(() => undefined);
  },
};
