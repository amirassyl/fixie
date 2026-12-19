/**
 * The recall deck: one question per topic Fixie coached, asked again at growing gaps when the
 * person drifts to a distracting site. Everything here stays in this browser.
 */
import type { RecallItem, RecallNote } from '../shared/types';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Wait after each "Got it" in a row. The last one repeats. */
export const GAPS_MS = [1 * DAY, 3 * DAY, 7 * DAY, 21 * DAY] as const;
/** Wait after "Not yet". */
export const RETRY_MS = 10 * MINUTE;
export const MAX_ITEMS = 100;
export const MAX_QUESTION_CHARS = 240;
export const MAX_ANSWER_CHARS = 400;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Trims a question and key point to size, or returns null if there is no question. */
export function cleanNote(raw: { question?: unknown; answer?: unknown } | null): RecallNote | null {
  if (typeof raw?.question !== 'string' || !raw.question.trim()) return null;
  return {
    question: clip(raw.question.trim(), MAX_QUESTION_CHARS),
    answer: typeof raw.answer === 'string' ? clip(raw.answer.trim(), MAX_ANSWER_CHARS) : '',
  };
}

export function validateDeck(raw: unknown): RecallItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: Partial<RecallItem> | null) => {
    const note = cleanNote(item);
    if (!note || typeof item?.id !== 'string') return [];
    if (!isNum(item.createdAt) || !isNum(item.dueAt) || !isNum(item.streak)) return [];
    const streak = Math.max(0, Math.floor(item.streak));
    return [{ id: item.id, ...note, createdAt: item.createdAt, dueAt: item.dueAt, streak }];
  });
}

/** Adds a question, due at the next distraction. A question already in the deck keeps its place. */
export function addNote(
  deck: RecallItem[],
  note: RecallNote,
  id: string,
  now: number,
): RecallItem[] {
  if (deck.some((item) => same(item.question, note.question))) return deck;
  return [...deck, { id, ...note, createdAt: now, dueAt: now, streak: 0 }].slice(-MAX_ITEMS);
}

/** The question that has been waiting longest, or null if none is due. */
export function nextDue(deck: RecallItem[], now: number): RecallItem | null {
  return deck
    .filter((item) => item.dueAt <= now)
    .reduce<RecallItem | null>(
      (best, item) => (best && best.dueAt <= item.dueAt ? best : item),
      null,
    );
}

/** Records "Got it" or "Not yet" and sets when the question comes back. */
export function grade(deck: RecallItem[], id: string, got: boolean, now: number): RecallItem[] {
  return deck.map((item) => {
    if (item.id !== id) return item;
    if (!got) return { ...item, streak: 0, dueAt: now + RETRY_MS };
    const gap = GAPS_MS[Math.min(item.streak, GAPS_MS.length - 1)]!;
    return { ...item, streak: item.streak + 1, dueAt: now + gap };
  });
}

/** Used when the coach server gave no question: ask for the idea in their own words. */
export function builtInNote(prompt: string): RecallNote {
  const topic = clip(prompt.replace(/\s+/g, ' ').trim(), 90);
  return /[\u3040-\u30ff]/.test(prompt)
    ? { question: `「${topic}」のポイントは？自分の言葉で言ってみましょう。`, answer: '' }
    : { question: `You asked: “${topic}” What's the key idea, in your own words?`, answer: '' };
}
