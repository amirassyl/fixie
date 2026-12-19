import { useState } from 'react';
import {
  FOCUS_MINUTES_MAX,
  FOCUS_MINUTES_MIN,
  FOCUS_PRESETS_MINUTES,
} from '../../shared/constants';
import { completionMessage } from '../../shared/focus-messages';
import { sendToWorker } from '../../shared/messages';
import { parseMinutes } from '../../shared/settings';
import type { AnimationIntensity, CharacterDesignId, FocusKind } from '../../shared/types';
import { formatClock, formatMinutes, useFocus } from '../hooks';
import { CharacterPreview } from './CharacterPreview';
import { FocusRing } from './FocusRing';

const KIND_LABEL: Record<FocusKind, string> = {
  focus: 'Focusing',
  shortBreak: 'Short break',
  longBreak: 'Long break',
};

/** Start, follow and finish a focus session. Breaks are offered when one ends. */
export function FocusPanel(props: {
  name: string;
  design: CharacterDesignId;
  intensity?: AnimationIntensity;
}) {
  const { snap, setSnap } = useFocus(1000);
  const [preset, setPreset] = useState<number | 'custom' | 'open' | null>(null);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!snap) return <div className="focus-loading">Loading focus…</div>;

  const s = snap.settings;
  const current = snap.current;
  const presets = [...new Set([...FOCUS_PRESETS_MINUTES, s.focusMinutes])].sort((a, b) => a - b);
  const selected = preset ?? s.focusMinutes;

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }

  const start = async (kind: FocusKind = 'focus', minutesOverride?: number) => {
    const openEnded = minutesOverride === undefined && selected === 'open';
    let minutes = minutesOverride;
    if (minutes === undefined && selected === 'custom') {
      const parsed = parseMinutes(custom, FOCUS_MINUTES_MIN, FOCUS_MINUTES_MAX);
      if (!parsed.ok) {
        setError(parsed.error);
        return;
      }
      minutes = parsed.value;
    } else if (minutes === undefined && selected !== 'open' && selected !== 'custom') {
      minutes = selected;
    }
    const result = await run(() => sendToWorker({ type: 'FOCUS_START', kind, minutes, openEnded }));
    if (result && 'ok' in result) {
      setError(result.error);
      return;
    }
    if (result) {
      setSnap(result);
      setError(null);
    }
  };

  const act = async (type: 'FOCUS_PAUSE' | 'FOCUS_RESUME' | 'FOCUS_END' | 'FOCUS_ACK') => {
    const result = await run(() => sendToWorker({ type }));
    if (result) setSnap(result);
  };

  // Open-ended sessions have no end to fill toward, so the ring is simply full.
  const progress = !current ? 0 : current.open ? 1 : 1 - snap.remainingMs / current.durationMs;
  // ---- completion celebration ----
  if (snap.celebrate) {
    const c = snap.celebrate;
    const minutes = Math.round(c.focusedMs / 60_000);
    const wasFocus = c.kind === 'focus';
    const nextBreak = snap.nextBreak;
    return (
      <div className="focus-panel celebrating" aria-live="polite">
        <div className="focus-character">
          <CharacterPreview
            design={props.design}
            size={96}
            state="celebrating"
            intensity={props.intensity}
            name={props.name}
          />
        </div>
        <h2 className="focus-cheer">
          {wasFocus ? completionMessage(c.id, minutes, props.name) : 'Break is over'}
        </h2>
        <p className="focus-sub">
          {wasFocus
            ? `${formatMinutes(minutes)} of focus, logged.`
            : `${props.name} is ready when you are.`}
        </p>
        <div className="focus-actions">
          {wasFocus ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                void act('FOCUS_ACK').then(() =>
                  start(
                    nextBreak,
                    nextBreak === 'longBreak' ? s.longBreakMinutes : s.shortBreakMinutes,
                  ),
                )
              }
            >
              Start {nextBreak === 'longBreak' ? 'long' : 'short'} break
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void act('FOCUS_ACK').then(() => start('focus', s.focusMinutes))}
            >
              Focus again ({s.focusMinutes} min)
            </button>
          )}
          <button
            type="button"
            className="btn btn-soft"
            disabled={busy}
            onClick={() => void act('FOCUS_ACK')}
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  // ---- running / paused ----
  if (current) {
    const isFocus = current.kind === 'focus';
    return (
      <div className="focus-panel active">
        <FocusRing progress={progress} size={150} stroke={7} tone={isFocus ? 'focus' : 'break'}>
          <div className="focus-ring-inner">
            <span className="focus-time" role="timer" aria-live="off">
              {formatClock(snap.clockMs)}
            </span>
            <span className={`focus-kind ${current.status}`}>
              {current.status === 'paused' ? 'Paused' : KIND_LABEL[current.kind]}
            </span>
          </div>
        </FocusRing>
        <p className="focus-sub">
          {isFocus
            ? current.status === 'paused'
              ? `${props.name} is waiting for you.`
              : current.open
                ? `${props.name} keeps watch until you stop.`
                : `${props.name} is keeping watch quietly.`
            : 'Stretch, sip some water, look away from the screen.'}
        </p>
        <div className="focus-actions">
          {current.status === 'running' ? (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void act('FOCUS_PAUSE')}
            >
              Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void act('FOCUS_RESUME')}
            >
              Resume
            </button>
          )}
          <button
            type="button"
            className="btn btn-soft"
            disabled={busy}
            onClick={() => void act('FOCUS_END')}
          >
            {isFocus ? 'End session' : 'End break'}
          </button>
        </div>
      </div>
    );
  }

  // ---- idle: choose & start ----
  const pick = (choice: typeof preset) => {
    setPreset(choice);
    setError(null);
  };
  const chip = (choice: number | 'open' | 'custom', label: string) => (
    <button
      key={choice}
      type="button"
      role="radio"
      className="chip"
      aria-checked={selected === choice}
      onClick={() => pick(choice)}
    >
      {label}
    </button>
  );
  const length =
    selected === 'open' ? ' until I stop' : selected === 'custom' ? '' : ` for ${selected} min`;

  return (
    <div className="focus-panel idle">
      <h2 className="focus-title">Time to focus?</h2>
      <div className="chips focus-presets" role="radiogroup" aria-label="Focus length">
        {presets.map((m) => chip(m, `${m}m`))}
        {chip('open', 'Until I stop')}
        {chip('custom', 'Custom')}
      </div>
      {selected === 'custom' && (
        <label className="custom-delay-field focus-custom">
          <input
            className="text-input stepper-input boxed"
            inputMode="numeric"
            autoFocus
            value={custom}
            aria-invalid={error ? true : undefined}
            aria-label="Custom length in minutes"
            onChange={(e) => {
              setCustom(e.target.value);
              const parsed = parseMinutes(e.target.value, FOCUS_MINUTES_MIN, FOCUS_MINUTES_MAX);
              setError(parsed.ok ? null : parsed.error);
            }}
            onKeyDown={(e) => e.key === 'Enter' && void start()}
          />
          <span className="unit">minutes</span>
        </label>
      )}
      {error && (
        <p className="field-hint error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn btn-block btn-lg"
        disabled={busy}
        onClick={() => void start()}
      >
        Focus{length}
      </button>
    </div>
  );
}
