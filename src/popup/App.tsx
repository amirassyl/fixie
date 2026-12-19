import { useState, type ReactNode } from 'react';
import { sendToWorker } from '../shared/messages';
import type { PauseMode, StatusSnapshot } from '../shared/types';
import { FocusPanel } from '../ui/components/FocusPanel';
import { ChartIcon, GearIcon } from '../ui/components/Icons';
import { UnlockToast } from '../ui/components/UnlockToast';
import { openOptions, timeAgo, useAccent, useNow, useProgress, useStatus } from '../ui/hooks';
import { StatsRow } from './components/StatsRow';
import { StatusHeader } from './components/StatusHeader';

const PAUSES: { mode: PauseMode; label: string }[] = [
  { mode: '15m', label: '15 min' },
  { mode: '1h', label: '1 hour' },
  { mode: 'session', label: 'Until Chrome restarts' },
];

function NavButton(props: { icon: ReactNode; label: string; onClick(): void }) {
  return (
    <button type="button" className="nav-btn" onClick={props.onClick}>
      {props.icon}
      <span>{props.label}</span>
    </button>
  );
}

export function App() {
  const { status, setStatus, refresh, error } = useStatus(1000);
  const { progress, setProgress } = useProgress();
  const now = useNow(1000);
  const [busy, setBusy] = useState(false);
  const [pausing, setPausing] = useState(false);
  useAccent(status?.character.design);

  async function run(action: () => Promise<StatusSnapshot | unknown>) {
    setBusy(true);
    try {
      const result = await action();
      if (result && typeof result === 'object' && 'enabled' in result)
        setStatus(result as StatusSnapshot);
      else await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!status) {
    return (
      <main className="popup">
        <div className="loading" role="status">
          {error ? `Couldn't reach Fixie (${error}).` : 'Waking Fixie up…'}
        </div>
      </main>
    );
  }

  const paused = status.pause !== null;
  const active = status.activeTab;

  return (
    <main className="popup">
      <StatusHeader
        status={status}
        now={now}
        onToggle={(enabled) => run(() => sendToWorker({ type: 'SET_ENABLED', enabled }))}
      />

      {progress && progress.unseen.length > 0 && (
        <UnlockToast
          unseen={progress.unseen}
          onView={() => openOptions('progress')}
          onDismiss={() => void sendToWorker({ type: 'ACK_UNLOCKS' }).then(setProgress)}
        />
      )}

      {paused && (
        <div className="banner">
          <span>
            <strong>Paused.</strong> Nothing gets closed.
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => run(() => sendToWorker({ type: 'RESUME' }))}
          >
            Resume
          </button>
        </div>
      )}

      {active && status.enabled && !paused && !status.relaxing && (
        <button
          type="button"
          className="btn btn-soft btn-block"
          disabled={busy}
          onClick={() => run(() => sendToWorker({ type: 'CANCEL_ACTIVE' }))}
        >
          Not now on {active.siteName} (5 min)
        </button>
      )}

      {status.lastClosed && (
        <div className="banner">
          <span>
            Closed <strong>{status.lastClosed.siteName || 'a tab'}</strong>{' '}
            {timeAgo(now - status.lastClosed.closedAt)}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => run(() => sendToWorker({ type: 'REOPEN_LAST' }))}
          >
            Reopen
          </button>
        </div>
      )}

      <section className="card focus-pop" aria-label="Focus">
        <FocusPanel
          name={status.character.name}
          design={status.character.design}
          intensity={status.character.intensity}
        />
      </section>

      <StatsRow status={status} />

      {status.enabled && !paused && (
        <div className="pause">
          <button
            type="button"
            className="btn btn-ghost btn-sm pause-toggle"
            aria-expanded={pausing}
            onClick={() => setPausing(!pausing)}
          >
            Pause {status.character.name}
          </button>
          {pausing && (
            <div className="pause-buttons">
              {[...PAUSES]
                .sort(
                  (a, b) =>
                    Number(b.mode === status.defaultPause) - Number(a.mode === status.defaultPause),
                )
                .map((p) => (
                  <button
                    key={p.mode}
                    type="button"
                    className="btn btn-soft btn-sm"
                    disabled={busy}
                    onClick={() => run(() => sendToWorker({ type: 'PAUSE', mode: p.mode }))}
                  >
                    {p.label}
                  </button>
                ))}
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={busy}
                title="Alt+Shift+S"
                onClick={() => run(() => sendToWorker({ type: 'EMERGENCY_STOP' }))}
              >
                Until I resume
              </button>
            </div>
          )}
        </div>
      )}

      <nav className="popup-nav" aria-label="Open in full page">
        <NavButton icon={<ChartIcon />} label="Progress" onClick={() => openOptions('progress')} />
        <NavButton icon={<GearIcon />} label="Settings" onClick={() => openOptions()} />
      </nav>
      {!status.onboardingComplete && (
        <button type="button" className="onboarding-link" onClick={() => openOptions('welcome')}>
          Finish setting up {status.character.name} →
        </button>
      )}
    </main>
  );
}
