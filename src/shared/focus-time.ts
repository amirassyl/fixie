import type { ActiveFocusSession, OpenFocus } from './types';

/** Focus time so far in an open-ended session. */
export function openElapsedMs(open: OpenFocus, now: number): number {
  return open.focusedMs + (open.since === null ? 0 : Math.max(0, now - open.since));
}

type Timed = Pick<ActiveFocusSession, 'status' | 'endsAt' | 'remainingMs' | 'open'>;

/** What the timer shows: time left, or whole seconds so far for an open-ended session. */
export function focusClockMs(session: Timed, now: number): number {
  if (session.open) return Math.floor(openElapsedMs(session.open, now) / 1000) * 1000;
  return session.status === 'running'
    ? Math.max(0, (session.endsAt ?? now) - now)
    : Math.max(0, session.remainingMs);
}
