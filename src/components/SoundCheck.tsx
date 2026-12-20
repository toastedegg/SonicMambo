import { useCallback, useEffect, useRef, useState } from 'react';
import { GuitarConfirm } from './InputPulse';
import { BridgeHelp, BridgeInstructions } from './BridgeHelp';
import { asioBridgeClient } from '../audio/asioBridgeClient';
import { WebOutput, WindowsOutput } from './Outputs';
import { InterfaceIcon, MicIcon } from './SignalChainDiagram';
import { GuitarCheck } from '../audio/guitarCheck';
import type { InputMethod } from '../audio/inputPreference';
import { initialMix } from '../audio/arrangement';
import { SampleBand } from '../audio/sampleBand';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import './soundCheck.css';

export type CheckActions = {
  context: string;
  preferred: InputMethod | null;
  start: () => void;
  label: string;
};

type Page = 'input' | 'output' | 'guitar';

const methods = [
  { id: 'mic', title: 'Open Mic', hint: 'Acoustic guitar or an amp in the room', Icon: MicIcon },
  {
    id: 'interface',
    title: 'Audio Interface',
    hint: 'Guitar plugged into a Windows PC',
    Icon: InterfaceIcon,
  },
] as const;

export function SoundCheck({ actions, setup }: { actions: CheckActions; setup: () => void }) {
  const audio = useAudioEngineControl();
  const [choice, choose] = useState<InputMethod | null>(
    actions.preferred ?? (audio.isListening ? audio.inputRoute : null),
  );
  const [page, show] = useState<Page>('input');
  const [connecting, wait] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [failure, fail] = useState('');
  const started = useRef(false);
  const waitingForMic = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);

  // Closing while the browser permission dialog is pending cancels the capture.
  const stop = audio.stop;
  useEffect(
    () => () => {
      if (waitingForMic.current) stop();
    },
    [stop],
  );

  const connect = useCallback(
    async (method: InputMethod) => {
      wait(true);
      setAttempted(true);
      fail('');
      try {
        if (!audio.isListening || audio.inputRoute !== method) {
          // chooseRoute pins the route synchronously, before start can probe the bridge.
          audio.chooseRoute(method);
          waitingForMic.current = method === 'mic';
          await audio.start();
        }
        show(method === 'mic' ? 'guitar' : 'output');
      } catch {
        fail('Couldn’t connect. Check your device and try again.');
      } finally {
        waitingForMic.current = false;
        wait(false);
      }
    },
    [audio],
  );

  useEffect(() => {
    const preferred = actions.preferred;
    if (started.current || !preferred) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      started.current = true;
      void connect(preferred);
    });
    return () => {
      cancelled = true;
    };
  }, [actions.preferred, connect]);

  const connected = audio.isListening && audio.inputRoute === choice;
  const screen = connected && !connecting ? page : 'input';
  const mic = choice === 'mic';
  const offline = attempted && !connecting && !connected;
  const recovery = offline && choice === 'interface';
  const index = screen === 'input' ? 1 : screen === 'output' || mic ? 2 : 3;
  useEffect(() => {
    title.current?.focus();
  }, [screen]);

  return (
    <section className="sound-check">
      <div
        className="check-progress"
        aria-label="Sound check"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={mic ? 2 : 3}
        aria-valuenow={index}
      >
        {Array.from({ length: mic ? 2 : 3 }, (_, i) => (
          <i key={i} data-active={i < index} />
        ))}
      </div>
      {recovery ? (
        <BridgeHelp
          status={audio.asioStatus}
          retry={() => connect('interface')}
          setup={setup}
          back={() => {
            setAttempted(false);
            show('input');
          }}
        />
      ) : (
        <h2 ref={title} tabIndex={-1}>
          {screen === 'input'
            ? 'How are you playing?'
            : screen === 'output'
              ? 'Where should the lesson play?'
              : mic
                ? 'Can we hear your guitar?'
                : 'Can you hear your guitar?'}
        </h2>
      )}
      {screen === 'input' && !recovery && (
        <>
          <div className="input-cards" role="radiogroup" aria-label="Input method">
            {methods.map(({ id, title, hint, Icon }) => (
              <label key={id}>
                <input
                  type="radio"
                  name="check-input"
                  value={id}
                  disabled={connecting}
                  checked={choice === id}
                  aria-label={title}
                  onChange={() => {
                    choose(id);
                    setAttempted(false);
                    fail('');
                  }}
                />
                <Icon />
                <span>
                  {title}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
          {offline && (
            <div className="check-issue" role="alert">
              {failure || audio.error || 'Allow microphone access and try again.'}
            </div>
          )}
          <div className="check-actions">
            <button
              className="sp-primary"
              disabled={!choice || connecting}
              onClick={() => choice && void connect(choice)}
            >
              {connecting ? (mic ? 'Connecting…' : 'Checking bridge…') : offline ? 'Try again' : 'Continue'}
            </button>
          </div>
        </>
      )}
      {screen === 'output' && <PlaybackCheck back={() => show('input')} next={() => show('guitar')} />}
      {screen === 'guitar' && (
        <GuitarSignal actions={actions} setup={setup} back={() => show(mic ? 'input' : 'output')} />
      )}
    </section>
  );
}

function PlaybackCheck({ back, next }: { back: () => void; next: () => void }) {
  const [test, setTest] = useState<'idle' | 'loading' | 'playing' | 'played' | 'error'>('idle');
  const [switching, setSwitching] = useState(false);
  const band = useRef<SampleBand | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    band.current?.dispose();
    band.current = null;
  }, []);
  useEffect(() => clear, [clear]);
  const route = useCallback(
    (busy: boolean) => {
      if (busy) {
        clear();
        setTest('idle');
      }
      setSwitching(busy);
    },
    [clear],
  );

  async function listen() {
    setTest('loading');
    const player = (band.current ??= new SampleBand());
    try {
      await player.prepare();
      if (band.current !== player) return;
      setTest('playing');
      const mix = initialMix('soul-rock');
      [52, 59, 64].forEach((key, i) =>
        player.play(
          { channel: 'lead', instrument: 'clean', key, at: 0, length: 0.76, level: 0.64 },
          player.clock + 0.04 + i * 0.23,
          1,
          mix,
        ),
      );
      timer.current = window.setTimeout(() => setTest('played'), 1550);
    } catch {
      if (band.current === player) setTest('error');
    }
  }

  const busy = test === 'loading' || test === 'playing';
  return (
    <>
      <p>Choose your speakers or headphones and listen for three notes.</p>
      <WebOutput onRouting={route} disabled={busy} />
      {test === 'error' && (
        <small role="alert">Couldn’t play the notes. Check your output and try again.</small>
      )}
      <div className="check-actions">
        <button onClick={back}>Back</button>
        {test === 'played' && <button onClick={listen}>Replay</button>}
        <button
          className="sp-primary"
          disabled={busy || switching}
          onClick={test === 'played' ? next : listen}
        >
          {test === 'played'
            ? 'I hear them'
            : test === 'loading'
              ? 'Loading…'
              : test === 'playing'
                ? 'Playing…'
                : 'Play test notes'}
        </button>
      </div>
    </>
  );
}

