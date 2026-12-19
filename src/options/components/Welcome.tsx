import { useState } from 'react';
import type { Settings } from '../../shared/types';
import { DesignPicker } from '../../ui/components/DesignPicker';
import type { SettingsUpdater } from './Section';

export function Welcome(props: { settings: Settings; update: SettingsUpdater; onDone(): void }) {
  const { settings, update } = props;
  const [step, setStep] = useState(0);
  // The stricter choice helps most, so it comes first and is already picked.
  const [autoClose, setAutoClose] = useState(true);
  const { name, design } = settings.character;

  const finish = async () => {
    await update((s) => ({ ...s, autoClose, onboardingComplete: true }));
    props.onDone();
  };

  return (
    <section className="welcome card" aria-label="Welcome to Fixie">
      <span className="welcome-count">Step {step + 1} of 2</span>
      {step === 0 ? (
        <>
          <h1>Who should keep you focused?</h1>
          <p>
            When you drift onto a distracting site, they come over. When you ask a chatbot to do
            your thinking, they suggest a better question.
          </p>
          <DesignPicker
            value={design}
            onChange={(d) =>
              void update((s) => ({ ...s, character: { ...s.character, design: d } }))
            }
          />
          <div className="welcome-nav">
            <span />
            <button type="button" className="btn btn-lg" onClick={() => setStep(1)}>
              Continue
            </button>
          </div>
        </>
      ) : (
        <>
          <h1>What should {name} do with a distracting tab?</h1>
          <div className="mode-choices" role="radiogroup" aria-label="Distracting tabs">
            <button
              type="button"
              role="radio"
              aria-checked={autoClose}
              className="mode-choice suggested"
              onClick={() => setAutoClose(true)}
            >
              <span className="mode-title">Close the tab</span>
              <span className="row-desc">
                You're back to work without having to decide. Press Esc to keep a tab. Pinned tabs,
                tabs playing audio and tabs with typed text stay open.
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!autoClose}
              className="mode-choice"
              onClick={() => setAutoClose(false)}
            >
              <span className="mode-title">Just remind me</span>
              <span className="row-desc">You close each tab yourself.</span>
            </button>
          </div>
          <p className="access">
            Fixie works on the distracting sites, ChatGPT, Claude and Gemini. Only prompts it pauses
            are sent, to our server and OpenAI. You can turn that off in Settings.
          </p>
          <div className="welcome-nav">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
              Back
            </button>
            <button type="button" className="btn btn-lg" onClick={() => void finish()}>
              Done
            </button>
          </div>
        </>
      )}
    </section>
  );
}
