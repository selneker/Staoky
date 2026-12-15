'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { GooeyMenu } from './GooeyMenu';
import { Moon } from './icons';

const NAV = [
  { label: 'Accueil', href: '/' },
  { label: 'Jeux', href: '/games' },
  { label: 'Abonnements', href: '/plans' },
  { label: 'Suivi', href: '/orders/ST-4821' },
  { label: 'Compte', href: '/account' },
  { label: 'FAQ', href: '/#faq' },
];

function currentLabel(pathname: string) {
  const match = NAV.find((item) => {
    if (item.href === '/') return pathname === '/';
    if (item.href.includes('#')) return false;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  });
  return match?.label ?? 'Accueil';
}

export function Header() {
  const pathname = usePathname();
  const router = useRouter();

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
          <GooeyMenu
            className="header-menu"
            width={236}
            align="start"
            triggerLabel="Menu Staoky"
            options={NAV.map((item) => item.label)}
            value={currentLabel(pathname)}
            onSelect={(option) => {
              const target = NAV.find((item) => item.label === option);
              if (target) router.push(target.href);
            }}
            trigger={
              <span className="gooey-trigger-default">
                <span className="gooey-label">Staoky</span>
                <svg
                  className="gooey-chevron"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            }
          />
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