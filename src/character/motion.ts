/** Easing shared by the drawn characters and the X they close. */
import { clamp } from './CharacterPhysics';

/** Ease-in-out with no jolt at either end. */
export const ease = (v: number): number => {
  const k = clamp(v, 0, 1);
  return k * k * k * (k * (k * 6 - 15) + 10);
};

/** Eased 0..1 while v goes from a to b. */
export const part = (v: number, a: number, b: number): number => ease((v - a) / (b - a));

/** A bump: 0 at a and b, 1 halfway, flat at both ends. */
export const bump = (v: number, a: number, b: number): number =>
  Math.sin(Math.PI * clamp((v - a) / (b - a), 0, 1)) ** 2;
