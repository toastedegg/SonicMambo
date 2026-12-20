export type InputMethod = 'mic' | 'interface';

const STORAGE_KEY = 'sonicmambo.inputMethod';

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readInputMethod(): InputMethod | null {
  try {
    const value = getStorage()?.getItem(STORAGE_KEY);
    return value === 'mic' || value === 'interface' ? value : null;
  } catch {
    return null;
  }
}

export function saveInputMethod(method: InputMethod | null): boolean {
  try {
    const storage = getStorage();
    if (!storage) return false;
    if (method === null) {
      storage.removeItem(STORAGE_KEY);
      return true;
    }
    if (method !== 'mic' && method !== 'interface') return false;
    storage.setItem(STORAGE_KEY, method);
    return true;
  } catch {
    return false;
  }
}
