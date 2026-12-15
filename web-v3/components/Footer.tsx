import Link from 'next/link';
import { Mark } from './Mark';

const groups = [
  {
    title: 'Boutique',
    links: [
      { href: '/games', label: 'Tous les jeux' },
      { href: '/plans', label: 'Abonnements' },
    ],
  },
  {
    title: 'Ressources',
    links: [
      { href: '/#comment', label: 'Livraison' },
      { href: '/#paiement', label: 'Paiement' },
      { href: '/#faq', label: 'FAQ' },
    ],
  },
  {
    title: 'Support et légal',
    links: [
      { href: '/legal#contact', label: 'Nous écrire' },
      { href: '/legal', label: 'Conditions de vente' },
      { href: '/legal#donnees', label: 'Confidentialité' },
      { href: '/legal#marques', label: 'Marques et éditeurs' },
    ],
  },
];

export function Footer() {
  return (
    <footer className="sm-site-footer">
      <div className="sm-footer-top">
        <div className="sm-footer-identity">
          <Link className="sm-footer-brand" href="/" aria-label="Staoky, accueil">
            <Mark size={32} />
            Staoky
          </Link>
        </div>
        <nav className="sm-footer-navigation" aria-label="Pied de page">
          {groups.map((group) => (
            <div className="sm-footer-group" key={group.title}>
              <h2>{group.title}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="sm-footer-bottom">
        <span>© 2026 Staoky. Tous droits réservés.</span>
        <span className="sm-footer-credit">
          Recharges de jeux à Madagascar · Orange Money, MVola, Airtel Money.
        </span>
      </div>
    </footer>
  );
}
