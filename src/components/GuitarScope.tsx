import { useEffect, useRef } from 'react';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import { GuitarTrace } from '../audio/guitarTrace';
import { asioBridgeClient } from '../audio/asioBridgeClient';

// A dry-input scope. Never use the lesson mix or infer a waveform from pitch.
export function GuitarScope() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { subscribeRawAudio, setRawCaptureEnabled, inputRoute, asioStatus } = useAudioEngineControl();
  const asioConnected = inputRoute === 'interface' && asioStatus.asioConnected;
  useEffect(() => {
    const element = canvas.current!;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    const { width, height } = element;
    const tint = ctx.createLinearGradient(0, 0, width, 0);
    for (const [i, color] of ['#7187ff00', '#7089ff', '#87dfff', '#bdaaff', '#739fff', '#7187ff00'].entries())
      tint.addColorStop(i / 5, color);
    const trace = new GuitarTrace();
    const points = new Float32Array(512);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let cancel: (() => void) | undefined,
      raf = 0,
      timeout = 0;
    const draw = () => {
      raf = 0;
      trace.read(points);
      let peak = 0;
      for (const sample of points) peak = Math.max(peak, Math.abs(sample));
      const gain = (height * 0.38) / Math.max(0.16, peak);
      ctx.clearRect(0, 0, width, height);
      ctx.beginPath();
      points.forEach((v, i) => ctx.lineTo((i * width) / (points.length - 1), height * 0.5 - v * gain));
      ctx.strokeStyle = tint;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.1;
      ctx.globalAlpha = 0.2 + Math.min(0.35, peak * 2);
      ctx.stroke();
      ctx.globalAlpha *= 0.2;
      ctx.lineWidth = 12;
      ctx.stroke();
    };
    function clear() {
      trace.reset();
      draw();
    }
    function receive(samples: Float32Array, rate: number) {
      if (asioConnected) trace.reset(); // Each native snapshot is self-contained.
      trace.push(samples, rate);
      if (!raf) raf = requestAnimationFrame(draw);
      clearTimeout(timeout);
      timeout = window.setTimeout(clear, 180);
    }
    function stop() {
      cancel?.();
      cancel = undefined;
      cancelAnimationFrame(raf);
      clearTimeout(timeout);
    }
    function listen() {
      stop();
      clear();
      if (motion.matches) return;
      if (asioConnected) cancel = asioBridgeClient.subscribeScope(receive);
      else {
        const unsub = subscribeRawAudio(receive);
        setRawCaptureEnabled(true);
        cancel = () => {
          unsub();
          setRawCaptureEnabled(false);
        };
      }
    }
    listen();
    motion.addEventListener('change', listen);
    return () => {
      stop();
      motion.removeEventListener('change', listen);
    };
  }, [subscribeRawAudio, setRawCaptureEnabled, asioConnected]);
  return <canvas className="input-ripple" ref={canvas} width={1920} height={460} />;
}
