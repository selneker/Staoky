type Row = { label: string; manual: string; reseller: string; staoky: string };

const rows: Row[] = [
  {
    label: 'Prix',
    manual: 'Taux du jour à recalculer',
    reseller: 'Grille différente à chaque commande',
    staoky: 'Prix en ariary, affiché avant le paiement',
  },
  {
    label: 'Délai',
    manual: '10 à 30 minutes',
    reseller: 'Variable selon l’horaire',
    staoky: '30 secondes à 5 minutes, suivi en direct',
  },
  {
    label: 'Paiement',
    manual: 'Carte bancaire ou convertisseur tiers',
    reseller: 'Virement ou message privé',
    staoky: 'Orange Money, MVola, Airtel Money',
  },
  {
    label: 'Identifiant',
    manual: 'À retrouver dans le jeu',
    reseller: 'Copié dans une conversation',
    staoky: 'Vérifié sur la fiche du jeu, jamais partagé',
  },
  {
    label: 'Reçu',
    manual: 'Aucun',
    reseller: 'Capture d’écran',
    staoky: 'Reçu horodaté dans votre compte',
  },
  {
    label: 'Support',
    manual: 'Forum de l’éditeur',
    reseller: 'Selon la disponibilité',
    staoky: '7 jours sur 7, en français et en malgache',
  },
];

export function ComparisonTable() {
  return (
    <div className="reference-table home-workflow-table">
      <table>
        <thead>
          <tr>
            <th scope="col">Étape</th>
            <th scope="col">Recharge manuelle</th>
            <th scope="col">Revendeur sur les réseaux</th>
            <th scope="col">Staoky</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.manual}</td>
              <td>{row.reseller}</td>
              <td>{row.staoky}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
