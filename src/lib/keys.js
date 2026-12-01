// Credentials a viewer enters in Ajustes, for a deployment without server-side keys (e.g. Vercel).
// They live only in this browser: sessionStorage by default (gone when the tab closes), localStorage only if the
// viewer asks to remember them. Each call sends the key in the X-Provider-Key header to this app's own proxy
// (/api/<provider>/…), which forwards it to the provider and never stores it.
// Locally, with .env.local, nothing needs to be entered: the Vite proxy adds the server key.

export const PROVIDERS = ['openai', 'jev'];
const KEY = (provider) => `scoring-lab:key:${provider}`;
const listeners = new Set();

function read(storage, provider) {
  try {
    return storage.getItem(KEY(provider)) || null;
  } catch {
    return null;
  }
}

export function getUserKey(provider) {
  if (typeof window === 'undefined') return null;
  return read(window.sessionStorage, provider) ?? read(window.localStorage, provider);
}

export function isRemembered(provider) {
  if (typeof window === 'undefined') return false;
  return Boolean(read(window.localStorage, provider));
}

export function setUserKey(provider, value, remember = false) {
  const key = String(value ?? '').trim();
  try {
    window.sessionStorage.removeItem(KEY(provider));
    window.localStorage.removeItem(KEY(provider));
    if (key) (remember ? window.localStorage : window.sessionStorage).setItem(KEY(provider), key);
  } catch {
    // Storage blocked: the key can't be kept; the caller sees it as not saved.
  }
  listeners.forEach((fn) => fn());
  return Boolean(getUserKey(provider));
}

export function onKeysChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// "sk-…abcd" style preview, so the person can tell which key is active without showing it.
export function maskKey(key) {
  if (!key) return '';
  return key.length <= 8 ? '••••' : `${key.slice(0, 3)}…${key.slice(-4)}`;
}

// Every provider call goes through here, so a user key (when there is one) always travels the same way.
export function providerFetch(provider, path, init = {}) {
  const key = getUserKey(provider);
  const headers = { ...(init.headers ?? {}), ...(key ? { 'X-Provider-Key': key } : {}) };
  return fetch(`/api/${provider}/${path}`, { ...init, headers });
}
