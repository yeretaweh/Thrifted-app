import { DestroyRef, effect, inject, signal, untracked, WritableSignal } from '@angular/core';

const PREFIX = 'taweh_';

export function readStore<T>(key: string, fallback: T, store: Storage = localStorage): T {
  try {
    const raw = store.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Returns false when the write failed (storage full or disabled). */
export function writeStore<T>(key: string, value: T, store: Storage = localStorage): boolean {
  try {
    store.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStore(key: string, store: Storage = localStorage): void {
  try {
    store.removeItem(PREFIX + key);
  } catch {
    // Ignore — nothing to clean up.
  }
}

/** Every stored key that starts with `prefix` (without the app prefix). */
export function storeKeys(prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX + prefix)) keys.push(k.slice(PREFIX.length));
  }
  return keys;
}

/**
 * A signal hydrated from localStorage, written back on every change, and kept
 * in sync when another tab changes the same key. Must be created in an
 * injection context (e.g. a service field initialiser).
 */
export function persistedSignal<T>(key: string, fallback: T): WritableSignal<T> {
  const s = signal<T>(readStore(key, fallback));
  effect(() => writeStore(key, s()));
  listenForOtherTabs((changed) => changed === PREFIX + key && s.set(readStore(key, fallback)));
  return s;
}

/**
 * Like persistedSignal, but the storage key depends on another signal (e.g. the
 * signed-in user), so each account gets its own bag or wishlist.
 */
export function scopedSignal<T>(key: () => string, fallback: T): WritableSignal<T> {
  let currentKey = untracked(key);
  const s = signal<T>(readStore(currentKey, fallback));
  effect(() => {
    const k = key();
    if (k !== currentKey) {
      currentKey = k;
      s.set(readStore(k, fallback));
    }
  });
  effect(() => {
    const value = s();
    writeStore(untracked(() => currentKey), value);
  });
  listenForOtherTabs((changed) => changed === PREFIX + currentKey && s.set(readStore(currentKey, fallback)));
  return s;
}

function listenForOtherTabs(onChange: (key: string | null) => void): void {
  const handler = (e: StorageEvent) => e.storageArea === localStorage && onChange(e.key);
  window.addEventListener('storage', handler);
  inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', handler));
}
