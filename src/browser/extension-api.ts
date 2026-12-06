export const extension = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome;

declare const __PUREVIEW_MOBILE__: boolean;
export const mobile = typeof __PUREVIEW_MOBILE__ !== 'undefined' && __PUREVIEW_MOBILE__;
