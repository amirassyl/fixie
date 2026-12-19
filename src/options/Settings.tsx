import { useEffect, useState } from 'react';
import { sendToWorker } from '../shared/messages';
import { CharacterPreview } from '../ui/components/CharacterPreview';
import { UnlockToast } from '../ui/components/UnlockToast';
import { useAccent, useProgress, useSettings } from '../ui/hooks';
import { Footer } from './components/Footer';
import { LabPage } from './components/LabPage';
import { ProgressPage } from './components/ProgressPage';
import { SettingsPage } from './components/SettingsPage';
import { Welcome } from './components/Welcome';

type Page = 'settings' | 'progress' | 'lab';

const LABELS: Record<Page, string> = { settings: 'Settings', progress: 'Progress', lab: 'Lab' };

function pageFor(hash: string): Page {
  if (hash === '#lab') return 'lab';
  if (hash === '#progress' || hash === '#achievements') return 'progress';
  return 'settings';
}

export function Settings() {
  const { settings, update } = useSettings();
  const { progress, setProgress } = useProgress();
  const [welcome, setWelcome] = useState(() => location.hash === '#welcome');
  const [page, setPage] = useState<Page>(() => pageFor(location.hash));
  useAccent(settings?.character.design);

  useEffect(() => {
    if (settings && !settings.onboardingComplete) setWelcome(true);
  }, [settings]);

  useEffect(() => {
    const onHash = () => {
      setPage(pageFor(location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Deep links from the popup (#websites, #achievements, …): scroll once content exists.
  const loaded = settings !== null && progress !== null;
  useEffect(() => {
    const id = location.hash.slice(1);
    if (loaded && id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
  }, [loaded]);

  if (!settings) return <div className="page-loading">Loading…</div>;

  if (welcome) {
    return (
      <main className="page">
        <Welcome
          settings={settings}
          update={update}
          onDone={() => {
            setWelcome(false);
            setPage('settings');
            history.replaceState(null, '', location.pathname);
            window.scrollTo({ top: 0 });
          }}
        />
      </main>
    );
  }

  const tabs: Page[] = page === 'lab' ? ['settings', 'progress', 'lab'] : ['settings', 'progress'];

  return (
    <div className="page">
      <header className="page-head">
        <CharacterPreview
          design={settings.character.design}
          size={40}
          state="idle"
          name={settings.character.name}
        />
        <span className="brand-name">Fixie</span>
        <nav className="segmented" aria-label="Pages">
          {tabs.map((p) => (
            <a key={p} href={`#${p}`} aria-current={page === p ? 'page' : undefined}>
              {LABELS[p]}
            </a>
          ))}
        </nav>
      </header>
      <main className="content">
        {page === 'settings' && <SettingsPage settings={settings} update={update} />}
        {page === 'progress' && progress && <ProgressPage progress={progress} />}
        {page === 'lab' && <LabPage settings={settings} update={update} />}
      </main>
      <Footer onWelcome={() => setWelcome(true)} />
      {progress && progress.unseen.length > 0 && (
        <div className="toast-dock">
          <UnlockToast
            unseen={progress.unseen}
            onView={() => (location.hash = 'progress')}
            onDismiss={() => void sendToWorker({ type: 'ACK_UNLOCKS' }).then(setProgress)}
          />
        </div>
      )}
    </div>
  );
}
