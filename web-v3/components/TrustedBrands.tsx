'use client';

import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { BRAND_GROUPS, type BrandGame } from '@/lib/brand-logos';

/** Mobbin's swap: the outgoing marks leave upward and the next set follows. */
const LOGO = {
  enter: { y: 20, opacity: 0, filter: 'blur(4px)' },
  center: { y: 0, opacity: 1, filter: 'blur(0px)' },
  exit: { y: -20, opacity: 0, filter: 'blur(4px)' },
};

function Logo({ brand }: { brand: BrandGame }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="mb-trust-word">{brand.name}</span>;
  return (
    <img
      className="mb-trust-logo"
      src={`/api/brand-logo/${brand.slug}?v=2`}
      alt={brand.name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

/**
 * The grey brand row under the hero. A set of marks turns every three seconds:
 * the outgoing marks blur and rise, the incoming ones follow with a 70 ms
 * stagger. It starts once the strip is in view, stays still with reduced
 * motion, and switches from five marks to four or three by viewport, as on
 * mobbin.com. The marks are the games' official logos, fetched through
 * Brandfetch by `/api/brand-logo/[slug]`.
 */
export function TrustedBrands() {
  const stage = useRef<HTMLDivElement>(null);
  const inView = useInView(stage);
  const reduced = useReducedMotion();
  const [size, setSize] = useState<keyof typeof BRAND_GROUPS | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const large = window.matchMedia('(min-width: 1200px)');
    const medium = window.matchMedia('(min-width: 420px)');
    const update = () => setSize(large.matches ? 'large' : medium.matches ? 'medium' : 'small');
    update();
    large.addEventListener('change', update);
    medium.addEventListener('change', update);
    return () => {
      large.removeEventListener('change', update);
      medium.removeEventListener('change', update);
    };
  }, []);

  // The server cannot know the viewport: render the marks after the first
  // effect, so a phone never paints the five-logo desktop set and scrolls.
  const groups = size ? BRAND_GROUPS[size] : null;
  const count = groups?.length ?? 0;

  useEffect(() => {
    if (!inView || reduced || count < 2) return;
    let timer = 0;
    const first = window.setTimeout(() => {
      setIndex((value) => (value + 1) % count);
      timer = window.setInterval(() => setIndex((value) => (value + 1) % count), 3000);
    }, 500);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [inView, reduced, count]);

  return (
    <section className="mb-trust" aria-labelledby="mb-trust-label">
      <div className="mb-wrap">
        <p className="mb-trust-label" id="mb-trust-label">
          Vos jeux préférés, rechargés ici.
        </p>
        <div className="mb-trust-stage" ref={stage}>
          {groups ? (
            <AnimatePresence initial={false}>
              <motion.div
                className="mb-trust-group"
                key={index}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ staggerChildren: 0.07 }}
              >
                {groups[index % groups.length].map((brand) => (
                  <motion.div
                    key={brand.slug}
                    variants={LOGO}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                  >
                    <Logo brand={brand} />
                  </motion.div>
                ))}
              </motion.div>
            </AnimatePresence>
          ) : null}
        </div>
      </div>
    </section>
  );
}