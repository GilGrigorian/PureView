import { dispatchInference } from './inference.ts';
import { extension } from './extension-api.ts';

extension.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== extension.runtime.id || sender.tab || sender.url !== extension.runtime.getURL('background.js')
    || message?.target !== 'inference') return;
  const result = dispatchInference(message);
  if (result instanceof Promise) { void result.then(reply); return true; }
  if (result) reply(result);
});
