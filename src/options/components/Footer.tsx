import { useRef } from 'react';
import { UPSTREAM_URL } from '../../shared/constants';

const CLICKS_TO_OPEN_LAB = 5;

export function Footer({ onWelcome }: { onWelcome(): void }) {
  const { version } = chrome.runtime.getManifest();
  const clicks = useRef(0);
  return (
    <footer className="footer">
      <details>
        <summary>Privacy</summary>
        <p>
          Settings, focus history, achievements, recall questions and the last closed tab's address
          stay in this browser. There are no accounts, analytics or ads. With AI suggestions on, a
          chatbot prompt that Fixie pauses is sent to Fixie's server and OpenAI to be rewritten.
          Fixie's server doesn't store it. Prompts that aren't paused are never sent.
        </p>
      </details>
      <details>
        <summary>Keyboard shortcuts</summary>
        <p>
          <kbd>Esc</kbd> send the character away · <kbd>Alt+Shift+P</kbd> quick pause ·{' '}
          <kbd>Alt+Shift+Z</kbd> reopen the last closed tab · <kbd>Alt+Shift+S</kbd> emergency stop
        </p>
        <button
          type="button"
          className="btn btn-soft btn-sm"
          onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
        >
          Change shortcuts
        </button>
      </details>
      <p className="footer-line">
        <button
          type="button"
          className="version"
          onClick={() => {
            clicks.current += 1;
            if (clicks.current < CLICKS_TO_OPEN_LAB) return;
            clicks.current = 0;
            location.hash = 'lab';
          }}
        >
          Fixie {version}
        </button>
        {' · '}
        <button type="button" className="link" onClick={onWelcome}>
          Show the welcome again
        </button>
        {' · '}
        Built on{' '}
        <a href={UPSTREAM_URL} target="_blank" rel="noreferrer">
          Tablin
        </a>{' '}
        by Krishiv Vaid (MIT). Site logos belong to their owners.
      </p>
    </footer>
  );
}
