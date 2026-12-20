import { midiToNoteLabel } from '../utils/noteFromFrequency.ts';

export interface AsioBridgeStatus {
  bridgeReachable: boolean;
  pairingRequired?: boolean;
  needsUpdate?: boolean;
  asioConnected: boolean;
  driverName: string;
  availableDrivers: string[];
  sampleRate: number;
  bufferSize: number;
  latencyMs: number;
  inputChannels: number;
  activeChannel: number;
  error: string | null;
}

export interface AsioTelemetryPacket {
  timeMs: number;
  rms: number;
  rawHz: number | null;
  smoothedHz: number | null;
  midi: number | null;
  centsOffset: number | null;
  label: string | null;
  confidence: number;
  tuningOffsetCents: number;
  activeChannel: number;
}

type ScopeListener = (samples: Float32Array, sampleRate: number) => void;
type StatusListener = (status: AsioBridgeStatus) => void;
type TelemetryListener = (packet: AsioTelemetryPacket) => void;

const BRIDGE_HTTP_URL = 'http://127.0.0.1:17420/status';
const BRIDGE_WS_URL = 'ws://127.0.0.1:17420/';
const PROBE_TIMEOUT_MS = 1600;
const PROBE_RETRY_DELAY_MS = 300;
const MAX_PROBE_ATTEMPTS = 3;
type Discovery = 'pair' | 'update' | 'offline';

const DISCONNECTED_STATUS: AsioBridgeStatus = {
  bridgeReachable: false,
  asioConnected: false,
  driverName: '',
  availableDrivers: [],
  sampleRate: 48000,
  bufferSize: 64,
  latencyMs: 0,
  inputChannels: 0,
  activeChannel: 0,
  error: null,
};

export interface WindowsOutputs {
  devices: string[];
  active: number | null;
  error: string | null;
}
class AsioBridgeClient {
  private outputs = new Set<(status: WindowsOutputs) => void>();
  subscribeOutputs(listener: (status: WindowsOutputs) => void) {
    this.outputs.add(listener);
    return () => {
      this.outputs.delete(listener);
    };
  }
  queryOutputs(device?: number | null) {
    this.sendJson({ type: 'outputs', device });
  }
  private ws: WebSocket | null = null;
  private status: AsioBridgeStatus = { ...DISCONNECTED_STATUS };
  private scopeListeners = new Set<ScopeListener>();
  subscribeScope(cb: ScopeListener) {
    this.scopeListeners.add(cb);
    if (this.scopeListeners.size === 1) this.sendJson({ type: 'scope', enabled: true });
    return () => {
      this.scopeListeners.delete(cb);
      if (!this.scopeListeners.size) this.sendJson({ type: 'scope', enabled: false });
    };
  }
  private statusListeners = new Set<StatusListener>();
  private telemetryListeners = new Set<TelemetryListener>();
  private probePromise: Promise<boolean> | null = null;
  private wsGeneration = 0;

  getStatus(): AsioBridgeStatus {
    return this.status;
  }

  /** True when the local C#/C++ ASIO daemon is connected AND driving an active ASIO interface. */
  isAsioActive(): boolean {
    return this.status.bridgeReachable && this.status.asioConnected;
  }

  subscribeStatus(cb: StatusListener): () => void {
    this.statusListeners.add(cb);
    cb(this.status);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  subscribeTelemetry(cb: TelemetryListener): () => void {
    this.telemetryListeners.add(cb);
    return () => {
      this.telemetryListeners.delete(cb);
    };
  }

  private emitStatus(next: AsioBridgeStatus): void {
    this.status = next;
    this.statusListeners.forEach((cb) => cb(next));
  }

  // Only probe on an explicit interface request. Never send a code during discovery.
  probeAndConnect(): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if (this.probePromise) return this.probePromise;
    if (this.ws?.readyState === WebSocket.OPEN) return Promise.resolve(this.isAsioActive());
    return this.track(this.discover(this.wsGeneration));
  }

  private track(pending: Promise<boolean>) {
    const probe = pending.finally(() => {
      if (this.probePromise === probe) this.probePromise = null;
    });
    this.probePromise = probe;
    return probe;
  }

  private async discover(generation: number) {
    for (let attempt = 0; attempt < MAX_PROBE_ATTEMPTS; attempt++) {
      if (attempt) await this.sleep(PROBE_RETRY_DELAY_MS);
      if (generation !== this.wsGeneration) return false;
      const result = await this.probeHttp();
      if (generation !== this.wsGeneration) return false;
      if (result !== 'offline') {
        this.emitStatus({
          ...DISCONNECTED_STATUS,
          bridgeReachable: true,
          pairingRequired: result === 'pair',
          needsUpdate: result === 'update',
        });
        return false;
      }
    }
    this.emitStatus({ ...DISCONNECTED_STATUS });
    return false;
  }

