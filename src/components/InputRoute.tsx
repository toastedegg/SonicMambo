import { useState } from 'react';
import { readInputMethod, saveInputMethod, type InputMethod } from '../audio/inputPreference';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import './inputRoute.css';

import { BridgeHelp } from './BridgeHelp';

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
  const mic = inputRoute === 'mic';
  async function retry() {
    check(true);
    try {
      await probeAsioBridge();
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
        <BridgeHelp status={status} retry={retry} busy={checking || busy} />
      )}
    </div>
  );
}
