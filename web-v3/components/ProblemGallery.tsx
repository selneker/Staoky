'use client';

import Link from 'next/link';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

export interface GalleryGame {
  code: string;
  name: string;
  /** Landscape key art, sized for the wide web screen. */
  cover: string;
  /** Portrait key art, sized for the narrow phone screen. */
  poster: string;
  /** Square mark, the app icon on the card. */
  icon: string;
}

export interface GalleryTheme {
  id: string;
  name: string;
  games: GalleryGame[];
}

/** Mobbin's swap: the outgoing screen leaves upward, the next one follows. */
const LAYER = {
  enter: { y: 16, opacity: 0, filter: 'blur(4px)' },
  center: { y: 0, opacity: 1, filter: 'blur(0px)' },
  exit: { y: -16, opacity: 0, filter: 'blur(4px)' },
};

/** IGDB's half-size screenshot: 555 × 312, for the 416 px phone card. */
function medCover(cover: string): string | null {
  return cover.includes('/t_screenshot_big/') ? cover.replace('/t_screenshot_big/', '/t_screenshot_med/') : null;
}

function Glyph() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path
        d="M16.5 7.5c1 5.9 4.1 9 10 10-5.9 1-9 4.1-10 10-1-5.9-4.1-9-10-10 5.9-1 9-4.1 10-10Z"
        fill="currentColor"
      />
      <path
        d="M30.5 3.5c.5 2.9 2.1 4.4 5 4.9-2.9.5-4.5 2-5 4.9-.5-2.9-2.1-4.4-5-4.9 2.9-.5 4.5-2 5-4.9Z"
        fill="currentColor"
      />
    </svg>
  );
}

function Card({
  game,
  phone,
  theme,
  hidden,
}: {
  game: GalleryGame;
  phone: boolean;
  theme: string;
  hidden?: boolean;
}) {
  const med = phone ? null : medCover(game.cover);
  return (
    <Link
      className={phone ? 'mb-gallery-card mb-gallery-card--phone' : 'mb-gallery-card mb-gallery-card--wide'}
      href={`/games/${encodeURIComponent(game.code)}`}
      aria-label={`Recharger ${game.name}`}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
    >
      <AnimatePresence initial={false}>
        <motion.div
          className="mb-gallery-layer"
          key={theme}
          initial="enter"
          animate="center"
          exit="exit"
          variants={LAYER}
          transition={{ duration: 0.6, ease: 'easeOut' }}
        >
          <span className="mb-gallery-screen">
            <img
              src={phone ? game.poster : game.cover}
              srcSet={med ? `${med} 555w, ${game.cover} 940w` : undefined}
              sizes={phone ? undefined : '(min-width: 768px) 512px, 416px'}
              alt=""
              loading="lazy"
              decoding="async"
            />
          </span>
          <span className="mb-gallery-appicon" aria-hidden="true">
            <img src={game.icon} alt="" loading="lazy" decoding="async" />
          </span>
        </motion.div>
      </AnimatePresence>
    </Link>
  );
}

/**
 * Mobbin's screenshot ticker under the statement: one heading that types the
 * active family and eight cards drifting left, four web screens and four phone
 * screens. Every three seconds the heading moves to the next family and each
 * card swaps to that family's game. It runs in view, stays still under
 * `prefers-reduced-motion`, and the second set only exists for the loop.
 */
export function ProblemGallery({ themes }: { themes: GalleryTheme[] }) {
  const section = useRef<HTMLElement>(null);
  const inView = useInView(section);
  const reduced = useReducedMotion();
  const [theme, setTheme] = useState(0);
  // The first label is on the page from the start; the next ones type in.
  const [typed, setTyped] = useState(() => themes[0]?.name ?? '');

  const count = themes.length;
  const active = count > 0 ? themes[theme % count] : null;
  const started = useRef(false);

  useEffect(() => {
    if (!active || !inView || reduced || count < 2) return;
    let typer = 0;
    if (started.current) {
      const full = active.name;
      setTyped('');
      let index = 0;
      typer = window.setInterval(() => {
        index += 1;
        setTyped(full.slice(0, index));
        if (index >= full.length) window.clearInterval(typer);
      }, 55);
    } else {
      // The first label is already on the page: only the next ones type in.
      started.current = true;
      setTyped(active.name);
    }
    const next = window.setTimeout(() => setTheme((value) => (value + 1) % count), 3000);
    return () => {
      window.clearInterval(typer);
      window.clearTimeout(next);
    };
  }, [active, theme, inView, reduced, count]);

  useEffect(() => {
    if (reduced && active) setTyped(active.name);
  }, [reduced, active]);

  // Warm the next family's art: the 600 ms swap must not land on empty cards.
  useEffect(() => {
    if (!active || !inView || reduced || count < 2) return;
    for (const game of themes[(theme + 1) % count].games) {
      const med = medCover(game.cover);
      for (const src of [game.cover, med, game.poster, game.icon]) {
        if (!src) continue;
        const image = new Image();
        image.src = src;
      }
    }
  }, [active, theme, inView, reduced, count, themes]);

  if (!active) return null;

  return (
    <section className="mb-gallery" aria-labelledby="mb-gallery-title" ref={section}>
      <div className="mb-editorial-inner">
        <h2 className="mb-gallery-title" id="mb-gallery-title">
          <span className="mb-gallery-glyph" aria-hidden="true">
            <Glyph />
          </span>
          <span aria-hidden="true">
            {typed}
            <span className="mb-gallery-caret">|</span>
          </span>
          <span className="sr-only">{active.name}</span>
        </h2>
      </div>

      <div className="mb-gallery-ticker">
        <div className="mb-gallery-track" data-still={reduced || !inView || undefined}>
          {[0, 1].map((copy) => (
            <div className="mb-gallery-set" key={copy} aria-hidden={copy === 1 || undefined}>
              {active.games.map((game, index) => (
                <Card
                  key={index}
                  game={game}
                  phone={index % 2 === 1}
                  theme={active.id}
                  hidden={copy === 1}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}