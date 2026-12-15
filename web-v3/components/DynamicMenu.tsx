'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type NavItem = { href: string; label: string; meta?: string };

const ITEMS: NavItem[] = [
  { href: '/', label: 'Accueil' },
  { href: '/games', label: 'Jeux', meta: '8' },
  { href: '/plans', label: 'Abonnements', meta: '−8 %' },
  { href: '/orders/ST-4821', label: 'Suivi', meta: 'en cours' },
  { href: '/account', label: 'Compte' },
  { href: '/#faq', label: 'FAQ' },
];

const HEAD = 52;
const CLOSED = 150;
const ROW = 48;
const MAX_W = 300;

type Spring = { x: number; v: number; t: number; k: number; c: number };

// stiffness / damping copied from the Dynamic Menu demo: width 320 26,
// height 240 22, cross 380 24, links 260 22.
function spring(x: number, k: number, c: number): Spring {
  return { x, v: 0, t: x, k, c };
}

function step(s: Spring, dt: number) {
  const a = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
}

function resting(s: Spring) {
  return Math.abs(s.x - s.t) < 0.01 && Math.abs(s.v) < 0.01;
}

function isCurrent(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  if (href.includes('#')) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DynamicMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLButtonElement>(null);
  const lineRefs = useRef<Array<HTMLElement | null>>([]);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const rig = useRef({
    w: spring(CLOSED, 320, 26),
    h: spring(HEAD, 240, 22),
    x: spring(0, 380, 24),
    rows: ITEMS.map(() => spring(0, 260, 22)),
    timers: [] as Array<{ t: number; fn: () => void }>,
    raf: 0,
    last: 0,
  });

  const paint = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const r = rig.current;
    menu.style.width = `${r.w.x.toFixed(2)}px`;
    menu.style.height = `${r.h.x.toFixed(2)}px`;
    menu.style.borderRadius = `${(26 - 4 * Math.min(Math.max(r.x.x, 0), 1)).toFixed(2)}px`;

    // the two lines meet in the middle, then turn into a cross
    const x = Math.min(Math.max(r.x.x, -0.1), 1.1);
    const [b1, b2] = lineRefs.current;
    if (b1) b1.style.transform = `translateY(${(-4 * (1 - x)).toFixed(2)}px) rotate(${(45 * x).toFixed(2)}deg)`;
    if (b2) b2.style.transform = `translateY(${(4 * (1 - x)).toFixed(2)}px) rotate(${(-45 * x).toFixed(2)}deg)`;

    rowRefs.current.forEach((el, i) => {
      if (!el) return;
      const s = r.rows[i];
      el.style.opacity = `${Math.min(Math.max(s.x, 0), 1).toFixed(3)}`;
      el.style.transform = `translateY(${((1 - s.x) * 18).toFixed(2)}px)`;
    });
  }, []);

  const animate = useCallback(() => {
    const r = rig.current;
    const now = performance.now();
    const dt = Math.min((now - r.last) / 1000, 1 / 30);
    r.last = now;

    for (let i = r.timers.length - 1; i >= 0; i--) {
      r.timers[i].t -= dt;
      if (r.timers[i].t <= 0) r.timers.splice(i, 1)[0].fn();
    }

    const sub = 4;
    for (let k = 0; k < sub; k++) {
      step(r.w, dt / sub);
      step(r.h, dt / sub);
      step(r.x, dt / sub);
      r.rows.forEach((s) => step(s, dt / sub));
    }

    paint();

    const moving =
      !resting(r.w) || !resting(r.h) || !resting(r.x) || r.rows.some((s) => !resting(s)) || r.timers.length > 0;

    if (moving) {
      r.raf = requestAnimationFrame(animate);
    } else {
      r.w.x = r.w.t;
      r.h.x = r.h.t;
      r.x.x = r.x.t;
      r.rows.forEach((s) => {
        s.x = s.t;
        s.v = 0;
      });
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

  useEffect(() => {
    const r = rig.current;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    r.w.t = open ? Math.min(MAX_W, window.innerWidth - 48) : CLOSED;
    r.h.t = open ? HEAD + 4 + ITEMS.length * ROW + 10 : HEAD;
    r.x.t = open ? 1 : 0;
    r.timers = [];

    r.rows.forEach((s, i) => {
      if (reduce) {
        s.t = open ? 1 : 0;
        return;
      }
      const delay = open ? 0.08 + i * 0.05 : (r.rows.length - 1 - i) * 0.03;
      r.timers.push({
        t: delay,
        fn: () => {
          s.t = open ? 1 : 0;
        },
      });
    });

    if (reduce) {
      r.w.x = r.w.t;
      r.w.v = 0;
      r.h.x = r.h.t;
      r.h.v = 0;
      r.x.x = r.x.t;
      r.x.v = 0;
      r.rows.forEach((s) => {
        s.x = s.t;
        s.v = 0;
      });
      r.timers = [];
      paint();
      return;
    }

    start();
  }, [open, paint, start]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        headRef.current?.focus();
      }
    }

    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function onResize() {
      rig.current.w.t = Math.min(MAX_W, window.innerWidth - 48);
      start();
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open, start]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rig.current.raf);
    };
  }, []);

  return (
    <div className={`dyn-menu${open ? ' is-open' : ''}`} ref={menuRef}>
      <button
        className="dyn-head"
        ref={headRef}
        type="button"
        aria-expanded={open}
        aria-controls="dyn-links"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="dyn-brand">Staoky</span>
        <span className="dyn-tog" aria-hidden="true">
          <i ref={(el) => { lineRefs.current[0] = el; }} />
          <i ref={(el) => { lineRefs.current[1] = el; }} />
        </span>
      </button>

      <ul className="dyn-links" id="dyn-links" inert={!open} aria-hidden={!open}>
        {ITEMS.map((item, index) => (
          <li
            key={item.href}
            ref={(el) => {
              rowRefs.current[index] = el;
            }}
          >
            <Link
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </Link>
            {item.meta ? <span>{item.meta}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}