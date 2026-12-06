import { SettingsStore } from '../core/settings.ts';
import { extension } from './extension-api.ts';

let changes = Promise.resolve();
export const settingsStore = new SettingsStore(extension.storage.local, (work) => {
  // These modifications are only executed by the background context.
  const next = changes.then(work);
  changes = next.catch(() => undefined);
  return next;
});
