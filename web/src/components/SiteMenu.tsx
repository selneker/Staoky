import { CloseIcon } from './icons/close-icon';
import { fr } from '../lib/i18n/fr';
import { Button } from './Button';
import { HeroStatement } from './HeroStatement';
import s from './SiteMenu.module.css';

const LINKS = [
  { href: '/', label: fr.nav.home },
  { href: '/games', label: fr.nav.games },
  { href: '/#plans', label: fr.nav.plans },
  { href: '/#how', label: fr.nav.how },
  { href: '/#faq', label: fr.nav.faq },
  { href: '/sign-in', label: fr.nav.signIn },
];

const SECONDARY = [
  { href: '/legal', label: fr.nav.legal },
  { href: '/#faq', label: fr.footer.refunds },
];

/** Full-screen dark overlay: a featured card on the left, the large links on the right. */
export function SiteMenu() {
  return (
    <dialog id="site-menu" className={[s.dialog, 'on-dark'].join(' ')} aria-label={fr.nav.openMenu}>
      <div className={[s.inner, 'container'].join(' ')}>
        <form method="dialog" className={s.close}>
          <button type="submit" className={s.closeButton} aria-label={fr.nav.closeMenu}>
            <CloseIcon size={22} strokeWidth={1.5} trigger="manual" />
          </button>
        </form>

        <div className={s.grid}>
          <section className={s.featured}>
            <HeroStatement lead={fr.menu.title} rest={fr.menu.rest} />
            <p className={[s.featuredText, 'ts-lead-serif'].join(' ')}>{fr.menu.featured}</p>
            <div className={s.featuredActions}>
              <Button href="/games" variant="light">
                {fr.footer.allGames} →
              </Button>
            </div>
          </section>

          <nav className={s.links} aria-label={fr.nav.openMenu}>
            {LINKS.map((link) => (
              <a key={link.href} className={[s.link, 'ts-heading-xl'].join(' ')} href={link.href}>
                {link.label}
              </a>
            ))}
            <div className={s.rule} />
            {SECONDARY.map((link) => (
              <a key={link.href} className={[s.link, s.linkSmall, 'ts-body'].join(' ')} href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </dialog>
  );
}
