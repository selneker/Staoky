'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Mark } from './Mark';
import { Moon, Sun, User } from './icons';

// Sections mirror the reference's hierarchy: primary routes, then two groups of
// smaller links. Every destination already exists in the app.
const SECTIONS = [
  {
    label: 'Menu',
    primary: true,
    links: [
      { href: '/', label: 'Accueil' },
      { href: '/games', label: 'Jeux' },
      { href: '/plans', label: 'Tarifs' },
      { href: '/orders/ST-4821', label: 'Commandes' },
    ],
  },
  {
    label: 'Compte',
    lined: true,
    links: [
      { href: '/account', label: 'Mon compte' },
      { href: '/sign-in', label: 'Se connecter' },
    ],
  },
  {
    label: 'Aide',
    lined: true,
    links: [
      { href: '/#faq', label: 'FAQ' },
      { href: '/#comment', label: 'Livraison' },
      { href: '/legal#contact', label: 'Nous écrire' },
    ],
  },
];

const PANEL_INSET = 34; // panel is the pill plus 17px of padding on each side

export function Header() {
  const [open, setOpen] = useState(false);
  const [pillW, setPillW] = useState(206);
  const [panelH, setPanelH] = useState(0);
  const pillRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const prcRef = useRef<HTMLSpanElement>(null);

  // the panel opens from the pill's measured box, so both are measured, not guessed
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const inner = innerRef.current;
    if (!pill || !inner) return;
    const measure = () => {
      setPillW(pill.offsetWidth);
      setPanelH(inner.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(pill);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  // progress is written straight to the node: no re-render per scroll frame
  useEffect(() => {
    const el = prcRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      el.textContent = `${max > 0 ? Math.round((window.scrollY / max) * 100) : 0}%`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('hd-locked', open);
    return () => document.documentElement.classList.remove('hd-locked');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || pillRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  function toggleTheme() {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      window.localStorage.setItem('staoky-theme', next);
    } catch {
      /* storage can be blocked; the toggle still works for this page */
    }
  }

  const openW = pillW + PANEL_INSET;

  return (
    <div className="app-site-header">
      <header className="site-header">
        <div className="header-left">
          <Link className="header-brand" href="/" aria-label="Staoky, accueil">
            <Mark size={36} />
          </Link>
        </div>

        <div className="hd-center">
          <div className="hd-pill" ref={pillRef}>
            <button
              className="hd-menu"
              type="button"
              ref={toggleRef}
              aria-expanded={open}
              aria-controls="staoky-menu"
              onClick={() => setOpen((value) => !value)}
            >
              <span className="hd-bars" aria-hidden="true">
                <i />
                <i />
              </span>
              <span className="hd-menu-label">{open ? 'Fermer' : 'Menu'}</span>
            </button>

            <button className="hd-theme" type="button" onClick={toggleTheme} aria-label="Changer de thème">
              <Moon size={14} className="hd-theme-moon" />
              <Sun size={14} className="hd-sun" />
            </button>

            <span className="hd-prc" aria-hidden="true">
              <span ref={prcRef}>0%</span>
            </span>
          </div>

          {/* after the pill in the DOM so Tab reaches the links before the page */}
          <nav
            aria-label="Navigation principale"
            className="hd-panel"
            id="staoky-menu"
            ref={panelRef}
            data-open={open}
            style={{ width: open ? openW : pillW, height: open ? Math.max(panelH, 40) : 40 }}
          >
            <div className="hd-panel-inner" ref={innerRef} style={{ width: openW }}>
              {SECTIONS.map((section, index) => (
                <div
                  className={section.lined ? 'hd-section hd-section--lined' : 'hd-section'}
                  key={section.label}
                  style={{ '--i': index } as CSSProperties}
                >
                  <p className="hd-section-label">{section.label}</p>
                  <ul className="hd-links">
                    {section.links.map((link) => (
                      <li key={link.href}>
                        <Link
                          className={section.primary ? 'hd-link' : 'hd-link hd-link--sm'}
                          href={link.href}
                          onClick={() => setOpen(false)}
                        >
                          <span className="hd-roll">
                            <span>{link.label}</span>
                            <span aria-hidden="true">{link.label}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <div className="hd-auth">
                <Link className="hd-cta" href="/games" onClick={() => setOpen(false)}>
                  Commencer
                </Link>
                <Link className="hd-account" href="/account" aria-label="Mon compte">
                  <User size={16} strokeWidth={2} />
                </Link>
              </div>
            </div>
          </nav>
        </div>

        <div className="header-right">
          <Link className="hd-account" href="/account" aria-label="Mon compte">
            <User size={15} strokeWidth={2} />
          </Link>
          <Link className="hd-cta" href="/games">
            Commencer
          </Link>
        </div>
      </header>
    </div>
  );
}
