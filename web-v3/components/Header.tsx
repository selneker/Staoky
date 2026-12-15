'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BottomBar } from './BottomBar';
import { Mark } from './Mark';
import { Clock, Gamepad, Home, Moon, User, Wallet } from './icons';

const NAV = [
  { value: 'accueil', label: 'Accueil', href: '/', icon: <Home size={22} /> },
  { value: 'jeux', label: 'Jeux', href: '/games', icon: <Gamepad size={22} /> },
  { value: 'suivi', label: 'Suivi', href: '/orders/ST-4821', icon: <Clock size={22} /> },
  { value: 'tarifs', label: 'Tarifs', href: '/plans', icon: <Wallet size={22} /> },
];

function currentTab(pathname: string) {
  const match = NAV.find((item) => {
    if (item.href === '/') return pathname === '/';
    if (item.href.includes('#')) return false;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  });
  return match?.value ?? 'accueil';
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
          <Link className="header-brand" href="/" aria-label="Staoky, accueil">
            <Mark size={28} />
          </Link>
        </div>

        <BottomBar
          items={NAV}
          value={currentTab(pathname)}
          label="Navigation"
          onValueChange={(next) => {
            const target = NAV.find((item) => item.value === next);
            if (target) router.push(target.href);
          }}
        />

        <div className="header-utilities">
          <button className="header-theme" type="button" onClick={toggleTheme} aria-label="Changer de thème">
            <Moon size={18} />
          </button>
          <Link className="primary-pill header-account-link" href="/sign-in">
            <span className="header-account-label">Se connecter</span>
            <User size={18} className="header-account-icon" />
          </Link>
        </div>
      </header>
    </div>
  );
}