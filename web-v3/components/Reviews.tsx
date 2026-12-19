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

function QuoteMark() {
  return (
    <svg className="mb-quote-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
      <path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" />
    </svg>
  );
}

const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** A review without a comment still says what it rated. */
const line = (review: PublicReview) => review.comment ?? `${review.rating}/5 sur ${review.game.name}`;

/**
 * Real reviews only, laid out as one quoted review over the others. Without a
 * single stored review the section says so instead of inventing a rating.
 */
export function Reviews({ reviews }: { reviews: PublicReview[] }) {
  // The quoted one is the first review that wrote something.
  const quote = reviews.find((review) => review.comment !== null) ?? reviews[0];
  const others = reviews.filter((review) => review !== quote);

  return (
    <section className="mb-band mb-band--tint" id="avis">
      <div className="mb-wrap">
        <figure className="mb-quote">
          <QuoteMark />
          <blockquote>
            <p>{quote ? line(quote) : 'Les premiers avis arrivent.'}</p>
          </blockquote>
          <figcaption className="mb-quote-author">
            {quote ? (
              <>
                <span className="mb-avatar" aria-hidden="true">
                  {quote.author.slice(0, 1).toUpperCase()}
                </span>
                <span>
                  <strong>{quote.author}</strong>
                  <span>
                    {quote.game.name} · {quote.rating}/5 ·{' '}
                    <time dateTime={quote.createdAt}>{day.format(new Date(quote.createdAt))}</time>
                  </span>
                </span>
              </>
            ) : (
              <span className="mb-quote-note">Un avis est publié après une recharge livrée.</span>
            )}
          </figcaption>
        </figure>

        {others.length > 0 ? (
          <ul className="mb-review-grid">
            {others.map((review) => (
              <li className="mb-review" key={review.id}>
                <Stars rating={review.rating} />
                <p>{line(review)}</p>
                <span>
                  {review.author} · {review.game.name}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
