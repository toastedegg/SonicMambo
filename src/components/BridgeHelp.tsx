import { useEffect, useRef, useState } from 'react';
import { asioBridgeClient, type AsioBridgeStatus } from '../audio/asioBridgeClient';
import './bridgeHelp.css';

const archive = '/downloads/SonicMambo-Windows-x64-v2.zip';

export function BridgeInstructions() {
  return (
    <div className="bridge-guide">
      <a href={archive} download>
        Download for Windows x64 ↓
      </a>
      <ol>
        <li>Plug in your interface. Press Ctrl+C in the old bridge window to close it.</li>
        <li>
          Extract the ZIP and open <b>sonicmambo-bridge.exe</b> on this PC. Keep the window open.
        </li>
        <li>Allow local network access for Sonic Mambo if prompted, then try again.</li>
      </ol>
      <details>
        <summary>Already installed?</summary>
        If the old window is hidden, end only <b>sonicmambo-bridge.exe</b> in Task Manager, then open the new
        copy. If you previously blocked local network access, check this site's permissions in your browser.
      </details>
      <details>
        <summary>Verify the download</summary>
        <a href={archive + '.sha256'} target="_blank" rel="noreferrer">
          View SHA-256 checksum ↗
        </a>
        <div>
          In PowerShell, run <code>Get-FileHash .\SonicMambo-Windows-x64-v2.zip</code> in your Downloads
          folder. Only open the ZIP if the hashes match.
        </div>
      </details>
    </div>
  );
}

type Props = {
  status: AsioBridgeStatus;
  retry: () => Promise<void>;
  busy?: boolean;
  back?: () => void;
  setup?: () => void;
};

export function BridgeHelp({ status, retry, busy, back, setup }: Props) {
  const [code, setCode] = useState('');
  const [pairing, setPairing] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pending = busy || pairing;
  const needsDriver = status.bridgeReachable && !status.pairingRequired && !status.needsUpdate;
  const title = status.pairingRequired
    ? 'Pair your bridge'
    : status.needsUpdate
      ? 'Update your bridge'
      : needsDriver
        ? 'Check your interface'
        : 'Connect your bridge';
  const Heading = back ? 'h2' : 'strong';

  async function pair() {
    setPairing(true);
    setCode('');
    try {
      const active = await asioBridgeClient.pair(code);
      if (active && mounted.current && back) await retry();
    } finally {
      if (mounted.current) setPairing(false);
    }
  }
  return (
    <div className="bridge-help">
      <Heading aria-live="polite">{title}</Heading>
      {status.pairingRequired ? (
        <>
          <p>
            Enter the one-time code from the bridge window on this PC. This lets Sonic Mambo read your pitch
            and control your interface until you disconnect.
          </p>
          <label>
            8-digit pairing code
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              maxLength={8}
              value={code}
              disabled={pending}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && code.length === 8) {
                  event.preventDefault();
                  void pair();
                }
              }}
            />
          </label>
          {status.error && <small role="alert">{status.error}</small>}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setCode('');
              void retry();
            }}
          >
            Check connection again
          </button>
        </>
      ) : needsDriver ? (
        <>
          <p>
            Paired, but no ASIO driver is active. Connect the interface and choose its driver under Devices,
            amp &amp; tuner. If it’s missing, install the manufacturer’s ASIO driver and restart the bridge.
          </p>
          {setup && (
            <button type="button" onClick={setup}>
              Guitar setup ↗
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            {status.needsUpdate
              ? 'This bridge doesn’t support secure pairing. Replace it with the new version.'
              : 'We couldn’t reach the Windows bridge. Open it on this computer or install it below.'}
          </p>
          <BridgeInstructions />
        </>
      )}
      <div className="check-actions">
        {back && (
          <button type="button" disabled={pending} onClick={back}>
            Back
          </button>
        )}
        <button
          type="button"
          className="sp-primary"
          disabled={pending || (status.pairingRequired && code.length !== 8)}
          onClick={() => {
            if (status.pairingRequired) void pair();
            else {
              if (needsDriver) asioBridgeClient.disconnect();
              void retry();
            }
          }}
        >
          {pending ? 'Checking…' : status.pairingRequired ? 'Pair bridge' : 'Check connection'}
        </button>
      </div>
    </div>
  );
}
