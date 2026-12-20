'use client';

import { useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Check } from './icons';
import { PaymentLogo } from './PaymentLogos';

export interface DemoGame {
  name: string;
  art: string;
  icon: string;
}

/** One full pass of the demo: prompt, scan, result, hold, reset. */
const LOOP = 15000;

/**
 * The animated order preview on Mobbin's "Give your AI agents access" card:
 * the customer's question slides in, the status scans, then the five order
 * screens rise together. The loop runs 15 s while in view and shows the
 * finished order under `prefers-reduced-motion`.
 */
export function OrderDemo({ game }: { game: DemoGame }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const reduced = useReducedMotion();
  // 0 reset · 1 prompt + first status · 2 second status · 3 result
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (reduced) {
      setPhase(3);
      return;
    }
    if (!inView) {
      setPhase(0);
      return;
    }
    let timers: number[] = [];
    const run = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      setPhase(0);
      timers = [
        window.setTimeout(() => setPhase(1), 300),
        window.setTimeout(() => setPhase(2), 2300),
        window.setTimeout(() => setPhase(3), 4700),
        window.setTimeout(() => setPhase(0), 13600),
      ];
    };
    run();
    const loop = window.setInterval(run, LOOP);
    return () => {
      window.clearInterval(loop);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [inView, reduced]);

  return (
    <div className="mb-agent-demo" data-phase={phase} ref={ref} aria-hidden="true">
      <div className="mb-agent-conversation">
        <div className="mb-agent-bubble-wrap">
          <p className="mb-agent-bubble">
            Où en est ma commande <strong>ST-4821</strong>
            {'\u202f'}?
          </p>
        </div>
        <div className="mb-agent-response">
          <span className="mb-agent-avatar">S</span>
          <span className="mb-agent-status">
            <span data-label="1">
              Recherche de la commande<span className="mb-agent-dots">
                <i>.</i>
                <i>.</i>
                <i>.</i>
              </span>
            </span>
            <span data-label="2">
              Lecture du suivi<span className="mb-agent-dots">
                <i>.</i>
                <i>.</i>
                <i>.</i>
              </span>
            </span>
            <span data-label="3">Commande ST-4821 · livrée</span>
          </span>
        </div>
      </div>

      <div className="mb-agent-screens">
        <div className="mb-agent-track">
          <div className="mb-agent-screen">
            <span className="mb-agent-time">9:41</span>
            <span className="mb-agent-head">
              <img src={game.icon} alt="" loading="lazy" decoding="async" />
              <b>{game.name}</b>
            </span>
            <span className="mb-agent-art">
              <img src={game.art} alt="" loading="lazy" decoding="async" />
              <span className="mb-agent-art-tag">
                <b>520 diamants</b>
                <em>24 000 Ar</em>
              </span>
            </span>
            <em className="mb-agent-cta">Payer</em>
          </div>

          <div className="mb-agent-screen">
            <span className="mb-agent-time">9:41</span>
            <b className="mb-agent-h">Paiement</b>
            <span className="mb-agent-payrow" data-on>
              <i>
                <PaymentLogo method="orange" />
              </i>
              <b>Orange Money</b>
              <s />
            </span>
            <span className="mb-agent-payrow">
              <i>
                <PaymentLogo method="mvola" />
              </i>
              <b>MVola</b>
              <s />
            </span>
            <span className="mb-agent-payrow">
              <i>
                <PaymentLogo method="binance" />
              </i>
              <b>Binance</b>
              <s />
            </span>
            <span className="mb-agent-total">
              <span>Total</span>
              <b>24 000 Ar</b>
            </span>
            <em className="mb-agent-cta">Payer</em>
          </div>

          <div className="mb-agent-screen">
            <span className="mb-agent-time">9:41</span>
            <span className="mb-agent-center">
              <span className="mb-agent-pulse" />
              <b>Paiement confirmé</b>
              <small>Envoi du pack…</small>
              <span className="mb-agent-progress">
                <i />
              </span>
            </span>
          </div>

          <div className="mb-agent-screen">
            <span className="mb-agent-time">9:41</span>
            <span className="mb-agent-center">
              <span className="mb-agent-tick">
                <Check size={14} />
              </span>
              <b>520 diamants livrés</b>
              <small>ID 884 221 007</small>
              <small>{game.name} · Europe</small>
            </span>
          </div>

          <div className="mb-agent-screen">
            <span className="mb-agent-time">9:41</span>
            <span className="mb-agent-receipt">Reçu · ST-4821</span>
            <span className="mb-agent-line">
              <span>Pack</span>
              <b>520 diamants</b>
            </span>
            <span className="mb-agent-line">
              <span>Jeu</span>
              <b>{game.name}</b>
            </span>
            <span className="mb-agent-line">
              <span>Paiement</span>
              <b>Orange Money</b>
            </span>
            <span className="mb-agent-line">
              <span>Total</span>
              <b>24 000 Ar</b>
            </span>
            <span className="mb-agent-line mb-agent-line--muted">
              <span>Livraison</span>
              <b>2 min</b>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}