'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Mark } from './Mark';
import { Moon, Sun } from './icons';

const LINKS = [
  { href: '/games', label: 'Jeux' },
  { href: '/plans', label: 'Tarifs' },
  { href: '/orders/ST-4821', label: 'Suivi' },
];

const GROUPS = [
  {
    label: 'Boutique',
    links: [
      { href: '/games', label: 'Jeux' },
      { href: '/plans', label: 'Tarifs' },
      { href: '/orders/ST-4821', label: 'Suivi des commandes' },
    ],
  },
  {
    label: 'Compte',
    links: [{ href: '/account', label: 'Mon compte' }],
  },
  {
    label: 'Aide',
    links: [
      { href: '/#faq', label: 'FAQ' },
      { href: '/#comment', label: 'Livraison' },
      { href: '/#paiement', label: 'Paiement' },
      { href: '/legal#contact', label: 'Nous écrire' },
    ],
  },
];

/** Sticky navigation measured on mobbin.com: translucent bar that shrinks on scroll. */
export function Header() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !headerRef.current) return;
      // the open sheet covers the page: keep Tab inside the header
      const items = [...headerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')].filter(
        (el) => el.getClientRects().length > 0,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const desktop = window.matchMedia('(min-width: 768px)');
    const onDesktop = () => {
      if (desktop.matches) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    desktop.addEventListener('change', onDesktop);
    return () => {
      root.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      desktop.removeEventListener('change', onDesktop);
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

  function isActive(href: string) {
    return href === '/games' ? pathname.startsWith('/games') : pathname === href;
  }

  function themeButton(className: string) {
    return (
      <button className={className} type="button" onClick={toggleTheme} aria-label="Changer de thème">
        <Moon size={20} className="mob-theme-moon" />
        <Sun size={20} className="mob-theme-sun" />
      </button>
    );
  }

  return (
    <header className="mob-header" data-scrolled={scrolled} ref={headerRef}>
      <div className="mob-nav">
        <div className="mob-desktop">
          <div className="mob-grid">
            <div className="mob-left">
              <Link className="mob-brand" href="/" aria-label="Staoky, accueil">
                <Mark size={36} />
              </Link>
              <nav className="mob-links" aria-label="Navigation principale">
                {LINKS.map((link) => (
                  <Link
                    key={link.href}
                    className="mob-link"
                    href={link.href}
                    aria-current={isActive(link.href) ? 'page' : undefined}
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            </div>

            <div className="mob-right">
              {themeButton('mob-icon')}
              <Link className="mob-login" href="/sign-in">
                Se connecter
              </Link>
            </div>
          </div>
        </div>

        <div className="mob-mobile-bar">
          <Link className="mob-brand" href="/" aria-label="Staoky, accueil" onClick={() => setOpen(false)}>
            <Mark size={36} />
          </Link>
          <div className="mob-mobile-actions">
            {open && (
              <Link className="mob-cta" href="/games" onClick={() => setOpen(false)}>
                Commencer
              </Link>
            )}
            <button
              className="mob-burger"
              type="button"
              ref={toggleRef}
              aria-expanded={open}
              aria-controls="mob-menu"
              aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
              onClick={() => setOpen((value) => !value)}
            >
              <span className="mob-burger-icon" aria-hidden="true">
                <i />
                <i />
              </span>
            </button>
          </div>
        </div>
      </div>

      {open && (
        <nav className="mob-sheet" id="mob-menu" aria-label="Menu">
          <div className="mob-sheet-scroll">
            {GROUPS.map((group) => (
              <section className="mob-group" key={group.label}>
                <p className="mob-group-label">{group.label}</p>
                <ul className="mob-group-links">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link className="mob-group-link" href={link.href} onClick={() => setOpen(false)}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="mob-sheet-foot">
            {themeButton('mob-theme')}
            <Link className="mob-sheet-login" href="/sign-in" onClick={() => setOpen(false)}>
              Se connecter
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}
