import { useState, useEffect } from 'react';
import { readInputMethod, saveInputMethod, type InputMethod } from '../audio/inputPreference';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import './inputRoute.css';

const archive = '/downloads/SonicMambo-Windows-x64.zip';

export function WindowsDownload() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(archive, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
      .then((r) => setAvailable(r.ok && !!r.headers.get('content-type')?.match(/zip|octet-stream/i)))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return (
    <>
      {available && (
        <a href={archive} download>
          Download for Windows · x64 ↓
        </a>
      )}
      <small>
        {available
          ? 'Extract the ZIP and open sonicmambo-bridge.exe. Keep it running while you play.'
          : 'Open Sonic Mambo Bridge on your Windows PC. This server has no desktop download.'}
      </small>
    </>
  );
}

export function InputRoute({ busy = false, settings = false }: { busy?: boolean; settings?: boolean }) {
  const [preferred, setPreferred] = useState(readInputMethod);
  const [saveError, setSaveError] = useState(false);
  function remember(method: InputMethod | null) {
    const saved = saveInputMethod(method);
    if (saved) setPreferred(method);
    setSaveError(!saved);
  }
  const {
    asioStatus: status,
    inputRoute,
    chooseRoute,
    probeAsioBridge,
    isListening,
  } = useAudioEngineControl();
  const [checking, check] = useState(false);
  const [message, say] = useState('');
  const mic = inputRoute === 'mic';
  async function retry() {
    check(true);
    try {
      say((await probeAsioBridge()) ? 'Bridge connected.' : 'No active driver yet.');
    } catch {
      say('Could not reach the desktop bridge.');
    } finally {
      check(false);
    }
  }
  return (
    <div className="route-picker">
      <div role="group" aria-label="Input method">
        {(['mic', 'interface'] as const).map((route) => (
          <button
            type="button"
            disabled={busy || checking}
            key={route}
            aria-pressed={inputRoute === route}
            onClick={() => {
              if (settings && preferred) remember(route);
              if (inputRoute !== route) {
                chooseRoute(route);
                say('');
              }
            }}
          >
            {route === 'mic' ? 'Open Mic' : 'Audio Interface'}
          </button>
        ))}
      </div>
      {settings && (
        <label className="remember-input">
          <input
            type="checkbox"
            checked={preferred !== null}
            onChange={(event) => remember(event.target.checked ? inputRoute : null)}
          />
          <span>
            Use {(preferred ?? inputRoute) === 'mic' ? 'Open Mic' : 'Audio Interface'} for lessons without
            asking
            <small>
              {saveError
                ? 'Couldn’t save this choice on this device.'
                : 'You’ll still play one note before each island.'}
            </small>
          </span>
        </label>
      )}
      {mic ? (
        <p>
          {isListening
            ? 'Browser input is on. Use headphones for monitoring.'
            : 'Use the browser microphone on a phone or computer. Headphones keep the band out of the mic.'}
        </p>
      ) : status.asioConnected ? (
        <p>
          {status.driverName} ·{' '}
          {isListening ? 'Input on' : 'Enable input to hear your guitar. Use headphones.'}
          <br />
          The amp starts on the interface and Windows output. Change it below.
        </p>
      ) : (
        <div className="bridge-setup">
          <strong>{status.bridgeReachable ? 'Choose an ASIO driver' : 'Desktop bridge offline'}</strong>
          <small>
            {status.bridgeReachable
              ? 'Select your interface under Devices, amp & tuner.'
              : 'For a Focusrite interface, use the Windows bridge and its ASIO driver.'}
          </small>
          {!status.bridgeReachable && <WindowsDownload />}
          <button type="button" onClick={() => void retry()} disabled={checking}>
            {checking ? 'Checking…' : 'Check connection'}
          </button>
          {message && <small role="status">{message}</small>}
        </div>
      )}
    </div>
  );
}
