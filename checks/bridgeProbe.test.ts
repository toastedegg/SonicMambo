import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { asioBridgeClient } from '../src/audio/asioBridgeClient.ts';

interface ScheduledTimer {
  id: number;
  at: number;
  interval: number | null;
  fn: () => void;
  cleared: boolean;
}

class FakeClock {
  now = 0;
  private nextId = 1;
  private timers = new Map<number, ScheduledTimer>();
  delays: number[] = [];

  setTimeout = (fn: () => void, ms = 0): number => {
    const id = this.nextId++;
    this.delays.push(ms);
    this.timers.set(id, { id, at: this.now + ms, interval: null, fn, cleared: false });
    return id;
  };

  clearTimeout = (id: number): void => {
    const t = this.timers.get(id);
    if (t) {
      t.cleared = true;
      this.timers.delete(id);
    }
  };

  setInterval = (fn: () => void, ms = 0): number => {
    const id = this.nextId++;
    this.timers.set(id, { id, at: this.now + ms, interval: ms, fn, cleared: false });
    return id;
  };

  clearInterval = (id: number): void => {
    this.clearTimeout(id);
  };

  pendingDelays(): number[] {
    return [...this.timers.values()]
      .filter((t) => !t.cleared && t.interval === null)
      .map((t) => t.at - this.now);
  }

