import { Bolt, Clock, Doc, Palette, Phone, Shield } from './icons';

const items = [
  {
    icon: Bolt,
    title: 'Livraison directe',
    text: 'Le pack part sur votre identifiant de jeu dès la confirmation du paiement.',
  },
  {
    icon: Palette,
    title: 'Prix en ariary',
    text: 'Chaque pack a un tarif fixe, sans conversion surprise au moment de payer.',
  },
  {
    icon: Phone,
    title: 'Mobile money',
    text: 'Orange Money, MVola et Airtel Money : le paiement se valide sur votre téléphone.',
  },
  {
    icon: Shield,
    title: 'Identifiant vérifié',
    text: 'Le champ est contrôlé avant l’envoi : un chiffre de trop et la recharge échoue.',
  },
  {
    icon: Clock,
    title: 'Suivi minute par minute',
    text: 'Chaque commande a sa page, avec l’état du paiement et de l’envoi.',
  },
  {
    icon: Doc,
    title: 'Reçu horodaté',
    text: 'Un reçu par commande, téléchargeable, utile si l’éditeur demande une preuve.',
  },
];

export function CraftGrid() {
  return (
    <div className="home-craft-tray">
      <ul className="home-craft-grid">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li className="home-craft-feature" key={item.title}>
              <Icon size={20} className="ui-icon" />
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
