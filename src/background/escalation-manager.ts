import {
  MAX_ESCALATION_LEVEL,
  MIN_ESCALATED_DELAY_MS,
  SPEED_MULTIPLIER_MAX,
} from '../shared/constants';
import { dayKey } from '../shared/stats';
import type {
  ApproachPlan,
  BehaviorSettings,
  BlurMode,
  EscalationCurve,
  EscalationState,
  Gait,
  Mood,
  ResetFrequency,
  Settings,
} from '../shared/types';

/**
 * Escalation: every interception within a period (day or browser session) raises
 * the level for the next one, up to MAX_ESCALATION_LEVEL.
 *
 *   level 1 → casual pace at 1×
 *   level 2 → notices much sooner and runs
 *   level 3+ → max speed (capped by the user's max multiplier)
 */

/** Progress toward the max speed per level. With a 6× max: 1×, 3×, 6×. */
const STEADY = [0, 0.4, 1] as const;
const CURVE_EXPONENT: Record<EscalationCurve, number> = {
  gentle: 1.6, // slow start, late ramp
  linear: 1,
  steep: 0.55, // ramps up early
};

/** How much sooner the character notices you at each level (fraction of the base delay). */
const DELAY_FACTOR = [1, 0.42, 0.125] as const;

export function periodKey(frequency: ResetFrequency, now: number, sessionId: string): string {
  return frequency === 'daily' ? `day:${dayKey(now)}` : `session:${sessionId}`;
}

/** Interceptions so far in the current period (0 if the period rolled over). */
export function currentCount(state: EscalationState, key: string): number {
  return state.periodKey === key ? state.count : 0;
}

/** Level of the *next* appearance, given how many happened before it. */
export function levelForCount(countBefore: number): number {
  return Math.min(MAX_ESCALATION_LEVEL, Math.max(1, Math.floor(countBefore) + 1));
}

/** 0 at level 1 → 1 at the max level, shaped by the curve. */
export function escalationProgress(level: number, curve: EscalationCurve): number {
  const clamped = Math.min(MAX_ESCALATION_LEVEL, Math.max(1, level));
  return Math.pow(STEADY[Math.floor(clamped) - 1]!, CURVE_EXPONENT[curve]);
}

export function speedMultiplierForLevel(
  level: number,
  behavior: Pick<BehaviorSettings, 'escalationEnabled' | 'maxSpeedMultiplier' | 'escalationCurve'>,
): number {
  if (!behavior.escalationEnabled) return 1;
  const max = Math.min(SPEED_MULTIPLIER_MAX, Math.max(1, behavior.maxSpeedMultiplier));
  const value = 1 + (max - 1) * escalationProgress(level, behavior.escalationCurve);
  return Math.round(value * 100) / 100;
}

export function effectiveDelayMs(
  baseMs: number,
  level: number,
  escalationEnabled: boolean,
): number {
  if (!escalationEnabled) return baseMs;
  const idx = Math.min(DELAY_FACTOR.length, Math.max(1, level)) - 1;
  const scaled = Math.round(baseMs * DELAY_FACTOR[idx]!);
  return Math.max(Math.min(baseMs, MIN_ESCALATED_DELAY_MS), scaled);
}

export function moodForLevel(level: number): Mood {
  if (level >= 3) return 'frustrated';
  if (level === 2) return 'determined';
  return 'casual';
}

export function gaitFor(level: number, speedMultiplier: number, baseSpeed: number): Gait {
  return level >= 2 || speedMultiplier * baseSpeed >= 1.5 ? 'run' : 'walk';
}

/** From the third visit on, the page is blurred before the character even appears. */
export function blurFor(
  level: number,
  behavior: Pick<BehaviorSettings, 'blurPage' | 'escalationEnabled'>,
): BlurMode {
  if (!behavior.blurPage) return 'off';
  return behavior.escalationEnabled && level >= MAX_ESCALATION_LEVEL ? 'full' : 'grow';
}

export function messageForLevel(level: number, name: string): string | null {
  // Counts visits across all sites, so it never claims "this site again".
  if (level === 2) return `Back so soon? ${name} is speeding up.`;
  if (level >= 3) return `Max speed! ${name} believes in you.`;
  return null;
}

export interface PlanExtras {
  focusActive?: boolean;
}

export function buildPlan(
  level: number,
  settings: Settings,
  siteName: string,
  extras: PlanExtras = {},
): ApproachPlan {
  const { behavior, character } = settings;
  const speedMultiplier = speedMultiplierForLevel(level, behavior);
  const escalated = behavior.escalationEnabled ? level : 1;
  const focusActive = extras.focusActive ?? false;
  const levelMessage = behavior.escalationEnabled ? messageForLevel(level, character.name) : null;
  return {
    level,
    blur: blurFor(level, behavior),
    speedMultiplier,
    gait: gaitFor(escalated, speedMultiplier, behavior.speed),
    mood: behavior.escalationEnabled ? moodForLevel(level) : 'casual',
    message: levelMessage ?? (focusActive ? `You're mid-focus! ${character.name} is on it.` : null),
    autoClose: settings.autoClose,
    closeTimerSeconds: settings.closeTimerSeconds,
    siteName,
    character: { ...character },
    focusActive,
    behavior: {
      slingshotEnabled: behavior.slingshotEnabled,
      soundEnabled: behavior.soundEnabled,
      reducedMotion: behavior.reducedMotion,
      speed: behavior.speed,
    },
  };
}
