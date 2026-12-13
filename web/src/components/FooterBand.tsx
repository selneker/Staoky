import { fr } from '../lib/i18n/fr';
import s from './FooterBand.module.css';

const COLUMNS = [
  {
    title: fr.footer.games,
    links: [
      { label: fr.footer.allGames, href: '/games' },
      { label: fr.nav.plans, href: '/#plans' },
    ],
  },
  {
    title: fr.footer.help,
    links: [
      { label: fr.nav.faq, href: '/#faq' },
      { label: fr.footer.payment, href: '/#how' },
      { label: fr.footer.refunds, href: '/legal' },
    ],
  },
  {
    title: fr.footer.staoky,
    links: [
      { label: fr.footer.account, href: '/sign-in' },
      { label: fr.footer.privacy, href: '/legal' },
      { label: fr.footer.terms, href: '/legal' },
    ],
  },
];

/** The near-black band that closes every page: the brand, three link columns, the rights line. */
export function FooterBand() {
  return (
    <footer className={[s.band, 'on-dark'].join(' ')}>
      <div className="container">
        <div className={s.top}>
          <div className={s.brand}>
            <a className={s.wordmark} href="/">
              {fr.footer.staoky}
            </a>
            <p className={[s.tagline, 'ts-body-sm'].join(' ')}>{fr.footer.tagline}</p>
          </div>
          <div className={s.columns}>
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <p className={s.title}>{column.title}</p>
                <ul className={s.list}>
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a className={s.link} href={link.href}>
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className={[s.bottom, 'ts-caption'].join(' ')}>
          <span>{fr.footer.rights}</span>
          <span className={s.plain}>{fr.footer.payment}</span>
        </div>
      </div>
    </footer>
  );
}
