import { useEffect, useState } from 'react';
import { asioBridgeClient, type WindowsOutputs } from '../audio/asioBridgeClient';
import { changeOutput, currentOutput } from '../audio/output';
type OutputOptions = {
  onRouting?: (busy: boolean) => void;
  disabled?: boolean;
};

export function WebOutput({ onRouting, disabled }: OutputOptions = {}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selection, select] = useState(currentOutput);
  const [error, setError] = useState('');
  const [busy, wait] = useState(false);
  const supported =
    typeof AudioContext !== 'undefined' &&
    'setSinkId' in AudioContext.prototype &&
    !!navigator.mediaDevices?.enumerateDevices;
  useEffect(() => {
    if (!supported) return;
    let alive = true;
    const refresh = () =>
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => {
          if (!alive) return;
          const speakers = list.filter(
            (d) =>
              d.kind === 'audiooutput' &&
              d.deviceId &&
              d.deviceId !== 'default' &&
              d.deviceId !== 'communications',
          );
          setDevices(speakers);
          if (currentOutput() && !speakers.some((d) => d.deviceId === currentOutput())) {
            onRouting?.(true);
            void changeOutput('')
              .then(() => select(''))
              .catch(() => setError('Choose a connected output.'))
              .finally(() => {
                if (alive) onRouting?.(false);
              });
          }
        })
        .catch(() => setError('Device list unavailable.'));
    void refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      alive = false;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, [supported, onRouting]);
  if (!supported) return <small>Playback follows your system output.</small>;
  return (
    <div className="device-route">
      <label>
        Playback output
        <select
          disabled={busy || disabled}
          value={selection}
          onChange={async (e) => {
            const id = e.target.value;
            onRouting?.(true);
            wait(true);
            setError('');
            try {
              await changeOutput(id);
              select(id);
            } catch {
              setError('Output unavailable. Try another device.');
            } finally {
              wait(false);
              onRouting?.(false);
            }
          }}
        >
          <option value="">System default</option>
          {devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || 'Speaker ' + (i + 1)}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <small role="alert">{error}</small>
      ) : (
        !devices.length && (
          <small>
            {onRouting
              ? 'Your browser is using the system output.'
              : 'Connect guitar input to reveal available speakers.'}
          </small>
        )
      )}
    </div>
  );
}
export function WindowsOutput({ onRouting }: OutputOptions = {}) {
  const [response, update] = useState<WindowsOutputs>();
  const [busy, wait] = useState(true);
  useEffect(() => onRouting?.(busy), [busy, onRouting]);
  const [error, setError] = useState('');
  useEffect(() => {
    const off = asioBridgeClient.subscribeOutputs((s) => {
      update(s);
      wait(false);
      setError(s.error || '');
    });
    asioBridgeClient.queryOutputs();
    return off;
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => {
      setError('Restart the updated desktop bridge to select a second output.');
      wait(false);
    }, 3500);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <div className="device-route">
      <label>
        {onRouting ? 'Guitar output' : 'Second amp output'}
        <select
          disabled={!response || busy}
          value={response?.active ?? 'off'}
          onChange={(e) => {
            wait(true);
            asioBridgeClient.queryOutputs(e.target.value === 'off' ? null : Number(e.target.value));
          }}
        >
          <option value="off">Interface only</option>
          <option value={-1}>Windows default</option>
          {response?.devices.map((d, i) => (
            <option key={i} value={i}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <small role="status">
        {error ||
          (onRouting
            ? 'Your interface stays on. A second output can add delay.'
            : 'Keeps the interface live. The second speaker may lag slightly.')}
      </small>
    </div>
  );
}
