'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Minus } from './icons';

export type ComparisonValue = boolean | 'partial' | string | { value: boolean | 'partial' | string; note?: string };

export type ComparisonColumn = { id: string; name: string; caption?: string; highlight?: boolean };
export type ComparisonRow = { id: string; feature: string; hint?: string; values: Record<string, ComparisonValue> };
export type ComparisonSection = { id: string; title: string; rows: ComparisonRow[] };

type Value = ComparisonValue;
type Column = ComparisonColumn;
type Row = ComparisonRow;
type Section = ComparisonSection;

const defaultColumns: Column[] = [
  { id: 'staoky', name: 'Staoky', caption: 'Orange Money · MVola', highlight: true },
  { id: 'manual', name: 'Recharge manuelle', caption: 'Depuis le jeu' },
  { id: 'reseller', name: 'Revendeur réseaux', caption: 'WhatsApp, Facebook' },
];

const defaultSections: Section[] = [
  {
    id: 'prix',
    title: 'Prix',
    rows: [
      {
        id: 'affiche',
        feature: 'Prix affiché avant de payer',
        values: { staoky: true, manual: false, reseller: { value: 'partial', note: 'grille variable' } },
      },
      {
        id: 'ariary',
        feature: 'Montant en ariary, sans conversion',
        values: { staoky: true, manual: false, reseller: false },
      },
      {
        id: 'frais',
        feature: 'Aucun frais ajouté au moment du paiement',
        hint: 'Le total de la fiche est le total débité',
        values: { staoky: true, manual: false, reseller: { value: 'partial', note: 'frais opérateur' } },
      },
    ],
  },
  {
    id: 'paiement',
    title: 'Paiement',
    rows: [
      {
        id: 'mobile-money',
        feature: 'Orange Money, MVola, Airtel Money',
        values: { staoky: true, manual: { value: 'partial', note: 'via un convertisseur' }, reseller: true },
      },
      {
        id: 'carte',
        feature: 'Sans carte bancaire',
        values: { staoky: true, manual: false, reseller: true },
      },
      {
        id: 'validation',
        feature: 'Validation sur votre téléphone',
        values: { staoky: true, manual: true, reseller: false },
      },
    ],
  },
  {
    id: 'livraison',
    title: 'Livraison',
    rows: [
      {
        id: 'auto',
        feature: 'Crédit automatique sur l’identifiant',
        values: { staoky: true, manual: false, reseller: true },
      },
      {
        id: 'delai',
        feature: 'Moins de cinq minutes',
        values: { staoky: true, manual: { value: 'partial', note: '10 à 30 min' }, reseller: { value: 'partial', note: 'selon l’horaire' } },
      },
      {
        id: 'suivi',
        feature: 'Suivi étape par étape',
        values: { staoky: true, manual: false, reseller: false },
      },
    ],
  },
  {
    id: 'confiance',
    title: 'Confiance',
    rows: [
      {
        id: 'identifiant',
        feature: 'Identifiant vérifié avant l’envoi',
        hint: 'Recopié une fois, contrôlé avant le crédit',
        values: { staoky: true, manual: false, reseller: false },
      },
      {
        id: 'recu',
        feature: 'Reçu horodaté dans votre compte',
        values: { staoky: true, manual: false, reseller: { value: 'partial', note: 'capture d’écran' } },
      },
      {
        id: 'support',
        feature: 'Support 7 j/7, en français et en malgache',
        values: { staoky: true, manual: false, reseller: { value: 'partial', note: 'selon disponibilité' } },
      },
      {
        id: 'compte',
        feature: 'Recharge sur votre propre identifiant',
        values: { staoky: true, manual: true, reseller: true },
      },
      {
        id: 'mot-de-passe',
        feature: 'Aucun mot de passe demandé',
        values: { staoky: true, manual: true, reseller: true },
      },
    ],
  },
];