  pair(code: string): Promise<boolean> {
    if (this.probePromise) return this.probePromise;
    if (!this.status.pairingRequired || !/^\d{8}$/.test(code)) return Promise.resolve(false);
    return this.track(this.openWebSocket(code));
  }

  disconnect() {
    this.wsGeneration++;
    this.probePromise = null;
    if (this.ws) this.closeSocket(this.ws, false);
    this.emitStatus({ ...DISCONNECTED_STATUS });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  }

  private probeHttp(): Promise<Discovery> {
    return new Promise((resolve) => {
      const controller = new AbortController();
      let done = false;
      let timeoutId: ReturnType<typeof window.setTimeout> | undefined;

      const finish = (ok: Discovery): void => {
        if (done) return;
        done = true;
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        resolve(ok);
      };

      timeoutId = window.setTimeout(() => {
        if (done) return;
        controller.abort();
        finish('offline');
      }, PROBE_TIMEOUT_MS);

      try {
        fetch(BRIDGE_HTTP_URL, {
          method: 'GET',
          mode: 'cors',
          cache: 'no-store',
          signal: controller.signal,
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        })
          .then(async (response) => {
            if (done || !response.ok) return finish('offline');
            const status = await response.json();
            if (status?.type !== 'status') return finish('offline');
            finish(status.protocol === 2 && status.pairingRequired === true ? 'pair' : 'update');
          })
          .catch(() => finish('offline'));
      } catch {
        finish('offline');
      }
    });
  }

  private closeSocket(ws: WebSocket, clearStatus: boolean): void {
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    if (this.ws === ws) {
      this.ws = null;
    }
    try {
      if (ws.readyState !== WebSocket.CLOSED && ws.readyState !== WebSocket.CLOSING) {
        ws.close();
      }
    } catch {
      // ignore close errors on broken sockets
    }
    if (clearStatus && this.status.bridgeReachable) {
      this.emitStatus({ ...DISCONNECTED_STATUS });
    }
  }

