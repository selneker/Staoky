import Link from 'next/link';
import { ArrowUpRight } from '@/components/icons';
import { Hero } from '@/components/Hero';
import { SectionHeading } from '@/components/SectionHeading';
import { ComparisonTable } from '@/components/ComparisonTable';
import { CraftGrid } from '@/components/CraftGrid';
import { Estimator } from '@/components/Estimator';
import { CategoryTiles } from '@/components/CategoryTiles';
import { OrderScene } from '@/components/OrderScene';
import { FinalCta } from '@/components/FinalCta';
import { Faq } from '@/components/Faq';
import { Reviews, type PublicReview, type ReviewSummary } from '@/components/Reviews';
import { apiPublic } from '@/lib/api';
import { faqs } from '@/data/catalog';

export default async function HomePage() {
  // The rating and the reviews come from stored rows; with none, the section says so.
  const result = await apiPublic<{ summary: ReviewSummary; reviews: PublicReview[] }>('/v1/reviews?limit=6', 300);
  const summary: ReviewSummary = result.ok ? result.data.summary : { average: null, count: 0 };
  const reviews: PublicReview[] = result.ok ? result.data.reviews : [];

  return (
    <>
      <Hero summary={summary} />

      <section className="mcp-section" id="comment">
        <ComparisonTable />
      </section>

      <section className="mcp-section" id="paiement">
        <SectionHeading
          tag="La boutique"
          title="Six détails qui font la différence."
          description="Pas de frais cachés, pas de capture d’écran perdue, pas d’identifiant recopié de travers."
        />
        <CraftGrid />
      </section>

      <section className="mcp-section" id="tarifs">
        <SectionHeading
          tag="Estimation"
          title="Le total avant de payer."
          description="Déplacez les curseurs : le montant débité par l’opérateur s’affiche à droite, remise comprise."
        />
        <Estimator />
      </section>

      <section className="mcp-section" id="catalogue">
        <SectionHeading
          tag="Catalogue"
          title="Parcourir par famille de jeu."
          description="Huit jeux, 230 packs. Chaque fiche indique le serveur, le délai et le prix en ariary."
        />
        <CategoryTiles />
      </section>

      <section className="mcp-section" id="suivi">
        <SectionHeading
          tag="Suivi"
          title="Une commande, une page."
          description="De la confirmation du paiement à l’arrivée du pack, chaque étape reste lisible."
        />
        <OrderScene />
        <p className="home-section-link">
          <Link href="/orders/ST-4821">
            Ouvrir une commande complète <ArrowUpRight size={12} />
          </Link>
        </p>
      </section>

      <Reviews reviews={reviews} summary={summary} />

      <FinalCta />

      <Faq items={faqs} />
    </>
  );
}