function normalize(value: ComparisonValue | undefined) {
  if (value === undefined) return { value: false as const, note: undefined };
  if (typeof value === 'object') return value;
  return { value, note: undefined };
}

const keyOf = (value: ComparisonValue | undefined) => `${normalize(value).value}`;

function Mark({ value, own, index }: { value: ComparisonValue | undefined; own: boolean; index: number }) {
  const { value: mark, note } = normalize(value);

  if (typeof mark === 'string' && mark !== 'partial') {
    return <span className="cmp-text">{mark}</span>;
  }

  if (mark === true) {
    return (
      <span className="cmp-mark">
        <svg
          className="cmp-check"
          data-own={own || undefined}
          width="22"
          height="22"
          viewBox="0 0 22 22"
          aria-hidden="true"
          style={{ '--cmp-delay': `${own ? 0.06 + Math.min(index, 12) * 0.035 : 0}s` } as CSSProperties}
        >
          <circle cx="11" cy="11" r="10" />
          <path d="M6.6 11.3l3 3 5.9-6.4" />
        </svg>
        <span className="sr-only">Inclus</span>
      </span>
    );
  }

  if (mark === 'partial') {
    return (
      <span className="cmp-mark">
        <svg className="cmp-partial" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="11" cy="11" r="9.25" />
          <path d="M11 1.75a9.25 9.25 0 0 1 0 18.5z" />
        </svg>
        <span className="sr-only">Partiel{note ? ` : ${note}` : ''}</span>
        {note ? <span className="cmp-note">{note}</span> : null}
      </span>
    );
  }

  return (
    <span className="cmp-mark">
      <Minus size={18} className="cmp-cross" aria-hidden="true" />
      <span className="sr-only">Non inclus</span>
    </span>
  );
}

export type ComparisonTableProps = {
  columns?: ComparisonColumn[];
  sections?: ComparisonSection[];
  tag?: string;
  title?: string;
  description?: string;
  cta?: { label: string; href: string };
  defaultDifferencesOnly?: boolean;
};

