import Link from 'next/link';
import { orderSteps } from '@/data/catalog';
import { ariary } from '@/lib/format';
import { ArrowRight, Check, Dots } from './icons';

export function OrderScene() {
  return (
    <div className="sm-agent-layout">
      <div className="sm-agent-scene">
        <div className="scene-chrome" aria-hidden="true">
          <span className="scene-dot" />
          <span className="scene-dot" />
          <span className="scene-dot" />
          <span className="scene-url">staoky.mg/orders/ST-4821</span>
        </div>

        <div className="scene-body">
          <div className="scene-head">
            <span className="scene-eyebrow">Commande ST-4821</span>
            <h3>520 diamants Free Fire</h3>
            <p>Identifiant 884 221 007 · serveur Europe</p>
          </div>

          <ol className="scene-steps">
            {orderSteps.map((step, index) => (
              <li key={step.label} data-state={step.state}>
                <span className="scene-step-mark">
                  {step.state === 'done' ? <Check size={12} /> : <span>{`0${index + 1}`}</span>}
                </span>
                <span className="scene-step-copy">
                  <strong>{step.label}</strong>
                  <small>{step.detail}</small>
                </span>
                <span className="scene-step-time">
                  {step.state === 'done' ? 'ok' : step.state === 'active' ? 'en cours' : 'à venir'}
                </span>
              </li>
            ))}
          </ol>

          <div className="scene-summary">
            <div>
              <span>Total payé</span>
              <strong>{ariary(24000)}</strong>
            </div>
            <div>
              <span>Moyen de paiement</span>
              <strong>Orange Money</strong>
            </div>
            <div>
              <span>Reçu</span>
              <strong>PDF · 24 000 Ar</strong>
            </div>
          </div>
        </div>

        <div className="sm-agent-scene-bottom">
          <div>
            <h3>Tout est vérifié avant l’envoi.</h3>
            <p>
              Identifiant de jeu, serveur et montant sont contrôlés une dernière fois, puis le pack
              part. La page de suivi se met à jour seule.
            </p>
          </div>
          <Link className="primary-pill scene-cta" href="/orders/ST-4821">
            <span>Voir une commande</span>
          </Link>
        </div>
      </div>

      <aside className="sm-agent-chat">
        <div className="sm-agent-chat-heading">
          <Dots size={15} />
          <span>Votre suivi</span>
          <small>Live</small>
        </div>

        <div className="sm-agent-conversation">
          <div className="sm-agent-user">Où en est ma commande ?</div>
          <div className="sm-agent-status">Paiement confirmé</div>
          <div className="sm-agent-answer">
            <p>520 diamants arrivent sur l’identifiant 884 221 007. Rien d’autre à faire.</p>
            <div className="sm-agent-chat-results">
              <div className="chat-step" data-state="done">
                <Check size={13} /> Commande reçue
              </div>
              <div className="chat-step" data-state="done">
                <Check size={13} /> Paiement validé
              </div>
              <div className="chat-step" data-state="current">
                <span className="chat-step-dot" /> Envoi du pack
              </div>
              <span className="sm-agent-chat-more">Livraison estimée : 2 min</span>
            </div>
          </div>
        </div>

        <div className="sm-agent-compose">
          <span>Suivre ma commande</span>
          <Link href="/orders/ST-4821" aria-label="Ouvrir le suivi de la commande ST-4821">
            <ArrowRight size={16} />
          </Link>
        </div>
        <small className="sm-agent-disclaimer">Exemple de suivi, mis à jour en direct.</small>
      </aside>
    </div>
  );
}
