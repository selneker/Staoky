/**
 * The spring engine designbookmark ships with its components, kept as values so the
 * demo's stiffness and damping can be asserted instead of trusted. `StarRating` uses
 * the same three springs; BottomBar keeps its own copy.
 */
export interface Spring {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

/** From the demo's `shared/tokens.css`: "stiffness damping". */
export const FILL = { k: 300, c: 24 };
export const POP = { k: 520, c: 13 };
export const ROLL = { k: 260, c: 22 };
/** One star lights every 50 ms, and a lighting star starts at 0.7 with a kick of 7. */
export const LIGHT_DELAY = 0.05;
export const POP_FROM = 0.7;
export const POP_KICK = 7;

export const make = (x: number, k: number, c: number): Spring => ({ x, v: 0, t: x, k, c });

export function step(spring: Spring, dt: number) {
  spring.v += (-spring.k * (spring.x - spring.t) - spring.c * spring.v) * dt;
  spring.x += spring.v * dt;
}

export const atRest = (spring: Spring) => Math.abs(spring.x - spring.t) < 0.001 && Math.abs(spring.v) < 0.001;
