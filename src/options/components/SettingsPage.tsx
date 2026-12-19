import { DELAY_MAX_SECONDS, DELAY_MIN_SECONDS } from '../../shared/constants';
import { sendToWorker } from '../../shared/messages';
import type { Settings } from '../../shared/types';
import { DesignPicker } from '../../ui/components/DesignPicker';
import { FocusPanel } from '../../ui/components/FocusPanel';
import { NameInput } from '../../ui/components/NameInput';
import { Row, Segmented, Slider, Toggle } from '../../ui/components/controls';
import { useRecallDeck } from '../../ui/hooks';
import { Section, type SettingsUpdater } from './Section';
import { Sites } from './Sites';

/** The few choices everyone makes. Everything else lives in the Lab (LabPage.tsx). */
export function SettingsPage({
  settings,
  update,
}: {
  settings: Settings;
  update: SettingsUpdater;
}) {
  const { character, coach } = settings;
  const { name } = character;
  const questions = useRecallDeck()?.length ?? 0;
  const setChar = (patch: Partial<Settings['character']>) =>
    void update((s) => ({ ...s, character: { ...s.character, ...patch } }));
  const setCoach = (patch: Partial<Settings['coach']>) =>
    void update((s) => ({ ...s, coach: { ...s.coach, ...patch } }));

  // Notifications use an optional permission: ask Chrome only when the user opts in.
  const setNotifications = async (on: boolean) => {
    let notifications = false;
    if (on) {
      notifications = await chrome.permissions.request({ permissions: ['notifications'] });
    } else {
      await chrome.permissions.remove({ permissions: ['notifications'] }).catch(() => false);
    }
    await update((s) => ({ ...s, focus: { ...s.focus, notifications } }));
  };

  return (
    <>
      <section id="focus" className="card" aria-label="Focus session">
        <div className="focus-home">
          <FocusPanel name={name} design={character.design} intensity={character.intensity} />
          <p className="focus-where">
            You can also start from the Fixie button in Chrome's toolbar (look under the puzzle
            piece).
          </p>
        </div>
        <Row title="Notify me when a session ends">
          <Toggle
            checked={settings.focus.notifications}
            label="Session notifications"
            onChange={(on) => void setNotifications(on)}
          />
        </Row>
      </section>

      <Section id="character" title="Your character">
        <DesignPicker value={character.design} onChange={(design) => setChar({ design })} />
        <div className="card">
          <Row title="Name">
            <NameInput value={name} label="Character name" onSave={(n) => setChar({ name: n })} />
          </Row>
        </div>
      </Section>

      <Section id="websites" title="Distracting sites">
        <Sites settings={settings} update={update} />
        <div className="card">
          <Row title={`${name} shows up after`}>
            <Slider
              value={settings.delaySeconds}
              min={DELAY_MIN_SECONDS}
              max={DELAY_MAX_SECONDS}
              step={1}
              label="Countdown in seconds"
              format={(v) => (v === 0 ? 'Right away' : `${v}s`)}
              onChange={(delaySeconds) => void update((s) => ({ ...s, delaySeconds }))}
            />
          </Row>
          <Row title="Then">
            <Segmented
              label="What happens next"
              value={settings.autoClose ? 'close' : 'remind'}
              options={[
                { value: 'close', label: 'Close the tab' },
                { value: 'remind', label: 'Just remind me' },
              ]}
              onChange={(v) => void update((s) => ({ ...s, autoClose: v === 'close' }))}
            />
          </Row>
        </div>
      </Section>

      <Section id="chatbots" title="Chatbots">
        <div className="card">
          <Row
            title="Pause prompts that skip the thinking"
            desc={`${name} suggests a better one in ChatGPT, Claude and Gemini.`}
          >
            <Toggle
              checked={coach.enabled}
              label="Prompt coach"
              onChange={(enabled) => setCoach({ enabled })}
            />
          </Row>
          {coach.enabled && (
            <Row
              title="Write suggestions with AI"
              desc="Sends only paused prompts, to Fixie's server and OpenAI."
            >
              <Toggle
                checked={coach.useAI}
                label="AI rewrites"
                onChange={(useAI) => setCoach({ useAI })}
              />
            </Row>
          )}
          <Row
            title="Quiz me later"
            desc="After a distracting tab closes, asks about something you worked on earlier."
          >
            {questions > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void sendToWorker({ type: 'RECALL_CLEAR' })}
              >
                Delete {questions} saved
              </button>
            )}
            <Toggle
              checked={coach.recall}
              label="Recall questions"
              onChange={(recall) => setCoach({ recall })}
            />
          </Row>
        </div>
      </Section>
    </>
  );
}
