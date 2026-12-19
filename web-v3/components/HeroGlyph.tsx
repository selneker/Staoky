'use client';

import { useEffect, useState } from 'react';

/** The title holds three marks; they take turns, so one changes every 2.1 s. */
const SLOTS = 3;
const TURN_MS = 2100;

/**
 * One mark inside a title line, as on Mobbin: every artwork is stacked in the
 * same square and only the active one is visible. The marks are decoration, so
 * the glyph stays out of the accessible name of the heading; a click (pointer
 * only) still turns to the next mark.
 */
export function HeroGlyph({ images, slot }: { images: string[]; slot: number }) {
  const [tick, setTick] = useState(0);
  const [turns, setTurns] = useState(0);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setTick((value) => value + 1), TURN_MS);
    return () => window.clearInterval(id);
  }, []);

  if (images.length === 0) return null;
  const index = (Math.floor((tick + slot) / SLOTS) + turns) % images.length;

  return (
    <span className="hero-glyph" aria-hidden="true" onClick={() => setTurns((value) => value + 1)}>
      <span className="hero-glyph-inner">
        {images.map((src, layer) => (
          <span className="hero-glyph-layer" key={layer} data-active={layer === index || undefined}>
            <img src={src} alt="" width={180} height={180} loading={layer === 0 ? 'eager' : 'lazy'} decoding="async" />
          </span>
        ))}
      </span>
    </span>
  );
}
