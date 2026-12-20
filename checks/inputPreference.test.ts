import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { readInputMethod, saveInputMethod } from '../src/audio/inputPreference.ts';

const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setStorage(descriptor: PropertyDescriptor): void {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
}

function createFakeStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  return { data, storage };
}

afterEach(() => {
  if (originalDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
  } else {
    delete (globalThis as Record<string, unknown>).localStorage;
  }
});

test('opts in, changes, and forgets preference under one sonicmambo key', () => {
  const { data, storage } = createFakeStorage();
  setStorage({ value: storage, writable: true });

  assert.equal(readInputMethod(), null);
  assert.equal(data.size, 0);

  assert.equal(saveInputMethod('mic'), true);
  assert.equal(readInputMethod(), 'mic');
  assert.equal(data.size, 1);
  const [key] = [...data.keys()];
  assert.match(key, /^sonicmambo\./);

  assert.equal(saveInputMethod('interface'), true);
  assert.equal(readInputMethod(), 'interface');
  assert.deepEqual([...data.keys()], [key]);

  assert.equal(saveInputMethod(null), true);
  assert.equal(readInputMethod(), null);
  assert.equal(data.size, 0);
});

test('ignores invalid stored values and rejects invalid saves', () => {
  const { data, storage } = createFakeStorage();
  setStorage({ value: storage, writable: true });

  assert.equal(saveInputMethod('mic'), true);
  const [key] = [...data.keys()];

  data.set(key, 'bluetooth');
  assert.equal(readInputMethod(), null);

  data.set(key, '');
  assert.equal(readInputMethod(), null);

  assert.equal(saveInputMethod('usb' as never), false);
  assert.equal(data.get(key), '');
});

test('tolerates missing, throwing, and failing storage', () => {
  setStorage({ value: undefined, writable: true });
  assert.equal(readInputMethod(), null);
  assert.equal(saveInputMethod('mic'), false);
  assert.equal(saveInputMethod(null), false);

  setStorage({
    get() {
      throw new Error('blocked');
    },
  });
  assert.equal(readInputMethod(), null);
  assert.equal(saveInputMethod('interface'), false);

  setStorage({
    value: {
      getItem: () => {
        throw new Error('read fail');
      },
      setItem: () => {
        throw new Error('write fail');
      },
      removeItem: () => {
        throw new Error('remove fail');
      },
    },
    writable: true,
  });
  assert.equal(readInputMethod(), null);
  assert.equal(saveInputMethod('mic'), false);
  assert.equal(saveInputMethod(null), false);
});