  private openWebSocket(code: string): Promise<boolean> {
    if (this.ws) {
      this.closeSocket(this.ws, false);
    }

    const gen = ++this.wsGeneration;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      let stale = false;
      let timeoutId: ReturnType<typeof window.setTimeout> | undefined;

      const finish = (asioConnected: boolean): void => {
        if (settled) return;
        settled = true;
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        resolve(asioConnected);
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(BRIDGE_WS_URL);
      } catch {
        if (this.status.bridgeReachable) {
          this.emitStatus({ ...DISCONNECTED_STATUS });
        }
        finish(false);
        return;
      }

      this.ws = ws;
      ws.binaryType = 'arraybuffer';

      timeoutId = window.setTimeout(() => {
        if (settled) return;
        if (stale || this.wsGeneration !== gen) return finish(false);
        stale = true;
        this.closeSocket(ws, true);
        finish(false);
      }, PROBE_TIMEOUT_MS);

      ws.onopen = () => {
        if (stale || this.wsGeneration !== gen) return;
        ws.send(JSON.stringify({ type: 'pair', code }));
        ws.onopen = null;
      };

      ws.onmessage = (ev: MessageEvent) => {
        if (stale || this.wsGeneration !== gen) return;
        if (typeof ev.data === 'string') {
          let msg: (Partial<AsioBridgeStatus> & { type?: string; protocol?: number }) | null = null;
          try {
            const parsed: unknown = JSON.parse(ev.data);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
            msg = parsed as Partial<AsioBridgeStatus> & { type?: string };
          } catch {
            // ignore
            return;
          }

          if (settled && msg.type === 'outputs') {
            const response = msg as unknown as WindowsOutputs;
            if (Array.isArray(response.devices)) this.outputs.forEach((listener) => listener(response));
            return;
          }
          if (msg.type === 'status' && msg.protocol === 2) {
            if (msg.pairingRequired === true) {
              this.closeSocket(ws, false);
              stale = true;
              this.emitStatus({
                ...DISCONNECTED_STATUS,
                bridgeReachable: true,
                pairingRequired: true,
                error: typeof msg.error === 'string' ? msg.error : 'Check the code in the bridge window.',
              });
              return finish(false);
            }
            if (msg.pairingRequired !== false || typeof msg.asioConnected !== 'boolean') return;
            const next: AsioBridgeStatus = {
              bridgeReachable: true,
              asioConnected: Boolean(msg.asioConnected),
              driverName: msg.driverName ?? '',
              availableDrivers: Array.isArray(msg.availableDrivers) ? msg.availableDrivers : [],
              sampleRate: typeof msg.sampleRate === 'number' ? msg.sampleRate : 48000,
              bufferSize: typeof msg.bufferSize === 'number' ? msg.bufferSize : 64,
              latencyMs: typeof msg.latencyMs === 'number' ? msg.latencyMs : 0,
              inputChannels: typeof msg.inputChannels === 'number' ? msg.inputChannels : 2,
              activeChannel: typeof msg.activeChannel === 'number' ? msg.activeChannel : 0,
              error: msg.error ?? null,
            };
            this.emitStatus(next);
            if (!settled && this.scopeListeners.size) this.sendJson({ type: 'scope', enabled: true });
            finish(next.asioConnected);
          }
          return;
        }

        if (settled && ev.data instanceof ArrayBuffer && [36, 1064].includes(ev.data.byteLength)) {
          const f = new Float32Array(ev.data);
          if (f[0] !== 1.0) return;
          if (f.length === 266 && f[9] >= 8000 && f[9] <= 48000) {
            const snapshot = f.subarray(10);
            this.scopeListeners.forEach((cb) => cb(snapshot, f[9]));
          }

          const timeMs = f[1];
          const rms = f[2];
          const rawHz = f[3] > 0 ? f[3] : null;
          const smoothedHz = f[4] > 0 ? f[4] : null;
          const midi = f[5] >= 0 ? f[5] : null;
          const confidence = f[6];
          const tuningOffsetCents = f[7];
          const activeChannel = Math.round(f[8]);

          let label: string | null = null;
          let centsOffset: number | null = null;
          if (midi != null) {
            const nearest = Math.round(midi);
            label = midiToNoteLabel(nearest);
            centsOffset = (midi - nearest) * 100;
          }

          const pkt: AsioTelemetryPacket = {
            timeMs,
            rms,
            rawHz,
            smoothedHz,
            midi,
            centsOffset,
            label,
            confidence,
            tuningOffsetCents,
            activeChannel,
          };
          this.telemetryListeners.forEach((cb) => cb(pkt));
        }
      };

      ws.onerror = () => {
        if (stale || this.wsGeneration !== gen) return;
        stale = true;
        this.closeSocket(ws, true);
        finish(false);
      };

      ws.onclose = () => {
        if (stale || this.wsGeneration !== gen) return;
        stale = true;
        this.closeSocket(ws, true);
        finish(false);
      };
    });
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (!this.status.pairingRequired && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  sendAmpSettings(settings: {
    enabled: boolean;
    preset: string;
    drive: number;
    reverb: number;
    volume: number;
  }): void {
    this.sendJson({ type: 'amp', ...settings });
  }

  sendConfig(partial: {
    rmsThreshold?: number;
    channelMode?: string;
    inputGated?: boolean;
    mixVolume?: number;
  }): void {
    this.sendJson({ type: 'config', ...partial });
  }

  resetDsp(): void {
    this.sendJson({ type: 'reset-dsp' });
  }

  clearVoices(): void {
    this.sendJson({ type: 'clear-voices' });
  }

  triggerVoice(params: {
    kind: 'kick' | 'snare' | 'hat-closed' | 'hat-open' | 'click' | 'click-accent' | 'guitar';
    delayMs: number;
    freqHz?: number;
    durSec?: number;
    vel?: number;
    slide?: boolean;
    vibrato?: boolean;
  }): void {
    this.sendJson({
      type: 'voice',
      kind: params.kind,
      delayMs: Math.max(0, params.delayMs),
      freqHz: params.freqHz ?? 220,
      durSec: params.durSec ?? 0.2,
      vel: params.vel ?? 0.85,
      slide: Boolean(params.slide),
      vibrato: Boolean(params.vibrato),
    });
  }

  selectDriver(driverName: string, bufferSize?: number): void {
    this.sendJson({ type: 'select-driver', driverName, bufferSize });
  }

  setBufferSize(bufferSize: number): void {
    this.sendJson({ type: 'set-buffer', bufferSize });
  }

  openControlPanel(): void {
    this.sendJson({ type: 'open-panel' });
  }
}

export const asioBridgeClient = new AsioBridgeClient();
