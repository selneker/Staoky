import type { Metadata } from 'next';
import Link from 'next/link';
import { GameFilters } from '@/components/GameFilters';
import { SectionHeading } from '@/components/SectionHeading';
import { games } from '@/data/catalog';

export const metadata: Metadata = {
  title: 'Jeux',
  description: 'Huit jeux, 230 packs. Prix en ariary, livraison en quelques minutes.',
};

export default function GamesPage() {
  return (
    <>
      <section className="page-head">
        <h1>Choisissez votre jeu.</h1>
        <p>
          Chaque fiche donne les packs disponibles, le serveur concerné et le prix exact en ariary,
          avant le paiement.
        </p>
        <div className="collection-hero-actions">
          <Link className="primary-pill" href="/plans">
            <span>Voir les abonnements</span>
          </Link>
          <Link className="primary-pill collection-mcp-guide" href="/#comment">
            Comment ça marche
          </Link>
        </div>
      </section>

      <section className="mcp-section">
        <SectionHeading
          tag={`${games.length} jeux`}
          title="Tout le catalogue."
          description="Filtrez par famille, puis ouvrez la fiche du jeu pour choisir un pack."
        />
        <GameFilters />
      </section>
    </>
  );
}
