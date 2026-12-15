'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { FILL, LIGHT_DELAY, POP, POP_FROM, POP_KICK, ROLL, atRest, make, step } from '@/lib/spring';

/**
 * Star rating from designbookmark, rebuilt on the project's own spring engine (the
 * same one BottomBar uses). The demo's springs are kept exactly: fill 300/24,
 * pop 520/13, word roll 260/22, a pop that starts squashed at 0.7 with a kick of 7,
 * and one star lighting every 50 ms. The demo's colours are adapted: the reference
 * fills with a `--yellow` token that Design Web V3 does not define, so the stars fill
 * with `--ink` here. The demo's autoplay loop is deliberately left out: this is a real
 * form, and it must never fight the pointer.
 */
const STARS = [1, 2, 3, 4, 5];
const WORDS = ['Décevant', 'Moyen', 'Bien', 'Très bien', 'Excellent'];

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export interface StarRatingProps {
  value: number;
  onChange: (rating: number) => void;
  /** Accessible name of the group, e.g. « Votre note ». */
  label?: string;
}

export function StarRating({ value, onChange, label = 'Votre note' }: StarRatingProps) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const svgs = useRef<Array<SVGSVGElement | null>>([]);
  const paths = useRef<Array<SVGPathElement | null>>([]);
  const wordRef = useRef<HTMLSpanElement>(null);
  const [pointer, setPointer] = useState(0);

  // What is lit right now: the pointed star while hovering, the value otherwise.
  const lit = useRef(0);
  lit.current = pointer > 0 ? pointer : value;

  const rig = useRef({
    stars: STARS.map(() => ({ fill: make(0, FILL.k, FILL.c), pop: make(1, POP.k, POP.c), on: false, wait: 0 })),
    word: make(0, ROLL.k, ROLL.c),
    raf: 0,
    last: 0,
  });

  const paint = useCallback(() => {
    const r = rig.current;
    r.stars.forEach((star, index) => {
      const amount = clamp(star.fill.x, 0, 1);
      const path = paths.current[index];
      const svg = svgs.current[index];
      if (path) {
        path.style.fill =
          amount > 0.01 ? `color-mix(in srgb, var(--ink) ${(amount * 100).toFixed(1)}%, var(--star-empty))` : '';
      }
      if (svg) svg.style.transform = `scale(${star.pop.x.toFixed(4)})`;
    });
    if (wordRef.current) wordRef.current.style.transform = `translateY(${(-20 * clamp(r.word.x, 0, 4)).toFixed(2)}px)`;
  }, []);

  const animate = useCallback(() => {
    const r = rig.current;
    const now = performance.now();
    const dt = Math.min((now - r.last) / 1000, 1 / 30);
    r.last = now;

    // The demo sub-steps the simulation so a dropped frame does not change the feel.
    const sub = 4;
    for (let k = 0; k < sub; k++) {
      const slice = dt / sub;
      r.stars.forEach((star) => {
        if (star.wait > 0) {
          star.wait -= slice;
          if (star.wait <= 0) {
            star.fill.t = star.on ? 1 : 0;
            if (star.on) {
              star.pop.x = POP_FROM;
              star.pop.v = POP_KICK;
            }
          }
        }
        step(star.fill, slice);
        step(star.pop, slice);
      });
      step(r.word, slice);
    }

    paint();

    const moving =
      r.stars.some((star) => star.wait > 0 || !atRest(star.fill) || !atRest(star.pop)) || !atRest(r.word);
    if (moving) {
      r.raf = requestAnimationFrame(animate);
      return;
    }
    // Settle exactly, then stop: no loop runs while the control is idle.
    r.stars.forEach((star) => {
      star.fill.x = star.fill.t;
      star.fill.v = 0;
      star.pop.x = star.pop.t;
      star.pop.v = 0;
    });
    r.word.x = r.word.t;
    r.word.v = 0;
    paint();
    r.raf = 0;
  }, [paint]);

  const start = useCallback(() => {
    const r = rig.current;
    if (r.raf) return;
    r.last = performance.now();
    r.raf = requestAnimationFrame(animate);
  }, [animate]);

  /** Lights every star up to `count`, with the demo's stagger and pop. */
  const light = useCallback(
    (count: number) => {
      const r = rig.current;
      const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      r.word.t = Math.max(0, count - 1);
      r.stars.forEach((star, index) => {
        const on = index < count;
        if (on === star.on) return;
        star.on = on;
        if (reduced) {
          star.fill.t = on ? 1 : 0;
          star.fill.x = star.fill.t;
          star.fill.v = 0;
          star.pop.x = 1;
          star.pop.v = 0;
          return;
        }
        star.wait = on ? index * LIGHT_DELAY : 0;
        // A zero delay fires now, like the demo's `after(0, …)`; anything longer waits
        // for the countdown in the frame loop.
        if (star.wait <= 0) {
          star.fill.t = on ? 1 : 0;
          if (on) {
            star.pop.x = POP_FROM;
            star.pop.v = POP_KICK;
          }
        }
      });
      if (reduced) {
        r.word.x = r.word.t;
        paint();
        return;
      }
      start();
    },
    [paint, start],
  );

  useEffect(() => {
    light(lit.current);
    // The springs own the DOM from here on; the effect only follows the value.
  }, [light, value, pointer]);

  useEffect(
    () => () => {
      const r = rig.current;
      if (r.raf) cancelAnimationFrame(r.raf);
    },
    [],
  );

  const focusStar = (rating: number) => {
    buttons.current[rating - 1]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, star: number) => {
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? clamp(star + 1, 1, 5)
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? clamp(star - 1, 1, 5)
          : event.key === 'Home'
            ? 1
            : event.key === 'End'
              ? 5
              : null;
    if (next === null) return;
    event.preventDefault();
    onChange(next);
    focusStar(next);
  };

  return (
    <div className="rate">
      <div className="rate-stars" role="radiogroup" aria-label={label} onPointerLeave={() => setPointer(0)}>
        {STARS.map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} étoile${star > 1 ? 's' : ''}`}
            tabIndex={value === star || (value === 0 && star === 1) ? 0 : -1}
            className="rate-star"
            ref={(node) => {
              buttons.current[star - 1] = node;
            }}
            onPointerEnter={() => setPointer(star)}
            onFocus={() => setPointer(star)}
            onKeyDown={(event) => onKeyDown(event, star)}
            onClick={() => onChange(star)}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              ref={(node) => {
                svgs.current[star - 1] = node;
              }}
            >
              <path
                d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z"
                ref={(node) => {
                  paths.current[star - 1] = node;
                }}
              />
            </svg>
          </button>
        ))}
      </div>
      {/* The demo rolls the word under the stars; the row is 20 px high and clips. */}
      <p className="rate-word" aria-hidden="true">
        <span className="rate-word-roll" ref={wordRef}>
          {WORDS.map((word) => (
            <b key={word}>{word}</b>
          ))}
        </span>
      </p>
    </div>
  );
}
