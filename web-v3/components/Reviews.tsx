import { SectionHeading } from '@/components/SectionHeading';

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  author: string;
  game: { code: string; name: string };
}

export interface ReviewSummary {
  average: number | null;
  count: number;
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="review-stars" role="img" aria-label={`${rating} étoile${rating > 1 ? 's' : ''} sur 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <svg key={star} viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-on={star <= rating || undefined}>
          <path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z" />
        </svg>
      ))}
    </span>
  );
}

const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Real reviews only. Without a single stored review the section says so instead of
 * inventing a rating: the demonstration numbers that used to sit here are gone.
 */
export function Reviews({ reviews, summary }: { reviews: PublicReview[]; summary: ReviewSummary }) {
  return (
    <section className="mcp-section" id="avis">
      <SectionHeading
        tag="Avis"
        title={summary.count > 0 ? 'Ce que disent les joueurs.' : 'Les premiers avis arrivent.'}
        description={
          summary.count > 0
            ? `${summary.average?.toString().replace('.', ',')} sur 5 en moyenne, sur ${summary.count} avis vérifié${summary.count > 1 ? 's' : ''} — un avis par jeu, publié après une recharge livrée.`
            : 'Un avis est publié après une recharge livrée, jamais avant. Cette page se remplit d’elle-même.'
        }
      />

      {reviews.length > 0 ? (
        <ul className="review-list">
          {reviews.map((review) => (
            <li key={review.id} className="review-item">
              <div className="review-item-head">
                <Stars rating={review.rating} />
                <span className="review-item-meta">
                  {review.author} · {review.game.name} · <time dateTime={review.createdAt}>{day.format(new Date(review.createdAt))}</time>
                </span>
              </div>
              {review.comment !== null ? <p className="review-item-comment">{review.comment}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="review-empty">Aucun avis publié pour l’instant.</p>
      )}
    </section>
  );
}
