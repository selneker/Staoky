'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KIND_LABELS, type ApiProduct, type ProductKind } from '@/lib/catalogue';
import { ariary } from '@/lib/format';

/**
 * The packs of one edition, filtered by the kinds it actually sells. The tabs
 * come from the API's `kinds` (never a fixed list), so an empty category cannot
 * appear, and `Tous` is only useful when there is more than one kind.
 */
export function PackPicker({
  code,
  products,
  kinds,
}: {
  code: string;
  products: ApiProduct[];
  kinds: Array<{ kind: ProductKind; count: number }>;
}) {
  const [active, setActive] = useState<ProductKind | null>(null);
  const visible = active === null ? products : products.filter((product) => product.kind === active);

  return (
    <>
      {kinds.length > 1 ? (
        <div className="filter-row" role="group" aria-label="Filtrer par type d’offre">
          <button type="button" className="filter-chip" aria-pressed={active === null} onClick={() => setActive(null)}>
            Tous ({products.length})
          </button>
          {kinds.map((entry) => (
            <button
              key={entry.kind}
              type="button"
              className="filter-chip"
              aria-pressed={active === entry.kind}
              onClick={() => setActive(entry.kind)}
            >
              {KIND_LABELS[entry.kind]} ({entry.count})
            </button>
          ))}
        </div>
      ) : null}

      <div className="pack-grid">
        {visible.map((product) => (
          <Link
            className="pack-card"
            data-unavailable={product.inStock ? undefined : 'true'}
            href={`/orders/ST-4821?pack=${encodeURIComponent(product.id)}`}
            key={product.id}
            aria-disabled={product.inStock ? undefined : true}
            tabIndex={product.inStock ? undefined : -1}
          >
            <span className="pack-card-label">{product.name}</span>
            {product.description ? <span className="pack-card-bonus">{product.description}</span> : null}
            <span className="pack-card-price">
              <strong>{ariary(product.priceMga)}</strong>
            </span>
            <span className="pack-card-cta">
              {product.inStock ? 'Commander' : 'Indisponible'}
            </span>
          </Link>
        ))}
      </div>

      {visible.length === 0 ? <p className="game-card-meta">Aucune offre dans cette catégorie.</p> : null}

      <p className="game-card-meta">
        Édition <strong>{code}</strong> · prix fournisseur convertis en ariary, marge comprise.
      </p>
    </>
  );
}