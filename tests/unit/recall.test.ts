import { describe, expect, it } from 'vitest';
import {
  addNote,
  builtInNote,
  cleanNote,
  GAPS_MS,
  grade,
  MAX_ITEMS,
  MAX_QUESTION_CHARS,
  nextDue,
  RETRY_MS,
  validateDeck,
} from '../../src/recall/deck';
import { isContentMessage, isTablinMessage } from '../../src/shared/messages';
import { defaultSettings, validateSettings } from '../../src/shared/settings';
import { harness, REVIEW, YT } from './helpers';

const NOW = 1_000_000;
const note = (question: string, answer = 'Because.') => ({ question, answer });
const one = addNote([], note('Why?'), 'a', NOW);

describe('recall deck', () => {
  it('asks a new question at the next distraction, and never twice for the same one', () => {
    expect(nextDue(one, NOW)?.id).toBe('a');
    expect(addNote(one, note(' why? '), 'b', NOW)).toEqual(one);
  });

  it('spaces out remembered questions and repeats the last gap', () => {
    let deck = one;
    let now = NOW;
    for (const gap of [...GAPS_MS, GAPS_MS.at(-1)!]) {
      deck = grade(deck, 'a', true, now);
      expect(nextDue(deck, now + gap - 1)).toBeNull();
      now += gap;
      expect(nextDue(deck, now)?.id).toBe('a');
    }
  });

  it('brings a missed question back soon and starts its spacing again', () => {
    const missed = grade(grade(one, 'a', true, NOW), 'a', false, NOW);
    expect(missed[0]).toMatchObject({ streak: 0, dueAt: NOW + RETRY_MS });
    expect(grade(missed, 'a', true, NOW)[0]!.dueAt).toBe(NOW + GAPS_MS[0]);
  });

  it('asks the longest-waiting question first and ignores unknown ids', () => {
    const deck = addNote(one, note('How?'), 'b', NOW - 5);
    expect(nextDue(deck, NOW)?.id).toBe('b');
    expect(grade(deck, 'nope', true, NOW)).toEqual(deck);
  });

  it('stays small and drops the oldest questions', () => {
    let deck = one;
    for (let i = 0; i < MAX_ITEMS; i++) deck = addNote(deck, note(`Q${i}`), `${i}`, NOW);
    expect(deck).toHaveLength(MAX_ITEMS);
    expect(deck.some((i) => i.id === 'a')).toBe(false);
  });

  it('cleans what it is given and drops damaged entries', () => {
    expect(cleanNote({ question: ' ', answer: 'x' })).toBeNull();
    expect(cleanNote({ question: 'x'.repeat(999) })!.question).toHaveLength(MAX_QUESTION_CHARS);
    expect(validateDeck('nope')).toEqual([]);
    expect(validateDeck([null, { id: 'x', question: 'Q' }, ...one])).toEqual(one);
  });

  it('has a built-in question in English and Japanese', () => {
    expect(builtInNote('Solve 3x + 5 = 20').question).toContain('Solve 3x + 5 = 20');
    expect(builtInNote('この問題を解いて').question).toContain('自分の言葉');
  });
});

describe('review page', () => {
  async function close(recall: boolean, dueIn = 0, failCreate = false) {
    const h = await harness((s) => ({
      ...s,
      autoClose: true,
      coach: { ...s.coach, recall },
    }));
    await h.store.setRecall(addNote([], note('Why?'), 'a', h.clock.now() + dueIn));
    h.tabs.add({ id: 1, url: YT, active: true, windowId: 7, index: 3 });
    await h.manager.handlePageReady(1, YT);
    h.clock.advance(12_000);
    await h.manager.handleCountdownElapsed(1);
    const order: string[] = [];
    const { create, remove } = h.tabs;
    h.tabs.create = async (props) => {
      order.push('create');
      if (failCreate) throw new Error('no window');
      return create.call(h.tabs, props);
    };
    h.tabs.remove = async (id) => {
      order.push('remove');
      return remove.call(h.tabs, id);
    };
    expect(h.tabs.created).toEqual([]);
    h.clock.advance(60_000);
    expect(await h.manager.requestClose(1, 'auto', false)).toEqual({ ok: true });
    expect(h.tabs.removed).toEqual([1]);
    return { created: h.tabs.created, order };
  }

  it('opens in place of the closed tab, before it goes, when a question is due', async () => {
    const { created, order } = await close(true);
    expect(created).toEqual([{ url: `${REVIEW}?closed=YouTube`, windowId: 7, index: 4 }]);
    expect(order).toEqual(['create', 'remove']);
  });

  it('stays away when no question is due or the setting is off', async () => {
    expect((await close(true, 600_000)).created).toEqual([]);
    expect((await close(false)).created).toEqual([]);
  });

  it('still closes the tab if the page cannot open', async () => {
    expect((await close(true, 0, true)).order).toEqual(['create', 'remove']);
  });
});

describe('recall setting and messages', () => {
  it('is on by default, including for settings saved before it existed', () => {
    const old = { ...defaultSettings(), coach: { enabled: true, useAI: false } };
    expect(validateSettings(old).coach).toEqual({ enabled: true, useAI: false, recall: true });
  });

  it('checks message shapes', () => {
    expect(isTablinMessage({ type: 'RECALL_SAVE', question: 'Q', answer: '' })).toBe(true);
    expect(isTablinMessage({ type: 'RECALL_SAVE', question: 'Q' })).toBe(false);
    expect(isTablinMessage({ type: 'RECALL_GRADE', id: 'a', got: true })).toBe(true);
    expect(isTablinMessage({ type: 'RECALL_GRADE', id: 'a', got: 'yes' })).toBe(false);
    // Only Fixie's own pages may grade.
    expect(isContentMessage({ type: 'RECALL_GRADE', id: 'a', got: true })).toBe(false);
  });
});
