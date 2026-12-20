import { useEffect, useRef, useState } from 'react';
import { GuitarConfirm } from './InputPulse';
import { GuitarCheck } from '../audio/guitarCheck';
import { initialMix } from '../audio/arrangement';
import { SampleBand } from '../audio/sampleBand';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import './soundCheck.css';

export type CheckActions = {
  context: string;
  start: () => void;
  label: string;
};

export function SoundCheck({ actions }: { actions: CheckActions }) {
  const {
    isListening,
    inputRoute,
    subscribeFrames,
    rmsThreshold,
    selectedDeviceId,
    channelSelection,
    ampSettings,
  } = useAudioEngineControl();
  const [detected, setDetected] = useState(false);
  const [test, setTest] = useState<'idle' | 'loading' | 'playing' | 'played' | 'error'>('idle');
  const meter = useRef<HTMLMeterElement>(null);
  const testBand = useRef<SampleBand | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const testing = test === 'playing';
  useEffect(() => {
    clearTimeout(timer.current);
    testBand.current?.dispose();
    testBand.current = null;
    setTest('idle');
    setDetected(false);
    if (meter.current) meter.current.value = 0;
  }, [isListening, inputRoute, selectedDeviceId, channelSelection]);
  useEffect(() => {
    if (!isListening || testing) return;
    const check = new GuitarCheck();
    return subscribeFrames((frame) => {
      if (meter.current) meter.current.value = Math.min(1, Math.sqrt(frame.rms * 6));
      if (check.push(frame, rmsThreshold)) setDetected(true);
    });
  }, [isListening, inputRoute, subscribeFrames, rmsThreshold, testing, selectedDeviceId, channelSelection]);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      testBand.current?.dispose();
      testBand.current = null;
    },
    [],
  );

  async function testOutput() {
    const band = (testBand.current ??= new SampleBand());
    setTest('loading');
    try {
      await band.prepare();
      if (band !== testBand.current) return;
      setTest('playing');
      const mix = initialMix('soul-rock');
      [52, 59, 64].forEach((key, i) =>
        band.play(
          { channel: 'lead', instrument: 'clean', key, at: 0, length: 0.76, level: 0.64 },
          band.clock + 0.04 + i * 0.23,
          1,
          mix,
        ),
      );
      timer.current = window.setTimeout(() => setTest('played'), 1550);
    } catch {
      if (band === testBand.current) setTest('error');
    }
  }

  const busy = test === 'loading' || test === 'playing';
  const ready = isListening && detected && test === 'played';
  return (
    <section className="sound-check">
      <small>
        {inputRoute === 'interface' && !ampSettings.enabled
          ? 'Turn on Amp monitor to hear your guitar, or use direct monitoring.'
          : 'Check that you can hear your playing and the three test notes.'}
      </small>
      <button disabled={busy || !isListening} onClick={() => void testOutput()}>
        {test === 'loading'
          ? 'Loading guitar…'
          : test === 'playing'
            ? 'Playing three notes…'
            : test === 'played'
              ? 'Test headphones again'
              : 'Test headphones'}
      </button>
      {test === 'error' && (
        <small role="alert">Couldn’t play the sample. Check the playback output and retry.</small>
      )}
      <div className="pluck" data-ready={detected}>
        <span role="status">
          {!isListening
            ? 'Enable input to check your guitar.'
            : test === 'playing'
              ? 'Listen for three guitar notes.'
              : detected
                ? '✓ Guitar heard'
                : 'Pluck one string and let it ring.'}
        </span>
        <meter ref={meter} aria-label="Guitar input level" min={0} max={1} value={0} />
      </div>
      <button className="sp-primary" disabled={!ready} onClick={actions.start}>
        I hear both · {actions.label} →
      </button>
      {ready && <GuitarConfirm confirm={actions.start} />}
    </section>
  );
}
