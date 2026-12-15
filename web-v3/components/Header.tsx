'use client';

import Link from 'next/link';
import { DynamicMenu } from './DynamicMenu';
import { Moon } from './icons';

export function Header() {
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
      <header className="site-header">
        <div className="header-left">
          <DynamicMenu />
        </div>

        <div className="header-utilities">
          <button className="header-theme" type="button" onClick={toggleTheme} aria-label="Changer de thème">
            <Moon size={18} />
          </button>
          <div className="header-account">
            <Link className="primary-pill header-join-only" href="/sign-in">
              <span>Mon compte</span>
            </Link>
          </div>
        </div>
      </header>
    </div>
  );
}