  async advanceBy(ms: number): Promise<void> {
    const target = this.now + ms;
    while (true) {
      let next: ScheduledTimer | null = null;
      for (const timer of this.timers.values()) {
        if (timer.cleared || timer.at > target) continue;
        if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) {
          next = timer;
        }
      }
      if (!next) break;
      this.now = next.at;
      if (next.interval === null) {
        this.timers.delete(next.id);
      } else {
        next.at = this.now + next.interval;
      }
      next.fn();
      await flushMicrotasks();
    }
    this.now = target;
    await flushMicrotasks();
  }
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
  aborted: boolean;
  resolve: (resp: { ok: boolean; json?: () => unknown }) => void;
  reject: (err: Error) => void;
}

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  binaryType = 'blob';
  readyState = FakeWebSocket.CONNECTING;
  closeCalls = 0;
  sent: string[] = [];

  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    if (wsFactoryHook) {
      wsFactoryHook(this);
    }
    createdSockets.push(this);
  }

  close(): void {
    this.closeCalls++;
    this.readyState = FakeWebSocket.CLOSED;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  emitOpen(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.({} as Event);
  }

  emitMessage(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  emitError(): void {
    this.onerror?.({} as Event);
  }

  emitClose(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({} as CloseEvent);
  }
}

let clock: FakeClock;
let fetchCalls: FetchCall[] = [];
let fetchHandler: (call: FetchCall, index: number) => void;
let createdSockets: FakeWebSocket[] = [];
let wsFactoryHook: ((ws: FakeWebSocket) => void) | null = null;

const origWindow = globalThis.window;
const origFetch = globalThis.fetch;
const origWebSocket = globalThis.WebSocket;

function resetClientSockets(): void {
  for (const ws of createdSockets) {
    if (ws.readyState !== FakeWebSocket.CLOSED) {
      ws.emitClose();
    }
  }
}

describe('asioBridgeClient bounded race-safe probing', () => {
  beforeEach(() => {
    clock = new FakeClock();
    fetchCalls = [];
    createdSockets = [];
    wsFactoryHook = null;
    fetchHandler = (call) =>
      call.resolve({ ok: true, json: () => ({ type: 'status', protocol: 2, pairingRequired: true }) });

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        setTimeout: clock.setTimeout,
        clearTimeout: clock.clearTimeout,
        setInterval: clock.setInterval,
        clearInterval: clock.clearInterval,
      },
    });

    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      writable: true,
      value: (url: string, init?: RequestInit) =>
        new Promise<{ ok: boolean }>((resolve, reject) => {
          const call: FetchCall = { url, init, aborted: false, resolve, reject };
          init?.signal?.addEventListener('abort', () => {
            call.aborted = true;
          });
          fetchCalls.push(call);
          fetchHandler(call, fetchCalls.length - 1);
        }),
    });

    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      writable: true,
      value: FakeWebSocket,
    });
  });

  afterEach(() => {
    resetClientSockets();
    asioBridgeClient.disconnect();
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: origWindow });
    Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: origFetch });
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      writable: true,
      value: origWebSocket,
    });
  });

  const paired = JSON.stringify({ type: 'status', protocol: 2, pairingRequired: false, asioConnected: true });
  it('shares discovery without sending credentials or opening a socket', async () => {
    const pending = asioBridgeClient.probeAndConnect();
    assert.equal(asioBridgeClient.probeAndConnect(), pending);
    assert.equal(await pending, false);
    assert.equal(asioBridgeClient.getStatus().pairingRequired, true);
    assert.equal(createdSockets.length, 0);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://127.0.0.1:17420/status');
    assert.equal(fetchCalls[0].init?.credentials, 'omit');
    assert.equal(fetchCalls[0].init?.redirect, 'error');
    assert.equal(fetchCalls[0].init?.cache, 'no-store');
  });

  it('pairs once, ignores early telemetry and suppresses device commands until approved', async () => {
    await asioBridgeClient.probeAndConnect();
    const pending = asioBridgeClient.pair('12345678');
    const ws = createdSockets[0];
    assert.equal(ws.url, 'ws://127.0.0.1:17420/');
    ws.emitOpen();
    asioBridgeClient.queryOutputs();
    let frames = 0;
    const off = asioBridgeClient.subscribeTelemetry(() => frames++);
    const packet = new Float32Array([1, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
    ws.emitMessage(packet);
    assert.equal(frames, 0);
    assert.deepEqual(
      ws.sent.map((s) => JSON.parse(s)),
      [{ type: 'pair', code: '12345678' }],
    );
    ws.emitMessage(paired);
    assert.equal(await pending, true);
    ws.emitMessage(packet);
    off();
    assert.equal(frames, 1);
    assert.equal(await asioBridgeClient.probeAndConnect(), true);
    assert.equal(fetchCalls.length, 1);
    asioBridgeClient.queryOutputs();
    assert.equal(ws.sent.length, 2);
    ws.emitClose();
    assert.equal(asioBridgeClient.isAsioActive(), false);
  });

  it('requires updating legacy installations and never accepts their unauthenticated status', async () => {
    fetchHandler = (call) =>
      call.resolve({ ok: true, json: () => ({ type: 'status', asioConnected: true }) });
    assert.equal(await asioBridgeClient.probeAndConnect(), false);
    assert.equal(asioBridgeClient.getStatus().needsUpdate, true);
    assert.equal(await asioBridgeClient.pair('12345678'), false);
    assert.equal(createdSockets.length, 0);
  });

  it('stops after three attempts including hung fetches and incomplete bodies', async () => {
    fetchHandler = (call, i) => {
      if (i === 0) call.reject(new Error('offline'));
      if (i === 1) call.resolve({ ok: true, json: () => new Promise(() => {}) });
    };
    const pending = asioBridgeClient.probeAndConnect();
    await flushMicrotasks();
    await clock.advanceBy(5500);
    assert.equal(await pending, false);
    assert.equal(fetchCalls.length, 3);
    assert.deepEqual(
      fetchCalls.map((c) => c.aborted),
      [false, true, true],
    );
    assert.equal(clock.pendingDelays().length, 0);
  });

  it('does not accept late responses after a method change', async () => {
    fetchHandler = () => {};
    const pending = asioBridgeClient.probeAndConnect();
    asioBridgeClient.disconnect();
    fetchCalls[0].resolve({ ok: true, json: () => ({ type: 'status', protocol: 2, pairingRequired: true }) });
    assert.equal(await pending, false);
    assert.equal(asioBridgeClient.getStatus().bridgeReachable, false);
  });

  it('stops waiting for a stalled socket and never resends the code', async () => {
    await asioBridgeClient.probeAndConnect();
    const pending = asioBridgeClient.pair('12345678');
    const ws = createdSockets[0];
    ws.emitOpen();
    const late = ws.onmessage;
    await clock.advanceBy(1600);
    assert.equal(await pending, false);
    late?.({ data: paired } as MessageEvent);
    assert.equal(asioBridgeClient.isAsioActive(), false);
    assert.equal(createdSockets.length, 1);
    assert.equal(ws.closeCalls, 1);
  });

  it('keeps a rejected code retryable, and distinguishes a missing ASIO driver', async () => {
    await asioBridgeClient.probeAndConnect();
    const pending = asioBridgeClient.pair('12345678');
    createdSockets[0].emitOpen();
    createdSockets[0].emitMessage(
      JSON.stringify({ type: 'status', protocol: 2, pairingRequired: true, error: 'Incorrect code' }),
    );
    assert.equal(await pending, false);
    assert.equal(asioBridgeClient.getStatus().error, 'Incorrect code');
    const retry = asioBridgeClient.pair('87654321');
    createdSockets[1].emitOpen();
    createdSockets[1].emitMessage(
      JSON.stringify({ type: 'status', protocol: 2, pairingRequired: false, asioConnected: false }),
    );
    assert.equal(await retry, false);
    assert.equal(asioBridgeClient.getStatus().bridgeReachable, true);
    assert.ok(!asioBridgeClient.getStatus().pairingRequired);
  });
});
