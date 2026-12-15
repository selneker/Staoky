'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export type BottomBarItem = { value: string; label: string; icon: ReactNode };

export interface BottomBarProps {
  items: BottomBarItem[];
  value: string;
  onValueChange: (value: string) => void;
  label?: string;
  className?: string;
}

type Spring = { x: number; v: number; t: number; k: number; c: number };

const spring = (x: number, k: number, c: number): Spring => ({ x, v: 0, t: x, k, c });

function step(s: Spring, dt: number) {
  s.v += (-s.k * (s.x - s.t) - s.c * s.v) * dt;
  s.x += s.v * dt;
}

const rest = (s: Spring) => Math.abs(s.x - s.t) < 0.01 && Math.abs(s.v) < 0.01;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Bottom bar from designbookmark: the picked tab opens to show its name while
 * the previous one closes, the highlight pill follows its live position and
 * width, and the icon squashes then pops on pick. Springs are the demo's:
 * label 300/26, icon 520/14, highlight 340/28.
 */
export function BottomBar({ items, value, onValueChange, label = 'Navigation', className }: BottomBarProps) {
  const hlRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const nameRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const iconRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const pendingFocus = useRef(false);
  const activeIndex = useRef(Math.max(0, items.findIndex((item) => item.value === value)));

  const rig = useRef({
    tabs: items.map(() => ({ w: spring(0, 300, 26), p: spring(1, 520, 14), full: 0 })),
    x: spring(0, 340, 28),
    w: spring(0, 340, 28),
    raf: 0,
    last: 0,
  });

  const paint = useCallback(() => {
    const r = rig.current;
    r.tabs.forEach((tab, index) => {
      const node = nameRefs.current[index];
      const icon = iconRefs.current[index];
      if (node) {
        const width = Math.max(0, tab.w.x);
        const ratio = tab.full ? clamp(width / tab.full, 0, 1) : 0;
        node.style.width = `${width.toFixed(2)}px`;
        node.style.paddingLeft = `${(ratio * 8).toFixed(2)}px`;
        node.style.opacity = clamp(ratio * 1.4 - 0.4, 0, 1).toFixed(3);
      }
      if (icon) icon.style.transform = `scale(${tab.p.x.toFixed(4)})`;
    });
    if (hlRef.current) {
      hlRef.current.style.transform = `translateX(${r.x.x.toFixed(2)}px)`;
      hlRef.current.style.width = `${r.w.x.toFixed(2)}px`;
    }
  }, []);

  const animate = useCallback(() => {
    const r = rig.current;
    const now = performance.now();
    const dt = Math.min((now - r.last) / 1000, 1 / 30);
    r.last = now;

    const sub = 4;
    for (let k = 0; k < sub; k++) {
      r.tabs.forEach((tab) => {
        step(tab.w, dt / sub);
        step(tab.p, dt / sub);
      });
      step(r.x, dt / sub);
      step(r.w, dt / sub);
    }

    // the highlight tracks the live box of the selected tab as its label moves
    const active = activeIndex.current;
    const el = tabRefs.current[active];
    if (el) {
      r.x.t = el.offsetLeft;
      r.w.t = el.offsetWidth;
    }

    paint();

    const moving =
      r.tabs.some((tab) => !rest(tab.w) || !rest(tab.p)) || !rest(r.x) || !rest(r.w);

    if (moving) {
      r.raf = requestAnimationFrame(animate);
    } else {
      r.tabs.forEach((tab) => {
        tab.w.x = tab.w.t;
        tab.w.v = 0;
        tab.p.x = tab.p.t;
        tab.p.v = 0;
      });
      r.x.x = r.x.t;
      r.w.x = r.w.t;
      paint();
      r.raf = 0;
    }
  }, [paint]);

  const start = useCallback(() => {
    const r = rig.current;
    if (r.raf) return;
    r.last = performance.now();
    r.raf = requestAnimationFrame(animate);
  }, [animate]);

  useLayoutEffect(() => {
    const r = rig.current;
    r.tabs.forEach((tab, index) => {
      const node = nameRefs.current[index];
      if (!node) return;
      node.style.width = 'auto';
      tab.full = node.offsetWidth + 8;
      node.style.width = '0px';
    });

    activeIndex.current = Math.max(0, items.findIndex((item) => item.value === value));
    const el = tabRefs.current[activeIndex.current];
    r.tabs.forEach((tab, index) => {
      tab.w.x = index === activeIndex.current ? tab.full : 0;
      tab.w.t = tab.w.x;
      tab.w.v = 0;
      tab.p.x = 1;
      tab.p.v = 0;
      tab.p.t = 1;
    });
    if (el) {
      r.x.x = r.x.t = el.offsetLeft;
      r.w.x = r.w.t = el.offsetWidth;
    }
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const index = Math.max(0, items.findIndex((item) => item.value === value));
    if (index === activeIndex.current) return;

    const r = rig.current;
    activeIndex.current = index;
    const el = tabRefs.current[index];
    if (el) {
      r.x.t = el.offsetLeft;
      r.w.t = el.offsetWidth;
    }
    r.tabs.forEach((tab, tabIndex) => {
      tab.w.t = tabIndex === index ? tab.full : 0;
    });
    r.tabs[index].p.x = 0.72;
    r.tabs[index].p.v = 6;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      r.tabs.forEach((tab) => {
        tab.w.x = tab.w.t;
        tab.w.v = 0;
        tab.p.x = 1;
        tab.p.v = 0;
      });
      r.x.x = r.x.t;
      r.w.x = r.w.t;
      paint();
      return;
    }

    start();
  }, [value, items, paint, start]);

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    tabRefs.current[activeIndex.current]?.focus({ preventScroll: true });
  }, [value]);

  useEffect(() => {
    return () => cancelAnimationFrame(rig.current.raf);
  }, []);

  const select = (index: number) => {
    const next = items[index];
    if (!next || next.value === value) return;
    pendingFocus.current = true;
    onValueChange(next.value);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const active = activeIndex.current;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      select((active + 1) % items.length);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      select((active - 1 + items.length) % items.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      select(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      select(items.length - 1);
    }
  };

  return (
    <div role="tablist" aria-label={label} className={className ? `bb ${className}` : 'bb'} onKeyDown={onKeyDown}>
      <span className="bb-hl" ref={hlRef} aria-hidden="true" />
      {items.map((item, index) => (
        <button
          key={item.value}
          ref={(el) => {
            tabRefs.current[index] = el;
          }}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          tabIndex={item.value === value ? 0 : -1}
          aria-label={item.label}
          className="bb-item"
          onClick={() => select(index)}
        >
          <span className="bb-icon" ref={(el) => { iconRefs.current[index] = el; }}>
            {item.icon}
          </span>
          <span className="bb-name" ref={(el) => { nameRefs.current[index] = el; }}>
            {item.label}
          </span>
        </button>
      ))}
    </div>
  );
}

export default BottomBar;