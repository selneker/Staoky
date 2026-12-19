import { Bolt, Clock, Doc, Palette, Phone, Shield } from './icons';

const items = [
  { icon: Bolt, title: 'Livraison directe', text: 'Le pack part dès le paiement confirmé.' },
  { icon: Palette, title: 'Prix en ariary', text: 'Un tarif fixe, sans conversion.' },
  { icon: Phone, title: 'Mobile money', text: 'Orange Money, MVola et Airtel Money.' },
  { icon: Shield, title: 'Identifiant vérifié', text: 'Contrôlé avant l’envoi.' },
  { icon: Clock, title: 'Suivi en direct', text: 'Une page par commande.' },
  { icon: Doc, title: 'Reçu horodaté', text: 'Téléchargeable, pour chaque commande.' },
];

/** The six details as a grid of plain tinted cards: a title, one icon, one line. */
export function CraftGrid() {
  return (
    <ul className="mb-grid">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <li className="mb-card" key={item.title}>
            <h3>{item.title}</h3>
            <Icon size={56} className="mb-card-icon" strokeWidth={1.25} />
            <p>{item.text}</p>
          </li>
        );
      })}
    </ul>
  );
}
