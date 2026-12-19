import { useState } from 'react';
import { speedMultiplierForLevel } from '../../background/escalation-manager';
import {
  BREAK_MINUTES_MAX,
  BREAK_MINUTES_MIN,
  CLOSE_TIMER_MAX_SECONDS,
  CLOSE_TIMER_MIN_SECONDS,
  FOCUS_MINUTES_MIN,
  MAX_ESCALATION_LEVEL,
  SPEED_MULTIPLIER_MAX,
  SPEED_MULTIPLIER_MIN,
  SPEED_SETTING_MAX,
  SPEED_SETTING_MIN,
} from '../../shared/constants';
import { resetLab, siteDelaySeconds } from '../../shared/settings';
import type { Settings, SiteRule } from '../../shared/types';
import { DelayPicker } from '../../ui/components/DelayPicker';
import { Row, Segmented, Slider, Toggle } from '../../ui/components/controls';
import { Section, type SettingsUpdater } from './Section';

function SiteDelay(props: {
  site: SiteRule;
  settings: Settings;
  onChange(delay: SiteRule['delay']): void;
}) {
  const { site, settings } = props;
  const [open, setOpen] = useState(false);
  const inherits = site.delay.mode === 'inherit';
  return (
    <div className="site-block">
      <Row title={site.name}>
        <button
          type="button"
          className="delay-button"
          aria-expanded={open}
          aria-label={`Countdown for ${site.name}. Change`}
          onClick={() => setOpen(!open)}
        >
          {siteDelaySeconds(settings, site)}s{inherits ? ' · default' : ''}
        </button>
      </Row>
      {open && (
        <div className="site-delay">
          <DelayPicker
            value={site.delay}
            globalSeconds={settings.delaySeconds}
            label={`Countdown for ${site.name}`}
            onChange={props.onChange}
          />
        </div>
      )}
    </div>
  );
}

