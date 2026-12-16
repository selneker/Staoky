'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  KIND_LABELS,
  PRODUCT_KIND_ORDER,
  type ApiEdition,
  type ApiProduct,
  type ProductKind,
} from '@/lib/catalogue';
import { ariary } from '@/lib/format';

/**
 * One bar for the whole choice: the region first, then the kinds that edition
 * sells. Switching region restarts on `Tous`, and nothing can be bought until a
 * region is picked — two editions are two different packs at different prices.
 *
 * The packs already sit in the page: a request per selection would be a render the
 * Worker cannot afford, so the switch is local.
 */
export function PackPicker({ editions }: { editions: ApiEdition[] }) {
  // One edition is not a choice: pick it. Several are a decision the customer makes.
  const [selected, setSelected] = useState<string | null>(editions.length === 1 ? editions[0].code : null);
  const [kind, setKind] = useState<ProductKind | null>(null);

  const edition = useMemo(
    () => editions.find((item) => item.code === selected) ?? null,
    [editions, selected],
  );
  // Before a region is picked the bar still shows the categories on offer, with no
  // counts: a count belongs to an edition, and none is chosen yet.
  const availableKinds = useMemo(() => {
    const seen = new Set<ProductKind>();
    for (const item of editions) for (const entry of item.kinds) seen.add(entry.kind);
    return PRODUCT_KIND_ORDER.filter((item) => seen.has(item));
  }, [editions]);
  const visible: ApiProduct[] = useMemo(
    () => (kind === null ? (edition?.products ?? []) : (edition?.products ?? []).filter((product) => product.kind === kind)),
    [edition, kind],
  );

  function choose(code: string) {
    setSelected(code);
    // Counts and prices belong to the new edition: the offer filter starts over.
    setKind(null);
  }

  return (
    <>
      <div className="pack-controls">
        <label className="region-select">
          <span className="sr-only">Région</span>
          <select value={selected ?? ''} onChange={(event) => choose(event.target.value)}>
            {editions.length > 1 ? (
              <option value="" disabled>
                Région
              </option>
            ) : null}
            {editions.map((item) => (
              <option key={item.code} value={item.code}>
                {item.regionLabel}
              </option>
            ))}
          </select>
        </label>

        <span className="pack-controls-divider" aria-hidden="true" />

        <div className="pack-kinds" role="group" aria-label="Filtrer par type d’offre">
          <button
            type="button"
            className="filter-chip"
            aria-pressed={edition !== null && kind === null}
            disabled={edition === null}
            onClick={() => setKind(null)}
          >
            Tous{edition ? ` (${edition.products.length})` : ''}
          </button>
          {(edition?.kinds ?? availableKinds.map((entry) => ({ kind: entry, count: null }))).map((entry) => (
            <button
              key={entry.kind}
              type="button"
              className="filter-chip"
              aria-pressed={kind === entry.kind}
              disabled={edition === null}
              onClick={() => setKind(entry.kind)}
            >
              {KIND_LABELS[entry.kind]}
              {entry.count === null ? '' : ` (${entry.count})`}
            </button>
          ))}
        </div>
      </div>

      {edition === null ? (
        <p className="pack-hint" role="status">
          Choisissez une région pour afficher les packs et les prix.
        </p>
      ) : (
        <>
          {visible.length > 0 ? (
            <div className="pack-grid">
              {visible.map((product) => (
                <Link
                  className="pack-card"
                  data-unavailable={product.inStock ? undefined : 'true'}
                  href={`/orders/ST-4821?pack=${encodeURIComponent(product.id)}&game=${encodeURIComponent(edition.code)}`}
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
          ) : (
            <p className="game-card-meta">Aucune offre dans cette catégorie.</p>
          )}

          <p className="game-card-meta">
            Édition <strong>{edition.regionLabel}</strong> · prix fournisseur convertis en ariary, marge
            comprise.
          </p>
        </>
      )}
    </>
  );
}