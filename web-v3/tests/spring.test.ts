import { describe, expect, it } from 'vitest';
import { FILL, LIGHT_DELAY, POP, POP_FROM, POP_KICK, ROLL, atRest, make, step } from '../lib/spring';

describe('designbookmark springs', () => {
  it('keeps the values the reference tokens.css declares', () => {
    // --spring-* read as "stiffness damping"; the rating uses three of them.
    expect(FILL).toEqual({ k: 300, c: 24 });
    expect(POP).toEqual({ k: 520, c: 13 });
    expect(ROLL).toEqual({ k: 260, c: 22 });
    expect(LIGHT_DELAY).toBe(0.05);
    expect([POP_FROM, POP_KICK]).toEqual([0.7, 7]);
  });

  it('settles on its target without overshooting past the damping it has', () => {
    const spring = make(0, FILL.k, FILL.c);
    spring.t = 1;
    let peak = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      step(spring, 1 / 60);
      peak = Math.max(peak, spring.x);
    }
    expect(spring.x).toBeCloseTo(1, 2);
    expect(atRest(spring)).toBe(true);
    // Damping 24 on stiffness 300 is the demo's fill: slow enough to be read.
    expect(peak).toBeGreaterThan(1);
  });

  it('snaps a star that starts from the pop kick', () => {
    // Same as the component: the spring rests at 1, then a lighting star is squashed
    // to 0.7 and kicked with a velocity of 7, so it pops past 1 before settling.
    const pop = make(1, POP.k, POP.c);
    pop.x = POP_FROM;
    pop.v = POP_KICK;
    let peak = 0;
    for (let frame = 0; frame < 240; frame += 1) {
      step(pop, 1 / 240);
      peak = Math.max(peak, pop.x);
    }
    expect(peak).toBeGreaterThan(1.1);
    expect(pop.x).toBeCloseTo(1, 2);
  });
});
