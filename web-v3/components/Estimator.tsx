'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ariary } from '@/lib/format';

const families = ['Battle royale', 'Sport', 'Aventure'] as const;

function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="sm-calc-slider">
      <div className="sm-calc-slider-head">
        <label htmlFor={id}>{label}</label>
        <strong>{display}</strong>
      </div>
      <div className="sm-calc-range-wrap">
        <div className="sm-calc-range-fill" style={{ width: `${pct}%` }} />
        <div className="sm-calc-range-handle" style={{ left: `calc(${pct}% - 2px)` }} />
        <input
          id={id}
          className="sm-calc-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
    </div>
  );
}

export function Estimator() {
  const [family, setFamily] = useState<string>(families[0]);
  const [pack, setPack] = useState(24000);
  const [quantity, setQuantity] = useState(1);
  const [discount, setDiscount] = useState(5);

  const subtotal = pack * quantity;
  const saved = Math.round((subtotal * discount) / 100);
  const total = subtotal - saved;
  const discountShare = subtotal === 0 ? 0 : Math.round((saved / subtotal) * 4);

  return (
    <section className="sm-calc">
      <div className="sm-calc-shell">
        <div className="sm-calc-inputs-card">
          <div className="sm-calc-switch" role="group" aria-label="Famille de jeu">
            {families.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={family === item}
                className={family === item ? 'is-active' : undefined}
                onClick={() => setFamily(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="sm-calc-controls">
            <div className="sm-calc-sliders">
              <Slider
                id="calc-pack"
                label="Montant du pack"
                value={pack}
                min={5000}
                max={60000}
                step={500}
                display={ariary(pack)}
                onChange={setPack}
              />
              <Slider
                id="calc-qty"
                label="Nombre de packs"
                value={quantity}
                min={1}
                max={5}
                step={1}
                display={`${quantity} pack${quantity > 1 ? 's' : ''}`}
                onChange={setQuantity}
              />
              <Slider
                id="calc-discount"
                label="Remise abonnement"
                value={discount}
                min={0}
                max={8}
                step={1}
                display={`${discount} %`}
                onChange={setDiscount}
              />
            </div>
            <p className="sm-calc-card-note">
              Le total ci-contre est celui débité par l’opérateur. Aucun frais n’est ajouté après la
              confirmation, et la remise s’applique avant le paiement.
            </p>
          </div>
        </div>

        <aside className="sm-calc-results">
          <div className="sm-calc-savings-summary">
            <h3>Total estimé · {family}</h3>
            <strong className="sm-calc-summary-num" aria-live="polite">
              {ariary(total)}
            </strong>
          </div>

          <div className="sm-calc-math">
            <div className="sm-calc-math-row">
              <span>
                <strong>{quantity} ×</strong> {ariary(pack)}
              </span>
              <span>
                <strong>{ariary(subtotal)}</strong>
              </span>
            </div>
            <div className="sm-calc-math-row">
              <span>
                Remise abonnement <strong>{discount} %</strong>
              </span>
              <span>
                <strong>− {ariary(saved)}</strong>
              </span>
            </div>
            <div className="sm-calc-math-row">
              <span>
                Frais de service <strong>0 Ar</strong>
              </span>
              <span>
                <strong>inclus</strong>
              </span>
            </div>
          </div>

          <div className="sm-calc-payback">
            <div className="sm-calc-payback-track" aria-hidden="true">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className="sm-calc-payback-segment"
                  data-discount={index >= 4 - discountShare ? 'true' : 'false'}
                />
              ))}
            </div>
            <div className="sm-calc-payback-legend">
              <span>
                <i className="legend-dot legend-dot--ink" /> Pack
              </span>
              <span>
                <i className="legend-dot legend-dot--tint" /> Remise
              </span>
            </div>
          </div>

          <div className="sm-calc-pricing">
            <p>Abonnement Régulier · 9 000 Ar/mois</p>
            <Link className="primary-pill sm-calc-pricing-link" href="/plans">
              <span>Voir les abonnements</span>
            </Link>
          </div>
        </aside>
      </div>
      <div className="sm-calc-foot">
        <p className="sm-calc-disclaimer">Un doute sur le total ? Écrivez-nous avant de payer.</p>
        <div className="sm-calc-ask">
          <a href="https://wa.me/261340000000" rel="noreferrer">
            WhatsApp ↗
          </a>
          <a href="tel:+261340000000">Appeler ↗</a>
        </div>
      </div>
    </section>
  );
}
