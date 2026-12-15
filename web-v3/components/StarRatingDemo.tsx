'use client';

import { useState } from 'react';
import { StarRating } from '@/components/StarRating';

/** Development-only harness: the rating is interactive, the readout proves the value. */
export function StarRatingDemo() {
  const [rating, setRating] = useState(0);

  return (
    <div className="review-card">
      <h2 className="review-title">Comment s’est passée ta recharge&nbsp;?</h2>
      <p className="review-text">Harnais de développement : la valeur choisie est affichée dessous.</p>
      <StarRating value={rating} onChange={setRating} label="Votre note pour la démonstration" />
      <p className="review-text" data-testid="readout">
        Valeur envoyée : {rating}
      </p>
    </div>
  );
}
