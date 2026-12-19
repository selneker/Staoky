import Link from 'next/link';

/** The closing call: the hero's two actions again, nothing else around them. */
export function FinalCta() {
  return (
    <section className="mb-band mb-cta">
      <div className="mb-wrap">
        <h2 className="mb-title mb-title--cta">
          Choisissez un jeu,
          <br />
          payez, jouez.
        </h2>
        <div className="mb-actions">
          <Link className="primary-pill hero-cta" href="/games">
            <span>Parcourir les jeux</span>
          </Link>
          <Link className="ghost-pill" href="/plans">
            Voir les abonnements
          </Link>
        </div>
      </div>
    </section>
  );
}