export function ComparisonTable({
  columns = defaultColumns,
  sections = defaultSections,
  tag = 'Livraison',
  title = 'Ce qui change avec Staoky.',
  description = 'Trois façons de recharger un compte de jeu. Une seule affiche le prix en ariary avant de payer.',
  cta = { label: 'Choisir un pack', href: '/games' },
  defaultDifferencesOnly = false,
}: ComparisonTableProps = {}) {
  const uid = useId();
  const rootRef = useRef<HTMLElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [differencesOnly, setDifferencesOnly] = useState(defaultDifferencesOnly);
  const [compareWith, setCompareWith] = useState(columns.find((column) => !column.highlight)?.id ?? columns[0].id);

  const own = columns.find((column) => column.highlight) ?? columns[0];
  const others = columns.filter((column) => column !== own);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < 640);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const visible = narrow ? columns.filter((column) => column === own || column.id === compareWith) : columns;
  const differs = (values: Record<string, ComparisonValue>) =>
    new Set(visible.map((column) => keyOf(values[column.id]))).size > 1;
  const gridStyle = { '--cmp-columns': visible.length } as CSSProperties;
  let rowIndex = 0;

  return (
    <section ref={rootRef} className="cmp" aria-labelledby={`${uid}-title`} data-narrow={narrow || undefined}>
      <header className="cmp-header">
        <div className="cmp-intro">
          <span className="mcp-section-tag">{tag}</span>
          <h2 id={`${uid}-title`} className="cmp-title">
            {title}
          </h2>
          <p className="cmp-description">{description}</p>
        </div>

        <label className="cmp-toggle">
          <span>Seulement les différences</span>
          <input
            type="checkbox"
            role="switch"
            checked={differencesOnly}
            onChange={(event) => setDifferencesOnly(event.target.checked)}
          />
          <span className="cmp-switch" aria-hidden="true">
            <span className="cmp-thumb" />
          </span>
        </label>
      </header>

      {narrow && others.length > 1 ? (
        <div className="cmp-picker" role="group" aria-label={`Comparer ${own.name} avec`}>
          {others.map((column) => (
            <button
              key={column.id}
              type="button"
              className="cmp-pick"
              aria-pressed={column.id === compareWith}
              onClick={() => setCompareWith(column.id)}
            >
              {column.name}
            </button>
          ))}
        </div>
      ) : null}

      <div role="table" aria-labelledby={`${uid}-title`} className="cmp-table" style={gridStyle}>
        <div role="rowgroup" className="cmp-head">
          <div role="row" className="cmp-head-row">
            <div role="columnheader" className="cmp-head-feature">
              <span className="sr-only">Critère</span>
            </div>
            {visible.map((column) => (
              <div
                key={column.id}
                role="columnheader"
                className="cmp-head-cell"
                data-own={column === own || undefined}
              >
                <span className="cmp-head-name">{column.name}</span>
                {column.caption ? <span className="cmp-head-caption">{column.caption}</span> : null}
              </div>
            ))}
          </div>
        </div>

        {sections.map((section) => {
          const rows = differencesOnly ? section.rows.filter((row) => differs(row.values)) : section.rows;

          return (
            <div role="rowgroup" key={section.id} className="cmp-section">
              {rows.length > 0 ? (
                <div role="row" className="cmp-section-row">
                  <div role="rowheader" className="cmp-section-title">
                    {section.title}
                  </div>
                  {visible.map((column) => (
                    <div
                      key={column.id}
                      role="cell"
                      className="cmp-band"
                      data-own={column === own || undefined}
                    />
                  ))}
                </div>
              ) : null}

              {rows.map((row) => {
                const index = rowIndex++;

                return (
                  <div key={row.id} role="row" className="cmp-row">
                    <div role="rowheader" className="cmp-feature">
                      <span>{row.feature}</span>
                      {row.hint ? <span className="cmp-hint">{row.hint}</span> : null}
                    </div>
                    {visible.map((column) => (
                      <div
                        key={column.id}
                        role="cell"
                        className="cmp-cell"
                        data-own={column === own || undefined}
                      >
                        <Mark value={row.values[column.id]} own={column === own} index={index} />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}

        <div role="rowgroup">
          <div role="row" className="cmp-foot-row">
            <div role="cell" className="cmp-legend">
              <span>
                <svg className="cmp-check" width="16" height="16" viewBox="0 0 22 22" aria-hidden="true">
                  <circle cx="11" cy="11" r="10" />
                  <path d="M6.6 11.3l3 3 5.9-6.4" />
                </svg>
                Inclus
              </span>
              <span>
                <svg className="cmp-partial" width="16" height="16" viewBox="0 0 22 22" aria-hidden="true">
                  <circle cx="11" cy="11" r="9.25" />
                  <path d="M11 1.75a9.25 9.25 0 0 1 0 18.5z" />
                </svg>
                Partiel
              </span>
              <span>
                <Minus size={14} className="cmp-cross" aria-hidden="true" />
                Non inclus
              </span>
            </div>

            {visible.map((column) => (
              <div
                key={column.id}
                role="cell"
                className="cmp-foot-cell"
                data-own={column === own || undefined}
              >
                {column === own && !narrow ? (
                  <Link className="primary-pill cmp-cta" href={cta.href}>
                    <span>{cta.label}</span>
                  </Link>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>

      {narrow ? (
        <div className="cmp-cta-row">
          <Link className="primary-pill cmp-cta-wide" href={cta.href}>
            <span>{cta.label}</span>
          </Link>
        </div>
      ) : null}

      <p className="sr-only" aria-live="polite">
        {differencesOnly ? 'Seules les lignes différentes sont affichées' : 'Toutes les lignes sont affichées'}
      </p>
    </section>
  );
}