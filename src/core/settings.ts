import { presets, supportedCategories, type Category, type Modesty, type Preset } from './protection.ts';

export type Settings = {
  enabled: boolean;
  backgrounds: boolean;
  language: 'en' | 'he' | 'ar';
  theme: 'system' | 'light' | 'dark';
  preset: Preset;
  modesty: Modesty;
  custom?: Modesty;
};

export const defaults: Settings = {
  enabled: true, preset: 'religious', modesty: presets.religious,
  backgrounds: true, language: 'en', theme: 'system',
};
type GeneralKey = 'enabled' | 'backgrounds' | 'language' | 'theme';
const generalKeys: GeneralKey[] = ['enabled', 'backgrounds', 'language', 'theme'];
const legacyKeys = ['preset', 'padding', 'sensitivity', 'fullImage'];
const profileKey = 'modesty-profile';

export interface SettingsStorage {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

const settingsKey = (key: string) => `setting:${key}`;
const siteKey = (origin: string) => `disabled-site:${origin}`;
const integer = (value: unknown, fallback: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(0, value))) : fallback;

function readModesty(value: unknown, fallback: Modesty): Modesty {
  if (!value || typeof value !== 'object') return fallback;
  const entry = value as Record<string, unknown>;
  const categories = Array.isArray(entry.categories)
    ? [...new Set(entry.categories.filter((category): category is Category => typeof category === 'string' && supportedCategories.has(category as Category)))]
    : fallback.categories;
  return {
    categories,
    audience: entry.audience === 'women' || entry.audience === 'men' ? entry.audience : 'everyone',
    sensitivity: integer(entry.sensitivity, fallback.sensitivity, 100),
    padding: integer(entry.padding, fallback.padding, 40),
    fullImage: typeof entry.fullImage === 'boolean' ? entry.fullImage : fallback.fullImage,
    concealFailures: typeof entry.concealFailures === 'boolean' ? entry.concealFailures : fallback.concealFailures,
    strictCoverage: entry.strictCoverage === true,
    fullOnUncertain: entry.fullOnUncertain === true,
  };
}

export function decodeSettings(input: Record<string, unknown>): Settings {
  const v = (key: string) => input[settingsKey(key)];
  const theme = v('theme');
  const raw = input[profileKey];
  const profile = raw && typeof raw === 'object' ? raw as Record<string, unknown> : undefined;
  const previousPreset = profile?.preset ?? v('preset');
  const builtin = previousPreset === 'basic' || previousPreset === 'strict' ? previousPreset : 'religious';
  const fallback = presets[builtin];
  const legacySensitivity = integer(v('sensitivity'), 50, 100);
  const legacyPadding = v('padding');
  const legacyFull = v('fullImage') === true;
  let custom = profile?.custom ? readModesty(profile.custom, fallback) : undefined;
  let preset: Preset = previousPreset === 'custom' ? 'custom' : builtin;
  if (!profile && (legacySensitivity !== 50 || typeof legacyPadding === 'number' || legacyFull)) {
    custom = readModesty({ sensitivity: fallback.sensitivity + (legacySensitivity - 50) * (.003 / .0054), padding: legacyPadding, fullImage: legacyFull }, fallback);
    preset = 'custom';
  }
  return {
    enabled: v('enabled') !== false,
    preset,
    modesty: preset === 'custom' ? custom ?? fallback : fallback,
    ...(custom ? { custom } : {}),
    backgrounds: v('backgrounds') !== false,
    language: v('language') === 'he' ? 'he' : v('language') === 'ar' ? 'ar' : 'en',
    theme: theme === 'light' || theme === 'dark' ? theme : 'system',
  };
}

export function webOrigin(url: string | undefined): string | undefined {
  if (!url) return;
  try {
    const { protocol, origin } = new URL(url);
    if (protocol === 'https:' || protocol === 'http:') return origin;
  } catch { return; }
}

export class SettingsStore {
  constructor(private readonly storage: SettingsStorage, private readonly lock = (work: () => Promise<void>) => work()) {}

  async read(origin?: string): Promise<{ settings: Settings; siteEnabled: boolean }> {
    const keys = [...generalKeys, ...legacyKeys].map(settingsKey).concat(profileKey);
    if (origin) keys.push(siteKey(origin));
    const values = await this.storage.get(keys);
    return { settings: decodeSettings(values), siteEnabled: !origin || values[siteKey(origin)] !== true };
  }

  write<K extends GeneralKey>(key: K, value: Settings[K]): Promise<void> {
    return this.storage.set({ [settingsKey(key)]: value });
  }

  choosePreset(preset: Preset): Promise<void> {
    return this.lock(async () => {
      const { settings } = await this.read();
      const custom = settings.custom ?? (preset === 'custom' ? settings.modesty : undefined);
      await this.storage.set({ [profileKey]: custom ? { preset, custom } : { preset } });
    });
  }

  updateModesty(update: Partial<Modesty> | ((current: Modesty) => Partial<Modesty>)): Promise<void> {
    return this.lock(async () => {
      const { settings: { modesty } } = await this.read();
      const changes = typeof update === 'function' ? update(modesty) : update;
      await this.storage.set({ [profileKey]: { preset: 'custom', custom: { ...modesty, ...changes } } });
    });
  }

  resetModesty(): Promise<void> {
    return this.lock(() => this.storage.set({ [profileKey]: { preset: defaults.preset } }));
  }

  setSite(origin: string, enabled: boolean): Promise<void> {
    if (webOrigin(origin) !== origin) return Promise.reject(new Error('Invalid site origin'));
    return enabled ? this.storage.remove(siteKey(origin)) : this.storage.set({ [siteKey(origin)]: true });
  }
}
