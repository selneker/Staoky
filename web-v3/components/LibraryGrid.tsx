import { ariary } from '@/lib/format';
import { orderSteps, plans } from '@/data/catalog';
import { PaymentLogo, type PaymentMethod } from './PaymentLogos';

export interface LibraryGame {
  name: string;
  art: string;
  icon: string;
  poster: string;
}

/** The payment methods the checkout offers today. */
const PAYMENTS: { name: string; method: PaymentMethod }[] = [
  { name: 'Orange Money', method: 'orange' },
  { name: 'MVola', method: 'mvola' },
  { name: 'Binance', method: 'binance' },
];

/**
 * Mobbin's "One library for all your needs" grid, on Staoky's surfaces: six
 * cards on the 6 % wash, each a product scene built from the catalogue (game
 * marks, key art, the plans) instead of borrowed screenshots.
 */
export function LibraryGrid({ games, gameCount }: { games: LibraryGame[]; gameCount: number }) {
  if (games.length < 4) return null;

  const [first, second, third, fourth, fifth, sixth] = games;

  return (
    <section className="mb-library" aria-labelledby="mb-library-title">
      <div className="mb-wrap">
        <h2 className="mb-title" id="mb-library-title">
          Tous vos jeux.
          <br />
          Un seul endroit.
        </h2>

        <ul className="mb-library-grid">
          <li className="mb-library-card">
            <h3>Jeux</h3>
            <div className="mb-library-pane">
              <span className="mb-library-fan" aria-hidden="true">
                {[first, second, third].map((game, index) => (
                  <span className="mb-library-fan-icon" data-i={index} key={game.name}>
                    <img src={game.icon} alt="" loading="lazy" decoding="async" />
                  </span>
                ))}
              </span>
            </div>
          </li>

          <li className="mb-library-card">
            <h3>Boutique</h3>
            <div className="mb-library-pane">
              <span className="mb-library-web" aria-hidden="true">
                <span className="mb-library-web-doc">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="mb-library-web-sheet">
                  <span className="mb-library-web-head">
                    <b>Boutique</b>
                    <em>{gameCount} jeux</em>
                  </span>
                  <span className="mb-library-web-tiles">
                    {[first, second, third, fourth, fifth, sixth].map((game) => (
                      <img key={game.name} src={game.art} alt="" loading="lazy" decoding="async" />
                    ))}
                  </span>
                </span>
              </span>
            </div>
          </li>

          <li className="mb-library-card">
            <h3>Fiches</h3>
            <div className="mb-library-pane">
              <span className="mb-library-phone" aria-hidden="true">
                <img src={fourth.poster} alt="" loading="lazy" decoding="async" />
                <span className="mb-library-phone-head">
                  <img src={fourth.icon} alt="" loading="lazy" decoding="async" />
                  <b>{fourth.name}</b>
                </span>
                <span className="mb-library-phone-cta">Recharger</span>
              </span>
            </div>
          </li>

          <li className="mb-library-card">
            <h3>Abonnements</h3>
            <div className="mb-library-pane">
              <span className="mb-library-plans" aria-hidden="true">
                <span className="mb-library-plan" data-i="0" />
                <span className="mb-library-plan" data-i="2" />
                <span className="mb-library-plan" data-i="1">
                  <b>{plans[1].name}</b>
                  <em>{ariary(plans[1].price)}</em>
                  <small>{plans[1].cadence}</small>
                  <small className="mb-library-plan-tag">Populaire</small>
                </span>
              </span>
            </div>
          </li>

          <li className="mb-library-card">
            <h3>Paiement</h3>
            <div className="mb-library-pane">
              <span className="mb-library-pay" aria-hidden="true">
                {PAYMENTS.map((payment, index) => (
                  <span className="mb-library-pay-row" data-on={index === 0 || undefined} key={payment.name}>
                    <i>
                      <PaymentLogo method={payment.method} />
                    </i>
                    <b>{payment.name}</b>
                    <s />
                  </span>
                ))}
                <span className="mb-library-pay-cta">Payer</span>
              </span>
            </div>
          </li>

          <li className="mb-library-card">
            <h3>Suivi</h3>
            <div className="mb-library-pane">
              <span className="mb-library-track" aria-hidden="true">
                <span className="mb-library-track-id">Commande ST-4821</span>
                {orderSteps.slice(0, 3).map((step) => (
                  <span className="mb-library-step" data-state={step.state} key={step.label}>
                    <i />
                    <b>{step.label}</b>
                  </span>
                ))}
              </span>
            </div>
          </li>
        </ul>
      </div>
    </section>
  );
}