/** Tuning knobs for experiments. Hidden: open with #lab or five clicks on the version number. */
export function LabPage({ settings, update }: { settings: Settings; update: SettingsUpdater }) {
  const { behavior: b, focus: f, character: c } = settings;
  const [done, setDone] = useState(false);
  const change = (fn: (s: Settings) => Settings) => {
    setDone(false);
    void update(fn);
  };
  const setB = (patch: Partial<Settings['behavior']>) =>
    change((s) => ({ ...s, behavior: { ...s.behavior, ...patch } }));
  const setF = (patch: Partial<Settings['focus']>) =>
    change((s) => ({ ...s, focus: { ...s.focus, ...patch } }));
  const setC = (patch: Partial<Settings['character']>) =>
    change((s) => ({ ...s, character: { ...s.character, ...patch } }));
  const speeds = Array.from(
    { length: MAX_ESCALATION_LEVEL },
    (_, i) => `${speedMultiplierForLevel(i + 1, b).toFixed(1)}×`,
  ).join(' → ');

  return (
    <>
      <div className="card lab-head">
        <p>
          Settings for experiments. Reset puts everything on this page back to its default and
          leaves your main settings alone.
        </p>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void update(resetLab).then(() => setDone(true))}
        >
          Reset the Lab
        </button>
        <span role="status" className="form-message">
          {done ? 'Back to defaults.' : ''}
        </span>
      </div>

      <Section id="lab-closing" title="Timing">
        <div className="card">
          <Row title="Wait at the X" desc="Only when closing tabs is on.">
            <Slider
              value={settings.closeTimerSeconds}
              min={CLOSE_TIMER_MIN_SECONDS}
              max={CLOSE_TIMER_MAX_SECONDS}
              step={1}
              label="Close timer in seconds"
              format={(v) => (v === 0 ? 'None' : `${v}s`)}
              onChange={(closeTimerSeconds) => change((s) => ({ ...s, closeTimerSeconds }))}
            />
          </Row>
          <Row title="Countdown when you switch tabs">
            <Segmented
              label="Switch-away behavior"
              value={b.switchAway}
              options={[
                { value: 'pause', label: 'Pause it' },
                { value: 'restart', label: 'Start over' },
              ]}
              onChange={(switchAway) => setB({ switchAway })}
            />
          </Row>
          <Row title="Leave tabs playing audio open">
            <Toggle
              checked={b.protectAudible}
              label="Protect tabs playing audio"
              onChange={(protectAudible) => setB({ protectAudible })}
            />
          </Row>
          <Row title="Quick pause" desc="Used by Alt+Shift+P and listed first in the popup.">
            <Segmented
              label="Default pause duration"
              value={settings.defaultPause}
              options={[
                { value: '15m', label: '15 min' },
                { value: '1h', label: '1 hour' },
              ]}
              onChange={(defaultPause) => change((s) => ({ ...s, defaultPause }))}
            />
          </Row>
        </div>
      </Section>

      <Section id="lab-sites" title="Countdown per site">
        <div className="card">
          {settings.sites.map((site) => (
            <SiteDelay
              key={site.id}
              site={site}
              settings={settings}
              onChange={(delay) =>
                change((s) => ({
                  ...s,
                  sites: s.sites.map((x) => (x.id === site.id ? { ...x, delay } : x)),
                }))
              }
            />
          ))}
        </div>
      </Section>

      <Section id="lab-speed" title="Speed">
        <div className="card">
          <Row title="Base speed">
            <Slider
              value={b.speed}
              min={SPEED_SETTING_MIN}
              max={SPEED_SETTING_MAX}
              step={0.05}
              label="Base speed"
              format={(v) => `${v.toFixed(2)}×`}
              onChange={(speed) => setB({ speed })}
            />
          </Row>
          <Row title="Faster on repeat visits" desc={`Now: ${speeds}`}>
            <Toggle
              checked={b.escalationEnabled}
              label="Escalation"
              onChange={(escalationEnabled) => setB({ escalationEnabled })}
            />
          </Row>
          <Row title="Top speed">
            <Slider
              value={b.maxSpeedMultiplier}
              min={SPEED_MULTIPLIER_MIN}
              max={SPEED_MULTIPLIER_MAX}
              step={0.1}
              label="Maximum speed multiplier"
              format={(v) => `${v.toFixed(1)}×`}
              onChange={(maxSpeedMultiplier) => setB({ maxSpeedMultiplier })}
            />
          </Row>
          <Row title="Curve">
            <Segmented
              label="Escalation curve"
              value={b.escalationCurve}
              options={[
                { value: 'gentle', label: 'Gentle' },
                { value: 'linear', label: 'Steady' },
                { value: 'steep', label: 'Steep' },
              ]}
              onChange={(escalationCurve) => setB({ escalationCurve })}
            />
          </Row>
          <Row title="Visits start over">
            <Segmented
              label="Escalation reset"
              value={b.resetFrequency}
              options={[
                { value: 'daily', label: 'Every day' },
                { value: 'session', label: 'When Chrome restarts' },
              ]}
              onChange={(resetFrequency) => setB({ resetFrequency })}
            />
          </Row>
        </div>
      </Section>

      <Section id="lab-movement" title="Look and movement">
        <div className="card">
          <Row
            title="Blur the page"
            desc="Grows as the character gets closer. From the third visit, right away."
          >
            <Toggle
              checked={b.blurPage}
              label="Blur the page"
              onChange={(blurPage) => setB({ blurPage })}
            />
          </Row>
          <Row title="Size">
            <Segmented
              label="Character size"
              value={c.size}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'medium', label: 'Medium' },
                { value: 'large', label: 'Large' },
              ]}
              onChange={(size) => setC({ size })}
            />
          </Row>
          <Row title="Bounciness">
            <Segmented
              label="Animation intensity"
              value={c.intensity}
              options={[
                { value: 'calm', label: 'Calm' },
                { value: 'normal', label: 'Normal' },
                { value: 'lively', label: 'Lively' },
              ]}
              onChange={(intensity) => setC({ intensity })}
            />
          </Row>
          <Row title="Reduced motion">
            <Segmented
              label="Reduced motion"
              value={b.reducedMotion}
              options={[
                { value: 'system', label: 'System' },
                { value: 'reduce', label: 'Reduce' },
                { value: 'full', label: 'Full' },
              ]}
              onChange={(reducedMotion) => setB({ reducedMotion })}
            />
          </Row>
          <Row title="Slingshot" desc="Pull the character back and let go to launch it.">
            <Toggle
              checked={b.slingshotEnabled}
              label="Slingshot"
              onChange={(slingshotEnabled) => setB({ slingshotEnabled })}
            />
          </Row>
          <Row title="Sounds">
            <Toggle
              checked={b.soundEnabled}
              label="Sound effects"
              onChange={(soundEnabled) => setB({ soundEnabled })}
            />
          </Row>
        </div>
      </Section>

      <Section id="lab-focus" title="Focus sessions">
        <div className="card">
          <Row title="Focus length">
            <Slider
              value={f.focusMinutes}
              min={FOCUS_MINUTES_MIN}
              max={120}
              step={1}
              label="Default focus minutes"
              format={(v) => `${v} min`}
              onChange={(focusMinutes) => setF({ focusMinutes })}
            />
          </Row>
          <Row title="Short break">
            <Slider
              value={f.shortBreakMinutes}
              min={BREAK_MINUTES_MIN}
              max={30}
              step={1}
              label="Short break minutes"
              format={(v) => `${v} min`}
              onChange={(shortBreakMinutes) => setF({ shortBreakMinutes })}
            />
          </Row>
          <Row title="Long break">
            <Slider
              value={f.longBreakMinutes}
              min={BREAK_MINUTES_MIN}
              max={BREAK_MINUTES_MAX}
              step={1}
              label="Long break minutes"
              format={(v) => `${v} min`}
              onChange={(longBreakMinutes) => setF({ longBreakMinutes })}
            />
          </Row>
          <Row title="Long break every">
            <Slider
              value={f.sessionsBeforeLongBreak}
              min={2}
              max={8}
              step={1}
              label="Sessions before a long break"
              format={(v) => `${v} sessions`}
              onChange={(sessionsBeforeLongBreak) => setF({ sessionsBeforeLongBreak })}
            />
          </Row>
          <Row title="Start breaks automatically">
            <Toggle
              checked={f.autoStartBreaks}
              label="Start breaks automatically"
              onChange={(autoStartBreaks) => setF({ autoStartBreaks })}
            />
          </Row>
          <Row title="Allow distracting sites during breaks">
            <Toggle
              checked={f.relaxDuringBreaks}
              label="Relax during breaks"
              onChange={(relaxDuringBreaks) => setF({ relaxDuringBreaks })}
            />
          </Row>
        </div>
      </Section>
    </>
  );
}
