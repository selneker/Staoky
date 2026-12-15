'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Mark } from './Mark';
import { Close, Menu, Moon } from './icons';

const links = [
  { href: '/games', label: 'Jeux' },
  { href: '/plans', label: 'Abonnements' },
  { href: '/orders/ST-4821', label: 'Suivi' },
  { href: '/#faq', label: 'FAQ' },
];

function isCurrent(pathname: string, href: string): boolean {
  if (href.includes('#')) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.mobileOpen = open ? 'true' : 'false';
    if (!open) {
      return () => {
        delete document.documentElement.dataset.mobileOpen;
      };
    }

    closeRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      delete document.documentElement.dataset.mobileOpen;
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

  return (
    <div className="app-site-header">
      <header className="site-header header-branded">
        <div className="header-left">
          <Link className="home-mark" href="/" aria-label="Staoky, accueil">
            <Mark size={28} />
            <span className="header-wordmark">Staoky</span>
          </Link>
        </div>

        <nav className="header-main-navigation" aria-label="Navigation principale">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="header-utilities">
          <button className="header-theme" type="button" onClick={toggleTheme} aria-label="Changer de thème">
            <Moon size={18} />
          </button>
          <div className="header-account">
            <Link className="primary-pill header-join-only" href="/sign-in">
              Mon compte
            </Link>
            <button
              ref={triggerRef}
              className="header-mobile-trigger"
              type="button"
              aria-label="Ouvrir le menu"
              aria-expanded={open}
              aria-controls="mobile-nav"
              onClick={() => setOpen(true)}
            >
              <Menu size={21} />
            </button>
          </div>
        </div>
      </header>

      {open ? (
        <div id="mobile-nav" className="mobile-nav-panel" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="mobile-nav-top">
            <span className="mobile-nav-brand">
              <Mark size={24} />
              Staoky
            </span>
            <button
              ref={closeRef}
              type="button"
              className="mobile-nav-close"
              aria-label="Fermer le menu"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <Close size={20} />
            </button>
          </div>
          <nav className="mobile-nav-links" aria-label="Navigation mobile">
            {links.map((link) => (
              <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="mobile-nav-bottom">
            <Link className="primary-pill" href="/sign-in" onClick={() => setOpen(false)}>
              Mon compte
            </Link>
            <button type="button" className="mobile-nav-theme" onClick={toggleTheme}>
              <Moon size={16} /> Thème clair / sombre
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
