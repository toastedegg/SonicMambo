import { useEffect, useRef, useState } from 'react';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import { GuitarGesture } from '../audio/guitarGesture';

export function InputPulse({ open, compact = false }: { open: () => void; compact?: boolean }) {
  const { isListening, subscribeFrames, inputRoute } = useAudioEngineControl();
  const bar = useRef<HTMLSpanElement>(null);
  const name = isListening ? (inputRoute === 'mic' ? 'Mic' : 'Interface') : 'Connect guitar';
  useEffect(() => {
    if (!isListening) return;
    let last = -Infinity,
      peak = 0;
    let idle: number | undefined;
    const stop = subscribeFrames((frame) => {
      peak = Math.max(peak, frame.rms);
      const now = performance.now();
      if (now - last < 50 || !bar.current) return;
      bar.current.style.transform = 'scaleX(' + Math.min(1, Math.sqrt(peak * 8)) + ')';
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        if (bar.current) bar.current.style.transform = 'scaleX(0)';
      }, 240);
      last = now;
      peak = 0;
    });
    return () => {
      stop();
      window.clearTimeout(idle);
    };
  }, [subscribeFrames, isListening, inputRoute]);
  return (
    <button
      className={compact ? 'input-pulse compact' : 'home-input input-pulse'}
      onClick={open}
      aria-label={name}
      title={name}
    >
      <i className={isListening ? 'connected' : ''} />
      <span className="input-name">{name}</span>
      {isListening && (
        <span className="signal-level" aria-hidden>
          <span ref={bar} />
        </span>
      )}
    </button>
  );
}

// Ignore intentional rests and brief pauses. A flat line is a reason to ask,
// not proof of a disconnect or a wrong answer.
export function SignalReminder({ recheck }: { recheck: () => void }) {
  const { subscribeFrames, rmsThreshold } = useAudioEngineControl();
  const [visible, show] = useState(false);
  const lastSound = useRef(0);
  useEffect(() => {
    lastSound.current = performance.now();
    const unsubscribe = subscribeFrames((frame) => {
      if (frame.rms >= Math.max(0.0001, rmsThreshold * 0.25)) {
        lastSound.current = performance.now();
        if (visible) show(false);
      }
    });
    const timer = window.setInterval(() => {
      if (!document.hidden && performance.now() - lastSound.current >= 60000) show(true);
    }, 1000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [subscribeFrames, rmsThreshold, visible]);
  if (!visible) return null;
  return (
    <aside role="status" className="signal-reminder">
      <strong>Can you hear your guitar?</strong>
      <span>No input level for a minute.</span>
      <button onClick={recheck}>Check sound</button>
      <button
        onClick={() => {
          lastSound.current = performance.now();
          show(false);
        }}
      >
        Keep playing
      </button>
    </aside>
  );
}

// Only mount on a confirmation screen. A gesture must never score a note or skip practice.
export function GuitarConfirm({ confirm }: { confirm: () => void }) {
  const { subscribeFrames, rmsThreshold } = useAudioEngineControl();
  const action = useRef(confirm);
  useEffect(() => {
    action.current = confirm;
  }, [confirm]);
  useEffect(() => {
    const gesture = new GuitarGesture();
    return subscribeFrames((frame, tuning) => {
      const midi =
        frame.rawHz && frame.confidence >= 0.65 && frame.rms >= rmsThreshold
          ? 69 + 12 * Math.log2(frame.rawHz / 440) - tuning / 100
          : null;
      if (gesture.push(midi, frame.timeMs)) action.current();
    });
  }, [subscribeFrames, rmsThreshold]);
  return <small className="gesture-help">Or pick low E · G · B in order</small>;
}
