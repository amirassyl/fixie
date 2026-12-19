/**
 * Opens in place of a distracting tab Fixie just closed, when a question about earlier work is due.
 * What the person types is only for them: it is never saved or sent.
 */
import { useEffect, useState } from 'react';
import { GAPS_MS, nextDue } from '../recall/deck';
import { sendToWorker } from '../shared/messages';
import type { RecallItem } from '../shared/types';
import { CharacterPreview } from '../ui/components/CharacterPreview';
import { useAccent, useProgress, useRecallDeck, useSettings } from '../ui/hooks';
import { effectiveColor, effectiveEquipped } from '../shared/cosmetics';

const closedSite = new URLSearchParams(location.search).get('closed');

async function closeThisTab(): Promise<void> {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
}

/** Only the newest review page stays open, so ignored ones don't pile up. */
function useSingleReviewTab(): void {
  useEffect(() => {
    const channel = new BroadcastChannel('fixie-review');
    channel.onmessage = () => void closeThisTab();
    channel.postMessage('opened');
    return () => channel.close();
  }, []);
}

export function Review() {
  useSingleReviewTab();
  const { settings } = useSettings();
  const { progress } = useProgress();
  const deck = useRecallDeck();
  const [item, setItem] = useState<RecallItem | null>(null);
  const [draft, setDraft] = useState('');
  const [shown, setShown] = useState(false);
  const [result, setResult] = useState<'got' | 'missed' | null>(null);

  const color = settings && progress ? effectiveColor(settings, progress.inventory) : undefined;
  useAccent(color);

  // Pick a question once; grading it moves it out of the due list but not off the page.
  useEffect(() => {
    if (!item && deck) setItem(nextDue(deck, Date.now()));
  }, [item, deck]);

  if (!settings || !progress || !color || !deck) return null;
  const name = settings.character.name;
  const waiting = result ? nextDue(deck, Date.now()) : null;

  const grade = async (got: boolean) => {
    if (!item) return;
    await sendToWorker({ type: 'RECALL_GRADE', id: item.id, got });
    setResult(got ? 'got' : 'missed');
  };
  const next = () => {
    setItem(waiting);
    setDraft('');
    setShown(false);
    setResult(null);
  };
  // The gap the worker is about to use, or just used, for "Got it".
  const days = GAPS_MS[Math.min(item?.streak ?? 0, GAPS_MS.length - 1)]! / 86_400_000;
  const answered = shown || !item?.answer;

  return (
    <main className="review">
      <section className="review-card card" aria-label="Quick review">
        <div className="review-stage stage">
          <CharacterPreview
            design={settings.character.design}
            color={color}
            size={112}
            state={result === 'got' ? 'celebrating' : 'idle'}
            name={name}
            cosmetics={effectiveEquipped(progress.inventory)}
          />
        </div>
        <div className="review-body">
          {closedSite && (
            <p className="muted">
              {name} closed {closedSite}.
            </p>
          )}
          {!item ? (
            <>
              <h1>Nothing to review right now</h1>
              <div className="review-actions">
                <button type="button" className="btn btn-lg" onClick={() => void closeThisTab()}>
                  Back to work
                </button>
              </div>
            </>
          ) : result ? (
            <div aria-live="polite" className="review-done">
              <h1>
                {result === 'got' ? "Nice, it's sticking." : "That's fine, it takes a few tries."}
              </h1>
              <p>
                {result === 'got'
                  ? `I'll ask again ${days === 1 ? 'tomorrow' : `in ${days} days`}.`
                  : "I'll ask again soon."}
              </p>
              <div className="review-actions">
                {waiting && (
                  <button type="button" className="btn btn-soft btn-lg" onClick={next}>
                    One more question
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-lg"
                  autoFocus
                  onClick={() => void closeThisTab()}
                >
                  Back to work
                </button>
              </div>
            </div>
          ) : (
            <>
              <h1 id="question">{item.question}</h1>
              <textarea
                key={item.id}
                className="text-input review-input"
                aria-labelledby="question"
                placeholder="Answer from memory, in a few words"
                rows={3}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              {shown && (
                <div className="review-answer" role="status">
                  <strong>Key point</strong>
                  <p>{item.answer}</p>
                </div>
              )}
              <div className="review-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-lg"
                  onClick={() => void closeThisTab()}
                >
                  Skip
                </button>
                {answered ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-soft btn-lg"
                      onClick={() => void grade(false)}
                    >
                      Not yet
                    </button>
                    <button type="button" className="btn btn-lg" onClick={() => void grade(true)}>
                      Got it
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-lg" onClick={() => setShown(true)}>
                    Show key point
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