function GuitarSignal({
  actions,
  back,
  setup,
}: {
  actions: CheckActions;
  back: () => void;
  setup: () => void;
}) {
  const { subscribeFrames, rmsThreshold, inputRoute, ampSettings, selectedDeviceId, channelSelection } =
    useAudioEngineControl();
  const mirrored = inputRoute === 'interface' && ampSettings.enabled;
  const [switching, setSwitching] = useState(mirrored);
  const [detected, setDetected] = useState(false);
  const [hint, setHint] = useState<'stalled' | 'quiet' | 'pitch' | null>(null);
  const meter = useRef<HTMLMeterElement>(null);
  useEffect(() => {
    setDetected(false);
    setHint(null);
    if (meter.current) meter.current.value = 0;
    if (switching) return;
    const check = new GuitarCheck();
    let lastFrame = performance.now();
    let lastSound = -Infinity;
    const off = subscribeFrames((frame) => {
      lastFrame = performance.now();
      if (frame.rms > rmsThreshold) lastSound = lastFrame;
      if (meter.current) meter.current.value = Math.min(1, Math.sqrt(frame.rms * 6));
      if (check.push(frame, rmsThreshold)) setDetected(true);
    });
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (inputRoute === 'interface' && now - lastFrame >= 5000) {
        check.reset();
        setDetected(false);
        setHint('stalled');
      } else setHint(now - lastSound < 5000 ? 'pitch' : 'quiet');
    }, 5500);
    return () => {
      window.clearInterval(timer);
      off();
    };
  }, [subscribeFrames, rmsThreshold, selectedDeviceId, channelSelection, switching, inputRoute]);

  return (
    <>
      <p>
        {inputRoute === 'mic'
          ? 'Play one clear note near the microphone.'
          : 'Pluck one string and listen for it in your headphones.'}
      </p>
      {mirrored && <WindowsOutput onRouting={setSwitching} />}
      <div className="pluck" data-ready={detected}>
        <meter ref={meter} aria-label="Guitar input level" min={0} max={1} value={0} />
        <span role="status">
          {switching
            ? 'Connecting…'
            : detected
              ? '✓ Guitar heard'
              : hint
                ? 'No clear note yet'
                : 'Listening…'}
        </span>
      </div>
      {!detected && !switching && hint && (
        <div className="check-issue" role="status">
          {hint === 'stalled' ? (
            <>
              The bridge stopped sending audio. Restart it and reconnect.
              <button onClick={() => asioBridgeClient.disconnect()}>Reconnect bridge</button>
              <details>
                <summary>Restart instructions</summary>
                <BridgeInstructions />
              </details>
            </>
          ) : (
            <>
              {hint === 'pitch'
                ? 'Play one open string and let it ring. Mute the other strings.'
                : inputRoute === 'mic'
                  ? 'Move closer to the microphone and play one open string.'
                  : 'Check your cable, select the instrument input and turn up the gain. Then pluck one string.'}
              <button onClick={setup}>Check input in Guitar setup ↗</button>
            </>
          )}
        </div>
      )}
      <div className="check-actions">
        <button onClick={back}>Back</button>
        <button className="sp-primary" disabled={!detected || switching} onClick={actions.start}>
          {inputRoute === 'interface' ? 'I hear it · ' : ''}
          {actions.label}
        </button>
      </div>
      {detected && !switching && <GuitarConfirm confirm={actions.start} />}
    </>
  );
}
